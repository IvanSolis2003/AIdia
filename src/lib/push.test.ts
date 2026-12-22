import { createECDH, createPublicKey, verify } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cabeceraVapid, cifrarMensaje, enviarPush, esquemaSuscripcion, notificar, pushConfigurado } from "@/lib/push";

type Fila = Record<string, unknown>;

const estado = vi.hoisted(() => ({ suscripciones: [] as Record<string, unknown>[] }));

vi.mock("@/lib/db", () => ({
  prisma: () => ({
    pushSubscription: {
      findMany: async ({ where }: { where: Fila }) => estado.suscripciones.filter((fila) => fila.userId === where.userId),
      deleteMany: async ({ where }: { where: Fila }) => {
        const quedan = estado.suscripciones.filter((fila) => !(fila.id === where.id && fila.userId === where.userId));
        estado.suscripciones.splice(0, estado.suscripciones.length, ...quedan);
      },
    },
  }),
}));

const b = (texto: string) => Buffer.from(texto, "base64url");

const RFC = {
  mensaje: "V2hlbiBJIGdyb3cgdXAsIEkgd2FudCB0byBiZSBhIHdhdGVybWVsb24",
  privadaEmisor: "yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw",
  publicaReceptor: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4",
  auth: "BTBZMqHH6r4Tts7J_aSIgg",
  sal: "DGv6ra1nlYgDCS1FRnbzlw",
  cabecera:
    "DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8",
  cifrado: "8pfeW0KbunFT06SuDKoJH9Ql87S1QUrdirN6GcG7sFz1y1sqLgVi1VhjVkHsUoEsbI_0LpXMuGvnzQ",
};

const aviso = { titulo: "Vence mañana", texto: "Cuenta de luz", url: "/calendario" };

function claves() {
  const par = createECDH("prime256v1");
  par.generateKeys();
  return { publica: par.getPublicKey().toString("base64url"), privada: par.getPrivateKey().toString("base64url") };
}

function suscripcionDeNavegador(endpoint = "https://fcm.googleapis.com/fcm/send/abc") {
  const par = createECDH("prime256v1");
  par.generateKeys();
  return {
    endpoint,
    p256dh: par.getPublicKey().toString("base64url"),
    auth: Buffer.alloc(16, 3).toString("base64url"),
  };
}

beforeEach(() => {
  const vapid = claves();
  vi.stubEnv("VAPID_PUBLIC_KEY", vapid.publica);
  vi.stubEnv("VAPID_PRIVATE_KEY", vapid.privada);
  vi.stubEnv("APP_URL", "https://aldia.example");
  estado.suscripciones.splice(0);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("cifrado del mensaje", () => {
  it("produce exactamente el ejemplo del RFC 8291", () => {
    const resultado = cifrarMensaje(b(RFC.mensaje), b(RFC.publicaReceptor), b(RFC.auth), {
      privada: b(RFC.privadaEmisor),
      sal: b(RFC.sal),
    });
    expect(resultado.equals(Buffer.concat([b(RFC.cabecera), b(RFC.cifrado)]))).toBe(true);
  });

  it("usa una clave y una sal nuevas en cada mensaje", () => {
    const [primero, segundo] = [1, 2].map(() => cifrarMensaje(b(RFC.mensaje), b(RFC.publicaReceptor), b(RFC.auth)));
    expect(primero.equals(segundo)).toBe(false);
  });
});

describe("identificación VAPID", () => {
  it("firma con la clave del servidor para el origen del servicio de push", () => {
    const cabecera = cabeceraVapid("https://fcm.googleapis.com/fcm/send/abc");
    const [, token, clave] = /^vapid t=(.+), k=(.+)$/.exec(cabecera) as RegExpExecArray;
    const [encabezado, datos, firma] = token.split(".");
    expect(clave).toBe(process.env.VAPID_PUBLIC_KEY);
    expect(JSON.parse(b(encabezado).toString())).toEqual({ typ: "JWT", alg: "ES256" });

    const reclamos = JSON.parse(b(datos).toString());
    const ahora = Math.floor(Date.now() / 1000);
    expect(reclamos).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "https://aldia.example" });
    expect(reclamos.exp).toBeGreaterThan(ahora);
    expect(reclamos.exp).toBeLessThanOrEqual(ahora + 24 * 3600);

    const publica = b(clave);
    const llavePublica = createPublicKey({
      key: { kty: "EC", crv: "P-256", x: publica.subarray(1, 33).toString("base64url"), y: publica.subarray(33).toString("base64url") },
      format: "jwk",
    });
    expect(verify("sha256", Buffer.from(`${encabezado}.${datos}`), { key: llavePublica, dsaEncoding: "ieee-p1363" }, b(firma))).toBe(true);
  });

  it("solo está configurado con claves del largo correcto", () => {
    expect(pushConfigurado()).toBe(true);
    vi.stubEnv("VAPID_PRIVATE_KEY", "corta");
    expect(pushConfigurado()).toBe(false);
    vi.stubEnv("VAPID_PRIVATE_KEY", "");
    expect(pushConfigurado()).toBe(false);
  });
});

describe("envío", () => {
  it("entrega con las cabeceras de Web Push y distingue la suscripción caducada", async () => {
    const llamada = vi.fn().mockResolvedValue(new Response(null, { status: 201 }));
    vi.stubGlobal("fetch", llamada);
    expect(await enviarPush(suscripcionDeNavegador(), aviso)).toBe("ok");

    const [destino, opciones] = llamada.mock.calls[0];
    expect(destino).toBe("https://fcm.googleapis.com/fcm/send/abc");
    expect(opciones.headers).toMatchObject({ "Content-Encoding": "aes128gcm", TTL: "86400" });
    expect(opciones.headers.Authorization).toMatch(/^vapid t=/);
    expect(opciones.redirect).toBe("error");
    expect(Buffer.from(opciones.body).subarray(16, 20).readUInt32BE()).toBe(4096);

    for (const [codigo, esperado] of [[404, "caducada"], [410, "caducada"], [429, "error"], [500, "error"]] as const) {
      llamada.mockResolvedValueOnce(new Response(null, { status: codigo }));
      expect(await enviarPush(suscripcionDeNavegador(), aviso)).toBe(esperado);
    }
    llamada.mockRejectedValueOnce(new Error("sin red"));
    expect(await enviarPush(suscripcionDeNavegador(), aviso)).toBe("error");
  });

  it("borra solo las suscripciones caducadas del usuario", async () => {
    estado.suscripciones.push(
      { id: "s1", userId: "ana", ...suscripcionDeNavegador("https://fcm.googleapis.com/fcm/send/viva") },
      { id: "s2", userId: "ana", ...suscripcionDeNavegador("https://fcm.googleapis.com/fcm/send/muerta") },
      { id: "s3", userId: "beto", ...suscripcionDeNavegador("https://fcm.googleapis.com/fcm/send/muerta") },
    );
    vi.stubGlobal(
      "fetch",
      vi.fn(async (destino: string) => new Response(null, { status: destino.endsWith("muerta") ? 410 : 201 })),
    );

    expect(await notificar("ana", aviso)).toBe(1);
    expect(estado.suscripciones.map((fila) => fila.id)).toEqual(["s1", "s3"]);
  });
});

describe("suscripción recibida del navegador", () => {
  const valida = () => {
    const { endpoint, p256dh, auth } = suscripcionDeNavegador();
    return { endpoint, keys: { p256dh, auth } };
  };

  it("acepta los servicios de push conocidos", () => {
    for (const endpoint of [
      "https://fcm.googleapis.com/fcm/send/abc",
      "https://updates.push.services.mozilla.com/wpush/v2/abc",
      "https://web.push.apple.com/abc",
      "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ]) {
      expect(esquemaSuscripcion.safeParse({ ...valida(), endpoint }).success).toBe(true);
    }
  });

  it("rechaza direcciones que no son un servicio de push, para que el servidor no pida cualquier URL", () => {
    for (const endpoint of [
      "http://fcm.googleapis.com/fcm/send/abc",
      "https://localhost/push",
      "https://169.254.169.254/latest",
      "https://fcm.googleapis.com.evil.example/x",
      "https://user:clave@fcm.googleapis.com/x",
      "https://fcm.googleapis.com:8443/x",
    ]) {
      expect(esquemaSuscripcion.safeParse({ ...valida(), endpoint }).success).toBe(false);
    }
  });

  it("rechaza claves con largo o forma incorrectos", () => {
    expect(esquemaSuscripcion.safeParse({ ...valida(), keys: { p256dh: "corta", auth: "corta" } }).success).toBe(false);
    expect(esquemaSuscripcion.safeParse({ endpoint: valida().endpoint }).success).toBe(false);
  });
});
