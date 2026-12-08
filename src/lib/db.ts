import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "@/generated/prisma/client";

const globalParaPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

export function prisma() {
  if (!globalParaPrisma.prisma) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("Falta la variable de entorno DATABASE_URL");
    globalParaPrisma.prisma = new PrismaClient({ adapter: new PrismaNeon({ connectionString }) });
  }
  return globalParaPrisma.prisma;
}

export function registrarUsuario(email: string, name: string | null) {
  return prisma().user.upsert({
    where: { email },
    create: { email, name },
    update: { name },
  });
}
