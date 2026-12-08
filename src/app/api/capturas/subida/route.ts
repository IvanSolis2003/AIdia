import { handleUpload, type HandleUploadBody } from "@vercel/blob/client";
import { LIMITE_BYTES, TIPOS_PERMITIDOS, esRutaPropia } from "@/lib/archivos";
import { usuarioActual } from "@/lib/sesion";

export async function POST(request: Request) {
  const userId = await usuarioActual();
  if (!userId) return Response.json({ error: "No autenticado." }, { status: 401 });

  try {
    const respuesta = await handleUpload({
      request,
      body: (await request.json()) as HandleUploadBody,
      onBeforeGenerateToken: async (ruta) => {
        if (!esRutaPropia(userId, ruta)) throw new Error("Ruta no permitida");
        return { allowedContentTypes: TIPOS_PERMITIDOS, maximumSizeInBytes: LIMITE_BYTES, addRandomSuffix: true };
      },
    });
    return Response.json(respuesta);
  } catch {
    return Response.json({ error: "No pudimos preparar la subida." }, { status: 400 });
  }
}
