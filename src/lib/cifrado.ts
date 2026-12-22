import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const LARGO_ETIQUETA = 16;

function clave() {
  const valor = process.env.GOOGLE_TOKEN_KEY;
  const bytes = valor ? Buffer.from(valor, "base64") : null;
  if (!bytes || bytes.length !== 32) throw new Error("GOOGLE_TOKEN_KEY debe ser una clave de 32 bytes en base64");
  return bytes;
}

export function cifrar(texto: string, userId: string) {
  const iv = randomBytes(12);
  const cifrador = createCipheriv("aes-256-gcm", clave(), iv, { authTagLength: LARGO_ETIQUETA });
  cifrador.setAAD(Buffer.from(userId));
  const contenido = Buffer.concat([cifrador.update(texto, "utf8"), cifrador.final()]);
  return [iv, cifrador.getAuthTag(), contenido].map((parte) => parte.toString("base64url")).join(".");
}

export function descifrar(valor: string, userId: string) {
  const partes = valor.split(".");
  if (partes.length !== 3) throw new Error("Valor cifrado no válido");
  const [iv, etiqueta, contenido] = partes.map((parte) => Buffer.from(parte, "base64url"));
  const descifrador = createDecipheriv("aes-256-gcm", clave(), iv, { authTagLength: LARGO_ETIQUETA });
  descifrador.setAAD(Buffer.from(userId));
  descifrador.setAuthTag(etiqueta);
  return Buffer.concat([descifrador.update(contenido), descifrador.final()]).toString("utf8");
}

export function descifrarONulo(valor: string, userId: string) {
  try {
    return descifrar(valor, userId);
  } catch {
    return null;
  }
}
