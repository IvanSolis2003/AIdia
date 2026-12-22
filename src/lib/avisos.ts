import { prisma } from "@/lib/db";
import { esDomingoEnSantiago, hoyEnSantiago, horaEnSantiago } from "@/lib/decision";
import { MONTO_CLP } from "@/lib/formato";
import { notificar, pushConfigurado } from "@/lib/push";

type Usuario = { id: string; remind3Days: boolean; weeklySummary: boolean; reminderHour: number; lastSummaryOn: Date | null };
type Vencimiento = { id: string; title: string; amountClp: number | null };

const DIA_MS = 86_400_000;
const DIAS_DE_LA_SEMANA = 7;

const dia = (fecha: string, dias: number) => new Date(Date.parse(`${fecha}T00:00:00Z`) + dias * DIA_MS);

export async function resumenDeSemana(userId: string, hoy = hoyEnSantiago()) {
  const items = await prisma().item.findMany({
    where: { userId, status: "confirmado", dueDate: { gte: dia(hoy, 0), lte: dia(hoy, DIAS_DE_LA_SEMANA - 1) } },
    orderBy: { dueDate: "asc" },
  });
  return { items, cantidad: items.length, totalClp: items.reduce((suma, item) => suma + (item.amountClp ?? 0), 0) };
}

async function reservar(userId: string, itemId: string, remindAt: Date) {
  try {
    await prisma().reminder.create({ data: { userId, itemId, remindAt, sentAt: new Date() } });
    return true;
  } catch (fallo) {
    if ((fallo as { code?: string }).code === "P2002") return false;
    throw fallo;
  }
}

function avisoDeVencimientos(faltan: number, items: Vencimiento[]) {
  const [primero, ...otros] = items;
  const monto = primero.amountClp === null ? "" : ` · ${MONTO_CLP.format(primero.amountClp)}`;
  const titulo = primero.title.slice(0, 80);
  return {
    titulo: faltan === 1 ? "Vence mañana" : `Vence en ${faltan} días`,
    texto: otros.length ? `${titulo} y ${otros.length} más` : `${titulo}${monto}`,
    url: "/calendario",
  };
}

async function recordarVencimientos(usuario: Usuario, hoy: string) {
  const plazos = usuario.remind3Days ? [3, 1] : [1];
  const items = await prisma().item.findMany({
    where: { userId: usuario.id, status: "confirmado", dueDate: { gte: dia(hoy, 1), lte: dia(hoy, 3) } },
  });

  let enviados = 0;
  for (const faltan of plazos) {
    const delDia = items.filter((item) => item.dueDate.getTime() === dia(hoy, faltan).getTime());
    const reservados: Vencimiento[] = [];
    for (const item of delDia) {
      if (await reservar(usuario.id, item.id, dia(hoy, 0))) reservados.push(item);
    }
    if (!reservados.length) continue;

    if (await notificar(usuario.id, avisoDeVencimientos(faltan, reservados))) {
      enviados++;
    } else {
      await prisma().reminder.deleteMany({
        where: { userId: usuario.id, itemId: { in: reservados.map((item) => item.id) }, remindAt: dia(hoy, 0) },
      });
    }
  }
  return enviados;
}

async function enviarResumenDominical(usuario: Usuario, hoy: string) {
  const reservado = await prisma().user.updateMany({
    where: { id: usuario.id, OR: [{ lastSummaryOn: null }, { lastSummaryOn: { lt: dia(hoy, 0) } }] },
    data: { lastSummaryOn: dia(hoy, 0) },
  });
  if (!reservado.count) return 0;

  const { cantidad, totalClp } = await resumenDeSemana(usuario.id, hoy);
  if (!cantidad) return 0;
  const texto = `${cantidad} ${cantidad === 1 ? "vencimiento" : "vencimientos"}${totalClp ? ` · ${MONTO_CLP.format(totalClp)}` : ""}`;
  if (await notificar(usuario.id, { titulo: "Tu semana en AlDía", texto, url: "/calendario" })) return 1;

  await prisma().user.updateMany({ where: { id: usuario.id }, data: { lastSummaryOn: usuario.lastSummaryOn } });
  return 0;
}

export async function procesarAvisos(ahora = new Date()) {
  const resultado = { usuarios: 0, enviados: 0, fallidos: 0 };
  if (!pushConfigurado()) return resultado;

  const hoy = hoyEnSantiago(ahora);
  const hora = horaEnSantiago(ahora);
  const usuarios = await prisma().user.findMany({ where: { pushPaused: false, pushSubscriptions: { some: {} } } });

  for (const usuario of usuarios) {
    if (hora < usuario.reminderHour) continue;
    resultado.usuarios++;
    try {
      resultado.enviados += await recordarVencimientos(usuario, hoy);
      if (usuario.weeklySummary && esDomingoEnSantiago(ahora)) resultado.enviados += await enviarResumenDominical(usuario, hoy);
    } catch {
      resultado.fallidos++;
    }
  }
  return resultado;
}
