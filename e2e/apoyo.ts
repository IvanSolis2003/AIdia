import { randomUUID } from "node:crypto";
import { Pool, neonConfig } from "@neondatabase/serverless";
import type { BrowserContext } from "@playwright/test";
import { encode } from "next-auth/jwt";
import { cifrar } from "@/lib/cifrado";
import { firmar, marcaActual } from "@/lib/firma";

neonConfig.wsProxy = () => process.env.DATABASE_WS_PROXY!;
neonConfig.useSecureWebSocket = false;
neonConfig.pipelineTLS = false;
neonConfig.pipelineConnect = false;
const base = new Pool({ connectionString: process.env.DATABASE_URL });

export async function consulta<T = Record<string, unknown>>(sql: string, valores: unknown[] = []) {
  return (await base.query(sql, valores)).rows as T[];
}

export async function contar(tabla: "Capture" | "Item", userId: string, estado?: string) {
  const [fila] = await consulta<{ n: string }>(
    `SELECT count(*) AS n FROM "${tabla}" WHERE "userId" = $1${estado ? " AND status::text = $2" : ""}`,
    estado ? [userId, estado] : [userId],
  );
  return Number(fila.n);
}

export async function origenDeCaptura(userId: string) {
  const [fila] = await consulta<{ origin: string }>(`SELECT origin::text FROM "Capture" WHERE "userId" = $1 LIMIT 1`, [userId]);
  return fila?.origin;
}

export async function accionesRegistradas(userId: string) {
  const filas = await consulta<{ action: string }>(`SELECT action FROM "AuditLog" WHERE "userId" = $1`, [userId]);
  return filas.map((fila) => fila.action);
}

export async function inscribirCorreo(userId: string, address: string) {
  await consulta(`INSERT INTO "InboxSource" (id, "userId", address, mode) VALUES ($1, $2, $3, 'reenvio')`, [randomUUID(), userId, address]);
}

export const CORREO = "e2e@example.com";
const CALENDARIO_FALSO = process.env.GOOGLE_CALENDAR_API_URL!.replace("/calendar/v3", "");
const DIA_MS = 86_400_000;

export function enDias(dias: number) {
  const hoy = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(new Date());
  const iso = new Date(Date.parse(`${hoy}T00:00:00Z`) + dias * DIA_MS).toISOString().slice(0, 10);
  const [anio, mes, dia] = iso.split("-");
  return { iso, chileno: `${dia}/${mes}/${anio}` };
}

export async function nuevoUsuario(opciones: { agendaAutomatica?: boolean; calendario?: boolean } = {}) {
  await consulta(`DELETE FROM "User" WHERE email = $1`, [CORREO]);
  await fetch(`${CALENDARIO_FALSO}/_eventos`, { method: "DELETE" });
  const usuario = { id: randomUUID() };
  await consulta(`INSERT INTO "User" (id, email, name, "autoSchedule") VALUES ($1, $2, 'Persona de prueba', $3)`, [
    usuario.id,
    CORREO,
    opciones.agendaAutomatica ?? false,
  ]);
  if (opciones.calendario) {
    await consulta(
      `INSERT INTO "GoogleConnection" (id, "userId", "accessTokenEncrypted", scopes, "calendarId", status, "expiresAt", "updatedAt")
       VALUES ($1, $2, $3, $4, 'primary', 'conectado', now() + interval '1 hour', now())`,
      [randomUUID(), usuario.id, cifrar("token-de-prueba", usuario.id), ["https://www.googleapis.com/auth/calendar.events"]],
    );
  }
  return usuario;
}

export async function iniciarSesion(contexto: BrowserContext, userId: string) {
  const nombre = "authjs.session-token";
  const valor = await encode({
    token: { email: CORREO, sub: userId, userId },
    secret: process.env.AUTH_SECRET!,
    salt: nombre,
  });
  await contexto.addCookies([{ name: nombre, value: valor, url: process.env.APP_URL! }]);
}

export async function eventosDeGoogle() {
  const respuesta = await fetch(`${CALENDARIO_FALSO}/_eventos`);
  const eventos: { summary: string; status: string; start: { date: string } }[] = await respuesta.json();
  return eventos.filter((evento) => evento.status !== "cancelled");
}

export function enviarCorreo(cuerpo: object) {
  const texto = JSON.stringify(cuerpo);
  const marca = marcaActual();
  return fetch(new URL("/api/n8n/correo", process.env.APP_URL), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, texto) },
    body: texto,
  });
}
