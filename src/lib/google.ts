import { z } from "zod";
import { cifrar, descifrar, descifrarONulo } from "@/lib/cifrado";
import { prisma } from "@/lib/db";

export const API_CALENDARIO = process.env.GOOGLE_CALENDAR_API_URL ?? "https://www.googleapis.com/calendar/v3";
export const COOKIE_GOOGLE = "aldia_google";

const PERMISOS = {
  principal: "https://www.googleapis.com/auth/calendar.events",
  aldia: "https://www.googleapis.com/auth/calendar.app.created",
};
const URL_AUTORIZACION = "https://accounts.google.com/o/oauth2/v2/auth";
const URL_TOKEN = "https://oauth2.googleapis.com/token";
const URL_REVOCACION = "https://oauth2.googleapis.com/revoke";
const MARGEN_MS = 60_000;

export type Calendario = keyof typeof PERMISOS;
export type ResultadoConexion = "conectado" | "sin_permiso" | "error";
export type Acceso =
  | { estado: "ok"; token: string; calendarId: string }
  | { estado: "sin_conexion" | "expirado" | "error" };

const esquemaToken = z.object({
  access_token: z.string().min(1),
  refresh_token: z.string().min(1).optional(),
  expires_in: z.number().positive(),
  scope: z.string().default(""),
});

const esquemaCalendario = z.object({ id: z.string().min(1) });

export function googleConfigurado() {
  const clave = Buffer.from(process.env.GOOGLE_TOKEN_KEY ?? "", "base64");
  return Boolean(process.env.AUTH_GOOGLE_ID && process.env.AUTH_GOOGLE_SECRET && process.env.APP_URL && clave.length === 32);
}

function urlDeRetorno() {
  return new URL("/api/google/callback", process.env.APP_URL).toString();
}

export function urlDeAutorizacion(estado: string, calendario: Calendario) {
  const url = new URL(URL_AUTORIZACION);
  url.search = new URLSearchParams({
    client_id: process.env.AUTH_GOOGLE_ID ?? "",
    redirect_uri: urlDeRetorno(),
    response_type: "code",
    scope: PERMISOS[calendario],
    access_type: "offline",
    prompt: "consent",
    state: estado,
  }).toString();
  return url.toString();
}

async function pedirToken(datos: Record<string, string>) {
  return fetch(URL_TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.AUTH_GOOGLE_ID ?? "",
      client_secret: process.env.AUTH_GOOGLE_SECRET ?? "",
      ...datos,
    }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
}

async function crearCalendarioPropio(token: string) {
  const respuesta = await fetch(`${API_CALENDARIO}/calendars`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ summary: "AlDía", timeZone: "America/Santiago" }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => null);
  const datos = respuesta?.ok ? esquemaCalendario.safeParse(await respuesta.json().catch(() => null)) : null;
  return datos?.success ? datos.data.id : null;
}

export function conexionDe(userId: string) {
  return prisma().googleConnection.findUnique({ where: { userId }, select: { status: true, calendarId: true } });
}

export async function conectarGoogle(userId: string, codigo: string, calendario: Calendario): Promise<ResultadoConexion> {
  const respuesta = await pedirToken({
    code: codigo,
    redirect_uri: urlDeRetorno(),
    grant_type: "authorization_code",
  });
  const token = respuesta?.ok ? esquemaToken.safeParse(await respuesta.json().catch(() => null)) : null;
  if (!token?.success) return "error";
  const { access_token, refresh_token, expires_in, scope } = token.data;
  const permisos = scope.split(" ");
  if (!permisos.includes(PERMISOS[calendario])) return "sin_permiso";
  if (!refresh_token) return "error";

  const previa = await prisma().googleConnection.findUnique({ where: { userId } });
  const calendarId =
    calendario === "principal"
      ? "primary"
      : previa?.calendarId && previa.calendarId !== "primary"
        ? previa.calendarId
        : await crearCalendarioPropio(access_token);
  if (!calendarId) return "error";

  const datos = {
    accessTokenEncrypted: cifrar(access_token, userId),
    refreshTokenEncrypted: cifrar(refresh_token, userId),
    scopes: permisos,
    calendarId,
    status: "conectado" as const,
    expiresAt: new Date(Date.now() + expires_in * 1000),
  };
  await prisma().googleConnection.upsert({ where: { userId }, create: { userId, ...datos }, update: datos });
  await prisma().auditLog.create({
    data: { userId, action: "conectar_google", entity: "GoogleConnection", detail: { calendario } },
  });
  return "conectado";
}

async function marcarExpirada(userId: string) {
  await prisma().googleConnection.updateMany({ where: { userId }, data: { status: "expirado" } });
  return { estado: "expirado" } as const;
}

export async function tokenDeAcceso(userId: string): Promise<Acceso> {
  const conexion = await prisma().googleConnection.findUnique({ where: { userId } });
  if (!conexion || conexion.status === "desconectado" || !conexion.calendarId) return { estado: "sin_conexion" };
  if (conexion.status === "expirado") return { estado: "expirado" };
  const { calendarId } = conexion;

  try {
    if (conexion.accessTokenEncrypted && conexion.expiresAt && conexion.expiresAt.getTime() - Date.now() > MARGEN_MS) {
      return { estado: "ok", token: descifrar(conexion.accessTokenEncrypted, userId), calendarId };
    }
    if (!conexion.refreshTokenEncrypted) return await marcarExpirada(userId);

    const respuesta = await pedirToken({
      refresh_token: descifrar(conexion.refreshTokenEncrypted, userId),
      grant_type: "refresh_token",
    });
    if (!respuesta) return { estado: "error" };
    if (!respuesta.ok) {
      const motivo = await respuesta.json().catch(() => null);
      return motivo?.error === "invalid_grant" ? await marcarExpirada(userId) : { estado: "error" };
    }
    const token = esquemaToken.safeParse(await respuesta.json().catch(() => null));
    if (!token.success) return { estado: "error" };

    await prisma().googleConnection.updateMany({
      where: { userId },
      data: {
        accessTokenEncrypted: cifrar(token.data.access_token, userId),
        ...(token.data.refresh_token && { refreshTokenEncrypted: cifrar(token.data.refresh_token, userId) }),
        expiresAt: new Date(Date.now() + token.data.expires_in * 1000),
      },
    });
    return { estado: "ok", token: token.data.access_token, calendarId };
  } catch {
    return await marcarExpirada(userId);
  }
}

export async function desconectarGoogle(userId: string) {
  const conexion = await prisma().googleConnection.findUnique({ where: { userId } });
  if (!conexion || conexion.status === "desconectado") return;

  const refresco = conexion.refreshTokenEncrypted ? descifrarONulo(conexion.refreshTokenEncrypted, userId) : null;
  if (refresco) {
    await fetch(URL_REVOCACION, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token: refresco }),
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
  }

  await prisma().googleConnection.updateMany({
    where: { userId },
    data: { accessTokenEncrypted: null, refreshTokenEncrypted: null, scopes: [], expiresAt: null, status: "desconectado" },
  });
  await prisma().item.updateMany({
    where: { userId, OR: [{ syncState: { not: "sin_calendario" } }, { calendarEventId: { not: null } }] },
    data: { syncState: "sin_calendario", calendarEventId: null },
  });
  await prisma().auditLog.create({ data: { userId, action: "desconectar_google", entity: "GoogleConnection" } });
}
