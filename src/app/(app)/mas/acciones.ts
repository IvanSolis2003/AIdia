"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { agregarCorreo, quitarCorreo } from "@/lib/correos";
import { prisma } from "@/lib/db";
import { esquemaSuscripcion, notificar, pushConfigurado } from "@/lib/push";
import { usuarioActual } from "@/lib/sesion";

const esquemaAjustes = z.object({ hora: z.string().regex(/^\d{1,2}$/).transform(Number).pipe(z.number().max(23)) });

export async function guardarSuscripcion(datos: unknown, dispositivo: string) {
  const userId = await usuarioActual();
  const suscripcion = esquemaSuscripcion.safeParse(datos);
  if (!userId || !suscripcion.success) return false;

  const { endpoint, keys } = suscripcion.data;
  const device = String(dispositivo).slice(0, 40);
  await prisma().pushSubscription.upsert({
    where: { endpoint },
    create: { userId, endpoint, p256dh: keys.p256dh, auth: keys.auth, device },
    update: { userId, p256dh: keys.p256dh, auth: keys.auth, device },
  });
  await prisma().auditLog.create({ data: { userId, action: "activar_avisos", entity: "PushSubscription", detail: { device } } });
  return true;
}

export async function borrarSuscripcion(endpoint: string) {
  const userId = await usuarioActual();
  if (!userId) return;
  await prisma().pushSubscription.deleteMany({ where: { endpoint: String(endpoint), userId } });
  await prisma().auditLog.create({ data: { userId, action: "desactivar_avisos", entity: "PushSubscription" } });
}

export async function probarAvisos() {
  const userId = await usuarioActual();
  if (!userId || !pushConfigurado()) return 0;
  return notificar(userId, { titulo: "AlDía", texto: "Los avisos funcionan en este dispositivo.", url: "/mas" });
}

export async function guardarAjustesAvisos(datos: FormData) {
  const userId = await usuarioActual();
  const ajustes = esquemaAjustes.safeParse({ hora: datos.get("hora") });
  if (!userId || !ajustes.success) return;

  const cambios = {
    pushPaused: datos.get("pausa") === "on",
    remind3Days: datos.get("tres_dias") === "on",
    weeklySummary: datos.get("resumen") === "on",
    reminderHour: ajustes.data.hora,
  };
  await prisma().user.update({ where: { id: userId }, data: cambios });
  await prisma().auditLog.create({ data: { userId, action: "cambiar_ajustes_avisos", entity: "User", entityId: userId, detail: cambios } });
  revalidatePath("/mas");
}

export async function inscribirCorreo(_anterior: { error: string }, datos: FormData) {
  const userId = await usuarioActual();
  if (!userId) return { error: "Vuelve a iniciar sesión." };
  const resultado = await agregarCorreo(userId, String(datos.get("correo") ?? ""));
  revalidatePath("/mas");
  return { error: resultado.ok ? "" : resultado.mensaje };
}

export async function desinscribirCorreo(id: string) {
  const userId = await usuarioActual();
  if (!userId) return;
  await quitarCorreo(userId, String(id));
  revalidatePath("/mas");
}
