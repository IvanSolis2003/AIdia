export const LIMITE_BYTES = 10 * 1024 * 1024;
export const MAX_TEXTO = 20000;
export const CACHE_COMPARTIDO = "aldia-compartido";
export const TIPOS_PERMITIDOS = [
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/heic",
  "image/heif",
  "application/pdf",
];

export function problemaDeArchivo(tipo: string, tamano: number) {
  if (!TIPOS_PERMITIDOS.includes(tipo)) return "Solo se aceptan imágenes o PDF.";
  if (tamano === 0) return "El archivo está vacío.";
  if (tamano > LIMITE_BYTES) return "El archivo supera los 10 MB.";
  return null;
}

function prefijoDeUsuario(userId: string) {
  return `capturas/${userId}/`;
}

export function rutaDeArchivo(userId: string, nombre: string) {
  const limpio = nombre
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^A-Za-z0-9._-]+/g, "-")
    .replace(/^\.+/, "")
    .slice(-60);
  return prefijoDeUsuario(userId) + (limpio || "archivo");
}

export function esRutaPropia(userId: string, ruta: string) {
  const prefijo = prefijoDeUsuario(userId);
  return ruta.startsWith(prefijo) && /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(ruta.slice(prefijo.length));
}
