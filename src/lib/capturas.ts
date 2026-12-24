import { createHash } from "node:crypto";
import { borrarArchivo, leerArchivo } from "@/lib/almacen";
import { LIMITE_BYTES, MAX_TEXTO, esRutaPropia } from "@/lib/archivos";
import { prisma } from "@/lib/db";

export type Resultado = { estado: "creada"; id: string } | { estado: "repetida" } | { estado: "error"; mensaje: string };

type DatosCaptura = {
  userId: string;
  origin: "foto" | "pdf" | "texto" | "correo";
  hash: string;
  fileUrl?: string;
  text?: string;
};

const MARCAS_HEIF = ["heic", "heix", "hevc", "heim", "heis", "heif", "mif1", "msf1"];

function error(mensaje: string): Resultado {
  return { estado: "error", mensaje };
}

function huella(contenido: Buffer | string) {
  return createHash("sha256").update(contenido).digest("hex");
}

function origenSegunContenido(contenido: Buffer) {
  const texto = (desde: number, hasta: number) => contenido.subarray(desde, hasta).toString("latin1");
  if (texto(0, 5) === "%PDF-") return "pdf";
  const esImagen =
    texto(0, 3) === "\xFF\xD8\xFF" ||
    texto(0, 8) === "\x89PNG\r\n\x1A\n" ||
    (texto(0, 4) === "RIFF" && texto(8, 12) === "WEBP") ||
    (texto(4, 8) === "ftyp" && MARCAS_HEIF.includes(texto(8, 12)));
  return esImagen ? "foto" : null;
}

async function crearSiNoExiste(datos: DatosCaptura) {
  const donde = { userId_hash: { userId: datos.userId, hash: datos.hash } };
  const previa = await prisma().capture.findUnique({ where: donde });
  if (previa) return { nueva: false, captura: previa };
  try {
    const captura = await prisma().capture.create({ data: { ...datos, status: "recibida" } });
    return { nueva: true, captura };
  } catch (fallo) {
    const ganadora = await prisma().capture.findUnique({ where: donde });
    if (ganadora) return { nueva: false, captura: ganadora };
    throw fallo;
  }
}

export async function registrarArchivo(userId: string, ruta: string, origen?: "correo"): Promise<Resultado> {
  if (!esRutaPropia(userId, ruta)) return error("No tienes acceso a ese archivo.");
  const archivo = await leerArchivo(ruta);
  if (!archivo) return error("No encontramos el archivo. Súbelo otra vez.");

  const contenido = Buffer.from(await new Response(archivo.contenido).arrayBuffer());
  const origin = origenSegunContenido(contenido);
  if (!origin || contenido.length > LIMITE_BYTES) {
    await borrarArchivo(archivo.url);
    return error("Solo se aceptan imágenes o PDF de hasta 10 MB.");
  }

  const { nueva, captura } = await crearSiNoExiste({
    userId,
    origin: origen ?? origin,
    hash: huella(contenido),
    fileUrl: archivo.url,
  });
  if (nueva) return { estado: "creada", id: captura.id };
  if (captura.fileUrl !== archivo.url) await borrarArchivo(archivo.url);
  return { estado: "repetida" };
}

export async function registrarTexto(userId: string, texto: string, origen: "texto" | "correo" = "texto"): Promise<Resultado> {
  const limpio = texto.replace(/\r\n/g, "\n").trim();
  if (!limpio) return error("Pega un texto antes de guardar.");
  if (limpio.length > MAX_TEXTO) return error("El texto es demasiado largo.");
  const { nueva, captura } = await crearSiNoExiste({ userId, origin: origen, hash: huella(limpio), text: limpio });
  return nueva ? { estado: "creada", id: captura.id } : { estado: "repetida" };
}

export function listarCapturas(userId: string) {
  return prisma().capture.findMany({
    where: { userId },
    orderBy: { createdAt: "desc" },
    take: 50,
    include: { extractions: { select: { kind: true, dueDate: true, _count: { select: { items: true } } } } },
  });
}

type Lectura = { kind: string; dueDate: Date | null; _count: { items: number } };

export function motivoSinAgenda(lectura?: Lectura) {
  if (!lectura || lectura._count.items > 0) return null;
  if (lectura.kind === "otro" || lectura.kind === "pregunta") return "No encontramos nada que agendar.";
  if (!lectura.dueDate) return "No encontramos una fecha.";
  return "Ya tenías este vencimiento, así que no lo repetimos.";
}

export function obtenerCaptura(userId: string, id: string) {
  return prisma().capture.findFirst({ where: { id, userId } });
}

export async function borrarCaptura(userId: string, id: string) {
  const captura = await obtenerCaptura(userId, id);
  if (!captura) return false;
  if (captura.fileUrl) await borrarArchivo(captura.fileUrl);
  await prisma().$transaction([
    prisma().item.deleteMany({
      where: { userId, status: { in: ["propuesto", "descartado"] }, extraction: { captureId: id } },
    }),
    prisma().capture.deleteMany({ where: { id, userId } }),
  ]);
  return true;
}
