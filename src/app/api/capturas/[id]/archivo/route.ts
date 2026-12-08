import { leerArchivo } from "@/lib/almacen";
import { obtenerCaptura } from "@/lib/capturas";
import { usuarioActual } from "@/lib/sesion";

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const userId = await usuarioActual();
  if (!userId) return new Response("No autenticado.", { status: 401 });

  const { id } = await params;
  const captura = await obtenerCaptura(userId, id);
  const archivo = captura?.fileUrl ? await leerArchivo(captura.fileUrl) : null;
  if (!archivo) return new Response("No encontrado.", { status: 404 });

  return new Response(archivo.contenido, {
    headers: {
      "Content-Type": archivo.tipo,
      "Content-Disposition": "inline",
      "Cache-Control": "private, no-store",
    },
  });
}
