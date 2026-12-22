import type { ItemStatus } from "@/generated/prisma/enums";
import { prisma } from "@/lib/db";
import { hoyEnSantiago } from "@/lib/decision";

export type Accion = "confirmar" | "hecho" | "mover" | "descartar" | "deshacer";

const ABIERTOS: ItemStatus[] = ["propuesto", "confirmado"];

export function listarPendientes(userId: string) {
  return prisma().item.findMany({
    where: { userId, status: "propuesto" },
    include: { extraction: true },
    orderBy: { dueDate: "asc" },
  });
}

export function listarAutomaticos(userId: string) {
  return prisma().item.findMany({
    where: { userId, status: "confirmado", origin: "auto", dueDate: { gte: new Date(`${hoyEnSantiago()}T00:00:00Z`) } },
    include: { extraction: true },
    orderBy: { dueDate: "asc" },
  });
}

export function listarConfirmados(userId: string) {
  return prisma().item.findMany({
    where: { userId, status: "confirmado" },
    include: { extraction: true },
    orderBy: { dueDate: "asc" },
    take: 100,
  });
}

export async function resolverItem(userId: string, id: string, accion: Accion) {
  const item = await prisma().item.findFirst({ where: { id, userId } });
  if (!item) return false;

  const cambios = {
    confirmar: { desde: { status: "propuesto" }, datos: { status: "confirmado" } },
    hecho: { desde: { status: "confirmado" }, datos: { status: "hecho" } },
    mover: { desde: { status: { in: ABIERTOS } }, datos: { dueDate: new Date(item.dueDate.getTime() + 86_400_000) } },
    descartar: { desde: { status: { in: ABIERTOS } }, datos: { status: "descartado" } },
    deshacer: { desde: { status: "confirmado", origin: "auto" }, datos: { status: "propuesto", origin: "manual" } },
  } as const;
  if (!Object.hasOwn(cambios, accion)) return false;
  const { desde, datos } = cambios[accion];

  const { count } = await prisma().item.updateMany({ where: { id, userId, ...desde }, data: datos });
  if (!count) return false;
  await prisma().auditLog.create({ data: { userId, action: accion, entity: "Item", entityId: id } });
  return true;
}
