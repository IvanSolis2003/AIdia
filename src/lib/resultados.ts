import { sincronizarItem } from "@/lib/calendario";
import type { ResultadoN8n } from "@/lib/contrato";
import { prisma } from "@/lib/db";
import { claveDuplicado, seAgendaSola } from "@/lib/decision";

export async function guardarResultado(datos: ResultadoN8n) {
  const captura = await prisma().capture.findUnique({
    where: { id: datos.captureId },
    include: { user: { select: { autoSchedule: true } } },
  });
  if (!captura) return "no_encontrado";
  const { id, userId } = captura;
  let agendado: string | null = null;

  const estado = await prisma().$transaction(async (tx) => {
    const tomada = await tx.capture.updateMany({
      where: { id, userId, status: { notIn: ["procesada"] } },
      data: { status: "error" in datos ? "fallo" : "procesada" },
    });
    if (!tomada.count) return "repetido";

    if ("error" in datos) {
      await tx.auditLog.create({
        data: { userId, action: "extraccion_fallida", entity: "Capture", entityId: id, detail: { error: datos.error } },
      });
      return "fallo";
    }

    const fecha = datos.dueDate ? new Date(`${datos.dueDate}T00:00:00Z`) : null;
    const extraccion = await tx.extraction.create({
      data: {
        userId,
        captureId: id,
        kind: datos.kind,
        title: datos.title,
        dueDate: fecha,
        amountClp: datos.amountClp,
        category: datos.category,
        confidence: datos.confidence,
        evidence: datos.evidence,
        rawJson: datos,
        promptVersion: datos.promptVersion,
      },
    });
    if (!datos.dueDate || !fecha || datos.kind === "otro" || datos.kind === "pregunta") return "sin_item";

    const dedupeKey = claveDuplicado(datos.title, datos.dueDate, datos.amountClp);
    const previo = await tx.item.findUnique({ where: { userId_dedupeKey: { userId, dedupeKey } } });
    if (previo) {
      await tx.auditLog.create({
        data: { userId, action: "descartar_duplicado", entity: "Item", entityId: previo.id, detail: { captureId: id } },
      });
      return "duplicado";
    }

    const sola = seAgendaSola(datos, datos.dueDate, captura.user.autoSchedule);
    const item = await tx.item.create({
      data: {
        userId,
        extractionId: extraccion.id,
        title: datos.title,
        dueDate: fecha,
        amountClp: datos.amountClp,
        category: datos.category,
        status: sola ? "confirmado" : "propuesto",
        origin: sola ? "auto" : "manual",
        dedupeKey,
      },
    });
    if (sola) {
      await tx.auditLog.create({ data: { userId, action: "confirmar_auto", entity: "Item", entityId: item.id } });
      agendado = item.id;
    }
    return "guardado";
  });
  if (agendado) await sincronizarItem(userId, agendado);
  return estado;
}
