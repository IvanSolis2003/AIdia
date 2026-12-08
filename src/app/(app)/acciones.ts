"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/db";
import { resolverItem, type Accion } from "@/lib/pendientes";
import { usuarioActual } from "@/lib/sesion";

export async function resolver(id: string, accion: Accion) {
  const userId = await usuarioActual();
  if (!userId) return;
  await resolverItem(userId, String(id), accion);
  revalidatePath("/");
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
