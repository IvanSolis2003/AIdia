import { createCipheriv, createECDH, createPrivateKey, hkdfSync, randomBytes, sign } from "node:crypto";
import { z } from "zod";
import { prisma } from "@/lib/db";

const VIGENCIA_VAPID_SEGUNDOS = 12 * 60 * 60;
const TAMANO_REGISTRO = 4096;

export type Suscripcion = { endpoint: string; p256dh: string; auth: string };
export type Entrega = "ok" | "caducada" | "error";
export type Aviso = { titulo: string; texto: string; url: string };

const bytes = (texto: string) => Buffer.from(texto, "base64url");

function esServicioDePush(valor: string) {
  const url = new URL(valor);
  const host = url.hostname;
  return (
    url.protocol === "https:" &&
    url.port === "" &&
    !url.username &&
    !url.password &&
    (host === "fcm.googleapis.com" ||
      host === "web.push.apple.com" ||
      host.endsWith(".push.services.mozilla.com") ||
      host.endsWith(".notify.windows.com"))
  );
}

export const esquemaSuscripcion = z.object({
  endpoint: z.url().max(1000).refine(esServicioDePush),
  keys: z.object({
    p256dh: z.string().refine((valor) => bytes(valor).length === 65 && bytes(valor)[0] === 4),
    auth: z.string().refine((valor) => bytes(valor).length === 16),
  }),
});

export function pushConfigurado() {
  return (
    bytes(process.env.VAPID_PUBLIC_KEY ?? "").length === 65 &&
    bytes(process.env.VAPID_PRIVATE_KEY ?? "").length === 32 &&
    Boolean(process.env.APP_URL)
  );
}

export function cifrarMensaje(
  mensaje: Buffer,
  clavePublicaReceptor: Buffer,
  secretoAuth: Buffer,
  fija?: { privada: Buffer; sal: Buffer },
) {
  const emisor = createECDH("prime256v1");
  if (fija) emisor.setPrivateKey(fija.privada);
  else emisor.generateKeys();
  const clavePublicaEmisor = emisor.getPublicKey();
  const sal = fija?.sal ?? randomBytes(16);
  const derivar = (material: Buffer, salt: Buffer, info: Buffer | string, largo: number) =>
    Buffer.from(hkdfSync("sha256", material, salt, info, largo));

  const material = derivar(
    emisor.computeSecret(clavePublicaReceptor),
    secretoAuth,
    Buffer.concat([Buffer.from("WebPush: info\0"), clavePublicaReceptor, clavePublicaEmisor]),
    32,
  );
  const cifrador = createCipheriv(
    "aes-128-gcm",
    derivar(material, sal, "Content-Encoding: aes128gcm\0", 16),
    derivar(material, sal, "Content-Encoding: nonce\0", 12),
  );
  const cifrado = Buffer.concat([
    cifrador.update(Buffer.concat([mensaje, Buffer.from([2])])),
    cifrador.final(),
    cifrador.getAuthTag(),
  ]);
  const tamano = Buffer.alloc(4);
  tamano.writeUInt32BE(TAMANO_REGISTRO);
  return Buffer.concat([sal, tamano, Buffer.from([clavePublicaEmisor.length]), clavePublicaEmisor, cifrado]);
}

export function cabeceraVapid(endpoint: string) {
  const publica = process.env.VAPID_PUBLIC_KEY ?? "";
  const puntos = bytes(publica);
  const clave = createPrivateKey({
    key: {
      kty: "EC",
      crv: "P-256",
      x: puntos.subarray(1, 33).toString("base64url"),
      y: puntos.subarray(33).toString("base64url"),
      d: process.env.VAPID_PRIVATE_KEY ?? "",
    },
    format: "jwk",
  });
  const codificar = (datos: object) => Buffer.from(JSON.stringify(datos)).toString("base64url");
  const contenido = `${codificar({ typ: "JWT", alg: "ES256" })}.${codificar({
    aud: new URL(endpoint).origin,
    exp: Math.floor(Date.now() / 1000) + VIGENCIA_VAPID_SEGUNDOS,
    sub: process.env.APP_URL,
  })}`;
  const firma = sign("sha256", Buffer.from(contenido), { key: clave, dsaEncoding: "ieee-p1363" });
  return `vapid t=${contenido}.${firma.toString("base64url")}, k=${publica}`;
}

export async function enviarPush(suscripcion: Suscripcion, aviso: Aviso): Promise<Entrega> {
  try {
    const cuerpo = cifrarMensaje(Buffer.from(JSON.stringify(aviso)), bytes(suscripcion.p256dh), bytes(suscripcion.auth));
    const respuesta = await fetch(suscripcion.endpoint, {
      method: "POST",
      headers: {
        Authorization: cabeceraVapid(suscripcion.endpoint),
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        TTL: "86400",
        Urgency: "normal",
      },
      body: new Uint8Array(cuerpo),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (respuesta.ok) return "ok";
    return respuesta.status === 404 || respuesta.status === 410 ? "caducada" : "error";
  } catch {
    return "error";
  }
}

export async function notificar(userId: string, aviso: Aviso) {
  const suscripciones = await prisma().pushSubscription.findMany({ where: { userId } });
  let entregados = 0;
  for (const suscripcion of suscripciones) {
    const entrega = await enviarPush(suscripcion, aviso);
    if (entrega === "ok") entregados++;
    if (entrega === "caducada") await prisma().pushSubscription.deleteMany({ where: { id: suscripcion.id, userId } });
  }
  return entregados;
}
