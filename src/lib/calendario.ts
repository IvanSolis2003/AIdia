import { createHash } from "node:crypto";
import { prisma } from "@/lib/db";
import { hoyEnSantiago } from "@/lib/decision";
import { API_CALENDARIO, tokenDeAcceso } from "@/lib/google";

type Evento = {
  id: string;
  userId: string;
  title: string;
  dueDate: Date;
  amountClp: number | null;
  category: string | null;
  status: string;
  syncState: string;
  calendarEventId: string | null;
};

type Intento = "listo" | "otro_id" | "fallo";

const MONTO = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP" });
const DIA_MS = 86_400_000;

export function idDeEvento(semilla: string) {
  return createHash("sha256").update(`aldia:${semilla}`).digest("hex");
}

function cuerpoDeEvento(item: Evento) {
  const dia = item.dueDate.toISOString().slice(0, 10);
  const siguiente = new Date(item.dueDate.getTime() + DIA_MS).toISOString().slice(0, 10);
  const descripcion = [
    item.amountClp !== null && `Monto: ${MONTO.format(item.amountClp)}`,
    item.category && `Categoría: ${item.category}`,
    process.env.APP_URL && `Abrir en AlDía: ${process.env.APP_URL}`,
  ]
    .filter(Boolean)
    .join("\n");
  return {
    summary: item.status === "hecho" ? `✓ ${item.title}` : item.title,
    description: descripcion,
    start: { date: dia },
    end: { date: siguiente },
    status: "confirmed",
  };
}

function llamar(token: string, metodo: string, ruta: string, cuerpo?: object) {
  return fetch(`${API_CALENDARIO}${ruta}`, {
    method: metodo,
    headers: { Authorization: `Bearer ${token}`, ...(cuerpo && { "Content-Type": "application/json" }) },
    body: cuerpo && JSON.stringify(cuerpo),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
}

const faltaElEvento = (respuesta: Response | null) => respuesta?.status === 404 || respuesta?.status === 410;

async function probar(token: string, ruta: string, id: string, cuerpo: object, existente: boolean): Promise<Intento> {
  const actualizar = async () => {
    const respuesta = await llamar(token, "PATCH", `${ruta}/${id}`, cuerpo);
    if (respuesta?.ok) return "listo";
    return faltaElEvento(respuesta) ? "otro_id" : "fallo";
  };
  if (existente) return actualizar();

  const creada = await llamar(token, "POST", ruta, { id, ...cuerpo });
  if (creada?.ok) return "listo";
  if (creada?.status !== 409) return "fallo";

  const actual = await llamar(token, "GET", `${ruta}/${id}`);
  const datos = actual?.ok ? await actual.json().catch(() => null) : null;
  if (!datos) return "fallo";
  return datos.status === "cancelled" ? "otro_id" : actualizar();
}

async function escribirEvento(token: string, calendarId: string, item: Evento) {
  const ruta = `/calendars/${encodeURIComponent(calendarId)}/events`;
  const cuerpo = cuerpoDeEvento(item);
  let id = item.calendarEventId ?? idDeEvento(item.id);
  let existente = Boolean(item.calendarEventId);

  for (let vuelta = 0; vuelta < 3; vuelta++) {
    const resultado = await probar(token, ruta, id, cuerpo, existente);
    if (resultado === "listo") return id;
    if (resultado === "fallo") return null;
    id = idDeEvento(`${item.id}:${id}`);
    existente = false;
  }
  return null;
}

async function borrarEvento(token: string, calendarId: string, id: string) {
  const respuesta = await llamar(token, "DELETE", `/calendars/${encodeURIComponent(calendarId)}/events/${id}`);
  return Boolean(respuesta?.ok) || faltaElEvento(respuesta);
}

async function guardarEstado(item: Evento, syncState: "sin_calendario" | "pendiente" | "sincronizado", calendarEventId: string | null) {
  if (item.syncState === syncState && item.calendarEventId === calendarEventId) return;
  await prisma().item.updateMany({ where: { id: item.id, userId: item.userId }, data: { syncState, calendarEventId } });
}

async function reconciliar(userId: string, itemId: string) {
  const item = await prisma().item.findFirst({ where: { id: itemId, userId } });
  if (!item) return;
  const debeExistir = item.status === "confirmado" || item.status === "hecho";
  if (!debeExistir && !item.calendarEventId) return guardarEstado(item, "sin_calendario", null);

  const acceso = await tokenDeAcceso(userId);
  if (acceso.estado === "sin_conexion") return guardarEstado(item, "sin_calendario", null);
  if (acceso.estado !== "ok") return guardarEstado(item, "pendiente", item.calendarEventId);

  if (!debeExistir) {
    const borrado = item.calendarEventId && (await borrarEvento(acceso.token, acceso.calendarId, item.calendarEventId));
    if (!borrado) return guardarEstado(item, "pendiente", item.calendarEventId);
    await guardarEstado(item, "sin_calendario", null);
    return registrar(userId, itemId, "borrar_evento");
  }

  const id = await escribirEvento(acceso.token, acceso.calendarId, item);
  if (!id) return guardarEstado(item, "pendiente", item.calendarEventId);
  await guardarEstado(item, "sincronizado", id);
  return registrar(userId, itemId, item.calendarEventId ? "actualizar_evento" : "crear_evento");
}

function registrar(userId: string, itemId: string, action: string) {
  return prisma().auditLog.create({ data: { userId, action, entity: "Item", entityId: itemId } });
}

export async function sincronizarItem(userId: string, itemId: string) {
  try {
    await reconciliar(userId, itemId);
  } catch {
    await prisma().item.updateMany({ where: { id: itemId, userId }, data: { syncState: "pendiente" } }).catch(() => null);
  }
}

export async function reintentarPendientes(userId: string) {
  const conexion = await prisma().googleConnection.findUnique({ where: { userId } });
  if (conexion?.status !== "conectado") return;

  const hoy = new Date(`${hoyEnSantiago()}T00:00:00Z`);
  const items = await prisma().item.findMany({
    where: {
      userId,
      OR: [{ syncState: "pendiente" }, { status: "confirmado", syncState: "sin_calendario", dueDate: { gte: hoy } }],
    },
    take: 20,
  });
  for (const item of items) await sincronizarItem(userId, item.id);
}
