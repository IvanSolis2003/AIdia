import { prisma } from "@/lib/db";
import { hoyEnSantiago } from "@/lib/decision";
import { firmar, marcaActual } from "@/lib/firma";

const ESPERAS_MS = [1000, 3000, 9000];

function enlaceDeArchivo(captureId: string) {
  const marca = marcaActual();
  const enlace = new URL("/api/n8n/archivo", process.env.APP_URL);
  enlace.search = new URLSearchParams({ captura: captureId, marca, firma: firmar(marca, `archivo:${captureId}`) }).toString();
  return enlace.toString();
}

export async function enviarCaptura(userId: string, captureId: string, esperas = ESPERAS_MS) {
  const destino = process.env.N8N_WEBHOOK_URL;
  if (!destino || !process.env.APP_URL || !process.env.N8N_SIGNING_SECRET) return;
  const captura = await prisma().capture.findFirst({ where: { id: captureId, userId } });
  if (!captura) return;

  await prisma().capture.updateMany({
    where: { id: captureId, userId, status: "recibida" },
    data: { status: "procesando" },
  });
  const existentes = await prisma().item.findMany({
    where: { userId, status: { notIn: ["descartado"] } },
    orderBy: { dueDate: "desc" },
    take: 100,
  });

  for (let intento = 0; intento <= esperas.length; intento++) {
    const cuerpo = JSON.stringify({
      captureId,
      today: hoyEnSantiago(),
      text: captura.text,
      fileUrl: captura.fileUrl ? enlaceDeArchivo(captureId) : null,
      items: existentes.map((item) => ({
        title: item.title,
        dueDate: item.dueDate.toISOString().slice(0, 10),
        amountClp: item.amountClp,
      })),
    });
    const marca = marcaActual();
    const respuesta = await fetch(destino, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, cuerpo) },
      body: cuerpo,
      signal: AbortSignal.timeout(10_000),
    }).catch(() => null);
    if (respuesta?.ok) return;
    if (intento < esperas.length) await new Promise((resolver) => setTimeout(resolver, esperas[intento]));
  }

  await prisma().capture.updateMany({
    where: { id: captureId, userId, status: "procesando" },
    data: { status: "fallo" },
  });
}
