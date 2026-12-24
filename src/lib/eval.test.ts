import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { evaluarCaso } from "../../eval/evaluar.mjs";
import { puntuar, resumir } from "../../eval/puntuar.mjs";

type Caso = { id: string; kind: string; texto: string; esperado: { dueDate: string | null; amountClp: number | null } };

const leer = (ruta: string) => JSON.parse(readFileSync(new URL(`../../${ruta}`, import.meta.url), "utf8"));
const casos: Caso[] = leer("eval/casos.json");
const extractor = leer("n8n/aldia-02-extractor.json");

const respuestaDeGemini = (datos: object) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(datos) }] } }] });

describe("conjunto de evaluación", () => {
  it("tiene 30 casos distintos con respuestas esperadas válidas", () => {
    expect(casos).toHaveLength(30);
    expect(new Set(casos.map((caso) => caso.id)).size).toBe(30);
    for (const caso of casos) {
      expect(["cuenta", "aviso", "garantia", "vencimiento", "otro"]).toContain(caso.kind);
      expect(caso.texto.trim().length).toBeGreaterThan(20);
      const { dueDate, amountClp } = caso.esperado;
      if (dueDate !== null) expect(new Date(`${dueDate}T00:00:00Z`).toJSON()?.startsWith(dueDate)).toBe(true);
      if (amountClp !== null) expect(Number.isInteger(amountClp) && amountClp > 0).toBe(true);
    }
  });

  it("no trae correos, teléfonos ni RUT que parezcan reales", () => {
    for (const caso of casos) {
      expect(caso.texto).not.toMatch(/@|\+56|\b9\d{8}\b/);
      for (const rut of caso.texto.match(/\b\d{1,2}\.\d{3}\.\d{3}-[\dkK]\b/g) ?? []) expect(rut).toBe("11.111.111-1");
    }
  });
});

describe("puntaje", () => {
  const esperado = { dueDate: "2027-01-09", amountClp: 34780 };

  it("cuenta fecha y monto por separado y juntos", () => {
    expect(puntuar(esperado, { dueDate: "2027-01-09", amountClp: 34780, confidence: 0.95 })).toEqual({ fecha: true, monto: true, ambos: true, falsaSegura: false });
    expect(puntuar(esperado, { dueDate: "2027-01-09", amountClp: 1, confidence: 0.95 })).toMatchObject({ fecha: true, monto: false, ambos: false });
    expect(puntuar({ dueDate: null, amountClp: null }, { dueDate: null, amountClp: null, confidence: 0 })).toMatchObject({ ambos: true });
  });

  it("marca como falsa segura la fecha mala con confianza de 0,90 o más", () => {
    expect(puntuar(esperado, { dueDate: "2027-09-01", amountClp: 34780, confidence: 0.9 }).falsaSegura).toBe(true);
    expect(puntuar(esperado, { dueDate: "2027-09-01", amountClp: 34780, confidence: 0.89 }).falsaSegura).toBe(false);
    expect(puntuar(esperado, { dueDate: "2027-01-09", amountClp: 34780, confidence: 0.99 }).falsaSegura).toBe(false);
  });

  it("un caso que falló cuenta como error y no como éxito", () => {
    expect(puntuar(esperado, null)).toEqual({ fecha: false, monto: false, ambos: false, falsaSegura: false });
    expect(puntuar({ dueDate: null, amountClp: null }, null).ambos).toBe(true);
  });

  it("resume en porcentajes con un decimal", () => {
    const fila = (puntos: object) => ({ puntos });
    const filas = [
      fila({ fecha: true, monto: true, ambos: true, falsaSegura: false }),
      fila({ fecha: true, monto: false, ambos: false, falsaSegura: false }),
      fila({ fecha: false, monto: true, ambos: false, falsaSegura: true }),
    ];
    expect(resumir(filas)).toEqual({ casos: 3, fecha: 66.7, monto: 66.7, ambos: 33.3, falsasSeguras: 1 });
    expect(resumir([])).toEqual({ casos: 0, fecha: 0, monto: 0, ambos: 0, falsasSeguras: 0 });
  });
});

describe("ejecución con el flujo real", () => {
  it("manda el documento como dato al Extractor y limpia la respuesta con su código", async () => {
    const llamar = vi.fn(async () => respuestaDeGemini({ title: "Cuenta de luz", dueDate: "2027-01-09", amountClp: 34780, category: "Hogar", confidence: 0.96, evidence: "Vence el 09/01/2027" }));
    const obtenido = await evaluarCaso(extractor, casos[0], { hoy: "2026-12-10", modelo: "modelo-de-prueba", llamar });

    expect(llamar).toHaveBeenCalledOnce();
    const [modelo, solicitud] = llamar.mock.calls[0] as unknown as [string, { contents: { parts: { text: string }[] }[]; systemInstruction: { parts: { text: string }[] } }];
    expect(modelo).toBe("modelo-de-prueba");
    expect(solicitud.contents[0].parts[0].text).toBe(`<documento>\n${casos[0].texto}\n</documento>`);
    expect(solicitud.systemInstruction.parts[0].text).toContain("Hoy es 2026-12-10");
    expect(obtenido).toMatchObject({ dueDate: "2027-01-09", amountClp: 34780, promptVersion: "extractor-v1" });
    expect(puntuar(casos[0].esperado, obtenido).ambos).toBe(true);
  });

  it("falla con claridad si el flujo no es un extractor", async () => {
    await expect(evaluarCaso({ nodes: [] }, casos[0], { hoy: "2026-12-10", modelo: "m", llamar: vi.fn() })).rejects.toThrow("Preparar extracción");
  });
});
