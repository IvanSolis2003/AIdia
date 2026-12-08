import { leerArchivo } from "@/lib/almacen";
import { prisma } from "@/lib/db";
import { firmaValida } from "@/lib/firma";

export async function GET(request: Request) {
  const parametros = new URL(request.url).searchParams;
  const captureId = parametros.get("captura") ?? "";
  if (!firmaValida(parametros.get("marca"), parametros.get("firma"), `archivo:${captureId}`)) {
    return new Response("Firma no válida.", { status: 401 });
  }

  const captura = await prisma().capture.findUnique({ where: { id: captureId } });
  const archivo = captura?.fileUrl ? await leerArchivo(captura.fileUrl) : null;
  if (!archivo) return new Response("No encontrado.", { status: 404 });

  return new Response(archivo.contenido, {
    headers: { "Content-Type": archivo.tipo, "Cache-Control": "private, no-store" },
  });
}
