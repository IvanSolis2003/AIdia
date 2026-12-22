import { procesarAvisos } from "@/lib/avisos";
import { firmaValida } from "@/lib/firma";

export async function POST(request: Request) {
  const cuerpo = await request.text();
  if (!firmaValida(request.headers.get("x-aldia-marca"), request.headers.get("x-aldia-firma"), cuerpo)) {
    return Response.json({ error: "Firma no válida." }, { status: 401 });
  }
  return Response.json(await procesarAvisos());
}
