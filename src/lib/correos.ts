import { z } from "zod";
import { guardarArchivo } from "@/lib/almacen";
import { MAX_TEXTO, TIPOS_PERMITIDOS, rutaDeArchivo } from "@/lib/archivos";
import { registrarArchivo, registrarTexto, type Resultado } from "@/lib/capturas";
import { prisma } from "@/lib/db";

export const MAX_CORREOS = 5;
export const MAX_ADJUNTO_BYTES = 3 * 1024 * 1024;
const MIN_CUERPO_CON_ADJUNTO = 40;

const direccion = z.string().trim().toLowerCase().pipe(z.email().max(254));

export const esquemaCorreo = z.strictObject({
  remitente: direccion,
  asunto: z.string().max(300).default(""),
  texto: z.string().max(500_000).default(""),
  autenticado: z.boolean(),
  adjunto: z
    .strictObject({
      nombre: z.string().max(120),
      tipo: z.string().max(100),
      contenido: z.string().max(Math.ceil((MAX_ADJUNTO_BYTES * 4) / 3) + 4),
    })
    .optional(),
});

export type Correo = z.infer<typeof esquemaCorreo>;
export type Recibido = { estado: "descartado" | "recibido"; creadas: { userId: string; id: string }[] };

export function listarCorreos(userId: string) {
  return prisma().inboxSource.findMany({
    where: { userId },
    orderBy: { createdAt: "asc" },
    select: { id: true, address: true },
  });
}

export async function agregarCorreo(userId: string, entrada: string) {
  const correo = direccion.safeParse(entrada);
  if (!correo.success) return { ok: false, mensaje: "Escribe un correo válido." };
  if ((await prisma().inboxSource.count({ where: { userId } })) >= MAX_CORREOS) {
    return { ok: false, mensaje: `Puedes inscribir hasta ${MAX_CORREOS} correos.` };
  }
  try {
    const fuente = await prisma().inboxSource.create({ data: { userId, address: correo.data, mode: "reenvio" } });
    await prisma().auditLog.create({ data: { userId, action: "inscribir_correo", entity: "InboxSource", entityId: fuente.id } });
  } catch (fallo) {
    if ((fallo as { code?: string }).code === "P2002") return { ok: false, mensaje: "Ese correo ya está inscrito." };
    throw fallo;
  }
  return { ok: true, mensaje: "" };
}

export async function quitarCorreo(userId: string, id: string) {
  const { count } = await prisma().inboxSource.deleteMany({ where: { id, userId } });
  if (count > 0) await prisma().auditLog.create({ data: { userId, action: "quitar_correo", entity: "InboxSource", entityId: id } });
  return count > 0;
}

async function capturarAdjunto(userId: string, adjunto: NonNullable<Correo["adjunto"]>): Promise<Resultado> {
  const contenido = Buffer.from(adjunto.contenido, "base64");
  if (!TIPOS_PERMITIDOS.includes(adjunto.tipo) || contenido.length === 0 || contenido.length > MAX_ADJUNTO_BYTES) {
    return { estado: "error", mensaje: "El adjunto no sirve." };
  }
  const guardado = await guardarArchivo(rutaDeArchivo(userId, adjunto.nombre), contenido, adjunto.tipo);
  return registrarArchivo(userId, guardado.pathname, "correo");
}

async function capturarCorreo(userId: string, correo: Correo) {
  const resultados: Resultado[] = [];
  if (correo.adjunto) resultados.push(await capturarAdjunto(userId, correo.adjunto));
  const conAdjunto = resultados.some((resultado) => resultado.estado !== "error");
  const cuerpo = [correo.asunto, correo.texto]
    .map((parte) => parte.trim())
    .filter(Boolean)
    .join("\n\n")
    .slice(0, MAX_TEXTO);
  if (cuerpo && (!conAdjunto || correo.texto.trim().length >= MIN_CUERPO_CON_ADJUNTO)) {
    resultados.push(await registrarTexto(userId, cuerpo, "correo"));
  }
  return resultados.flatMap((resultado) => (resultado.estado === "creada" ? [resultado.id] : []));
}

export async function recibirCorreo(correo: Correo): Promise<Recibido> {
  const fuentes = await prisma().inboxSource.findMany({
    where: { address: correo.remitente, active: true },
    select: { userId: true },
  });
  if (fuentes.length === 0) return { estado: "descartado", creadas: [] };

  const creadas: Recibido["creadas"] = [];
  for (const { userId } of fuentes) {
    if (!correo.autenticado) {
      await prisma().auditLog.create({
        data: { userId, action: "correo_descartado", entity: "InboxSource", detail: { motivo: "sin_autenticar" } },
      });
      continue;
    }
    const ids = await capturarCorreo(userId, correo);
    creadas.push(...ids.map((id) => ({ userId, id })));
    await prisma().auditLog.create({
      data: { userId, action: "correo_recibido", entity: "Capture", detail: { capturas: ids.length } },
    });
  }
  return { estado: correo.autenticado ? "recibido" : "descartado", creadas };
}
