import { z } from "zod";

export const esquemaResultado = z.union([
  z.strictObject({
    captureId: z.string().min(1),
    error: z.string().max(500),
  }),
  z.strictObject({
    captureId: z.string().min(1),
    kind: z.enum(["cuenta", "aviso", "garantia", "vencimiento", "pregunta", "otro"]),
    title: z.string().trim().min(1).max(200),
    dueDate: z.iso.date().nullable(),
    amountClp: z.int().min(0).max(2_000_000_000).nullable(),
    category: z.string().trim().max(60).nullable(),
    confidence: z.number().min(0).max(1),
    evidence: z.string().max(500).nullable(),
    promptVersion: z.string().min(1).max(40),
    validation: z.enum(["ok", "duplicado", "revisar"]).default("ok"),
  }),
]);

export type ResultadoN8n = z.infer<typeof esquemaResultado>;
