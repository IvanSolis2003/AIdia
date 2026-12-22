import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_GOOGLE, googleConfigurado, urlDeAutorizacion } from "@/lib/google";
import { usuarioActual } from "@/lib/sesion";

export async function GET(request: Request) {
  const userId = await usuarioActual();
  if (!userId) redirect("/entrar");
  if (!googleConfigurado()) redirect("/mas?google=sin_configurar");

  const calendario = new URL(request.url).searchParams.get("calendario") === "aldia" ? "aldia" : "principal";
  const estado = randomBytes(24).toString("base64url");
  (await cookies()).set(COOKIE_GOOGLE, `${estado}.${calendario}`, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/api/google",
    maxAge: 600,
  });
  redirect(urlDeAutorizacion(estado, calendario));
}
