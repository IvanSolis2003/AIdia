import { auth } from "@/auth";

export async function usuarioActual() {
  const sesion = await auth();
  return sesion?.user?.id ?? null;
}
