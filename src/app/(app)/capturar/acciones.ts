"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { borrarCaptura, registrarArchivo, registrarTexto, type Resultado } from "@/lib/capturas";
import { enviarCaptura } from "@/lib/n8n";
import { usuarioActual } from "@/lib/sesion";

async function conSesion(registrar: (userId: string) => Promise<Resultado>): Promise<Resultado> {
  const userId = await usuarioActual();
  if (!userId) return { estado: "error", mensaje: "Tu sesión terminó. Vuelve a entrar." };
  const resultado = await registrar(userId);
  if (resultado.estado === "creada") after(() => enviarCaptura(userId, resultado.id));
  revalidatePath("/capturar");
  return resultado;
}

export async function guardarArchivo(ruta: string) {
  return conSesion((userId) => registrarArchivo(userId, String(ruta)));
}

export async function guardarTexto(texto: string) {
  return conSesion((userId) => registrarTexto(userId, String(texto)));
}

export async function eliminarCaptura(id: string) {
  const userId = await usuarioActual();
  if (!userId) throw new Error("Sin sesión");
  await borrarCaptura(userId, String(id));
  revalidatePath("/capturar");
}
