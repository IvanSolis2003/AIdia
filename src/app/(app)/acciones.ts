"use server";

import { revalidatePath } from "next/cache";
import { reintentarPendientes, sincronizarItem } from "@/lib/calendario";
import { preguntarAlConsultor } from "@/lib/consultor";
import { prisma } from "@/lib/db";
import { desconectarGoogle } from "@/lib/google";
import { resolverItem, type Accion } from "@/lib/pendientes";
import { usuarioActual } from "@/lib/sesion";

export async function resolver(id: string, accion: Accion) {
  const userId = await usuarioActual();
  if (!userId) return;
  if (await resolverItem(userId, String(id), accion)) await sincronizarItem(userId, String(id));
  revalidatePath("/");
  revalidatePath("/calendario");
}

export async function preguntar(_anterior: { respuesta: string; error: string }, datos: FormData) {
  const userId = await usuarioActual();
  if (!userId) return { respuesta: "", error: "Vuelve a iniciar sesión." };
  const resultado = await preguntarAlConsultor(userId, String(datos.get("pregunta") ?? ""));
  return resultado.ok ? { respuesta: resultado.respuesta, error: "" } : { respuesta: "", error: resultado.mensaje };
}

export async function reintentarCalendario() {
  const userId = await usuarioActual();
  if (!userId) return;
  await reintentarPendientes(userId);
  revalidatePath("/calendario");
}

export async function desconectarCalendario() {
  const userId = await usuarioActual();
  if (!userId) return;
  await desconectarGoogle(userId);
  revalidatePath("/mas");
  revalidatePath("/calendario");
}

export async function cambiarAgendaAutomatica(activa: boolean) {
  const userId = await usuarioActual();
  if (!userId) return;
  const autoSchedule = activa === true;
  await prisma().user.update({ where: { id: userId }, data: { autoSchedule } });
  await prisma().auditLog.create({
    data: { userId, action: "cambiar_agenda_automatica", entity: "User", entityId: userId, detail: { autoSchedule } },
  });
  revalidatePath("/mas");
}
