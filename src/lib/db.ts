import { neonConfig } from "@neondatabase/serverless";
import { PrismaNeon } from "@prisma/adapter-neon";
import { PrismaClient } from "@/generated/prisma/client";

const globalParaPrisma = globalThis as unknown as { prisma: PrismaClient | undefined };

function usarProxyLocal(proxy: string) {
  neonConfig.wsProxy = () => proxy;
  neonConfig.useSecureWebSocket = false;
  neonConfig.pipelineTLS = false;
  neonConfig.pipelineConnect = false;
}

export function prisma() {
  if (!globalParaPrisma.prisma) {
    const connectionString = process.env.DATABASE_URL;
    if (!connectionString) throw new Error("Falta la variable de entorno DATABASE_URL");
    if (process.env.DATABASE_WS_PROXY) usarProxyLocal(process.env.DATABASE_WS_PROXY);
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
