import { esquemaResultado } from "@/lib/contrato";
import { firmaValida } from "@/lib/firma";
import { guardarResultado } from "@/lib/resultados";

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

  const datos = esquemaResultado.safeParse(leerJson(cuerpo));
  if (!datos.success) return Response.json({ error: "El resultado no cumple el contrato." }, { status: 400 });

  const estado = await guardarResultado(datos.data);
  return Response.json({ estado }, { status: estado === "no_encontrado" ? 404 : 200 });
}
