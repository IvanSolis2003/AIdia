import { createHmac, timingSafeEqual } from "node:crypto";

const VIGENCIA_SEGUNDOS = 5 * 60;

export function marcaActual() {
  return String(Math.floor(Date.now() / 1000));
}

export function firmar(marca: string, contenido: string) {
  const secreto = process.env.N8N_SIGNING_SECRET;
  if (!secreto) throw new Error("Falta la variable de entorno N8N_SIGNING_SECRET");
  return createHmac("sha256", secreto).update(`${marca}.${contenido}`).digest("hex");
}

export function firmaValida(marca: string | null, firma: string | null, contenido: string) {
  if (!marca || !firma) return false;
  const antiguedad = Math.abs(Date.now() / 1000 - Number(marca));
  if (!(antiguedad <= VIGENCIA_SEGUNDOS)) return false;
  const esperada = Buffer.from(firmar(marca, contenido));
  const recibida = Buffer.from(firma);
  return esperada.length === recibida.length && timingSafeEqual(esperada, recibida);
}
