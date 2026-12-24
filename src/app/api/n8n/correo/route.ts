import { after } from "next/server";
import { esquemaCorreo, recibirCorreo } from "@/lib/correos";
import { firmaValida } from "@/lib/firma";
import { enviarCaptura } from "@/lib/n8n";

function leerJson(texto: string): unknown {
  try {
    return JSON.parse(texto);
  } catch {
    return null;
  }
}

export async function POST(request: Request) {
  const cuerpo = await request.text();
  if (!firmaValida(request.headers.get("x-aldia-marca"), request.headers.get("x-aldia-firma"), cuerpo)) {
    return Response.json({ error: "Firma no válida." }, { status: 401 });
  }

  const datos = esquemaCorreo.safeParse(leerJson(cuerpo));
  if (!datos.success) return Response.json({ error: "El correo no cumple el contrato." }, { status: 400 });

  const { estado, creadas } = await recibirCorreo(datos.data);
  after(() => Promise.all(creadas.map(({ userId, id }) => enviarCaptura(userId, id))));
  return Response.json({ estado, capturas: creadas.length });
}
