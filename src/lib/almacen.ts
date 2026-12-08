import { del, get } from "@vercel/blob";

export async function leerArchivo(ubicacion: string) {
  const archivo = await get(ubicacion, { access: "private", useCache: false });
  if (archivo?.statusCode !== 200) return null;
  return { url: archivo.blob.url, tipo: archivo.blob.contentType, contenido: archivo.stream };
}

export function borrarArchivo(ubicacion: string) {
  return del(ubicacion);
}
