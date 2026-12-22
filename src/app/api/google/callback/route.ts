import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { reintentarPendientes } from "@/lib/calendario";
import { COOKIE_GOOGLE, conectarGoogle } from "@/lib/google";
import { usuarioActual } from "@/lib/sesion";

export async function GET(request: Request) {
  const userId = await usuarioActual();
  if (!userId) redirect("/entrar");

  const parametros = new URL(request.url).searchParams;
  const almacen = await cookies();
  const [estado, calendario] = (almacen.get(COOKIE_GOOGLE)?.value ?? "").split(".");
  almacen.set(COOKIE_GOOGLE, "", { path: "/api/google", maxAge: 0 });

  if (!estado || estado !== parametros.get("state")) redirect("/mas?google=invalido");
  const codigo = parametros.get("code");
  if (parametros.get("error") || !codigo) redirect("/mas?google=cancelado");

  const resultado = await conectarGoogle(userId, codigo, calendario === "aldia" ? "aldia" : "principal");
  if (resultado === "conectado") after(() => reintentarPendientes(userId));
  redirect(`/mas?google=${resultado}`);
}
