import { z } from "zod";
import { resumenDeSemana } from "@/lib/avisos";
import { prisma } from "@/lib/db";
import { hoyEnSantiago } from "@/lib/decision";
import { firmar, marcaActual } from "@/lib/firma";

type Respuesta = { ok: true; respuesta: string } | { ok: false; mensaje: string };

const MAX_PREGUNTA = 300;
const MAX_ITEMS = 20;

const esquemaRespuesta = z.strictObject({ respuesta: z.string().trim().min(1).max(600) });

const resumir = (item: { title: string; dueDate: Date; amountClp: number | null }) => ({
  title: item.title.slice(0, 80),
  dueDate: item.dueDate.toISOString().slice(0, 10),
  amountClp: item.amountClp,
});

export async function datosParaConsultor(userId: string) {
  const hoy = hoyEnSantiago();
  const semana = await resumenDeSemana(userId, hoy);
  const porPagar = await prisma().item.findMany({
    where: { userId, status: "confirmado", amountClp: { not: null } },
    orderBy: { dueDate: "asc" },
    take: 100,
  });
  return {
    hoy,
    semana: { cantidad: semana.cantidad, totalClp: semana.totalClp, items: semana.items.slice(0, MAX_ITEMS).map(resumir) },
    porPagar: {
      cantidad: porPagar.length,
      totalClp: porPagar.reduce((suma, item) => suma + (item.amountClp ?? 0), 0),
      items: porPagar.slice(0, MAX_ITEMS).map(resumir),
    },
  };
}

export async function preguntarAlConsultor(userId: string, pregunta: string): Promise<Respuesta> {
  const destino = process.env.N8N_CONSULTOR_URL;
  if (!destino || !process.env.N8N_SIGNING_SECRET) return { ok: false, mensaje: "El consultor todavía no está disponible." };
  const texto = pregunta.trim();
  if (!texto || texto.length > MAX_PREGUNTA) {
    return { ok: false, mensaje: `Escribe una pregunta de hasta ${MAX_PREGUNTA} caracteres.` };
  }

  const cuerpo = JSON.stringify({ pregunta: texto, ...(await datosParaConsultor(userId)) });
  const marca = marcaActual();
  const respuesta = await fetch(destino, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, cuerpo) },
    body: cuerpo,
    signal: AbortSignal.timeout(25_000),
  }).catch(() => null);

  const datos = respuesta?.ok ? esquemaRespuesta.safeParse(await respuesta.json().catch(() => null)) : null;
  if (!datos?.success) return { ok: false, mensaje: "No pudimos consultar ahora. Intenta de nuevo." };
  return { ok: true, respuesta: datos.data.respuesta };
}
