import { del, get, put } from "@vercel/blob";

export async function leerArchivo(ubicacion: string) {
  const archivo = await get(ubicacion, { access: "private", useCache: false });
  if (archivo?.statusCode !== 200) return null;
  return { url: archivo.blob.url, tipo: archivo.blob.contentType, contenido: archivo.stream };
}

export function guardarArchivo(ruta: string, contenido: Buffer, tipo: string) {
  return put(ruta, contenido, { access: "private", addRandomSuffix: true, contentType: tipo });
}

export function borrarArchivo(ubicacion: string) {
  return del(ubicacion);
}
