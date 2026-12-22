import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { datosParaConsultor, preguntarAlConsultor } from "@/lib/consultor";
import { firmaValida } from "@/lib/firma";

type Fila = Record<string, unknown>;

const estado = vi.hoisted(() => ({ items: [] as Record<string, unknown>[], llamadas: [] as string[] }));

vi.mock("@/lib/db", () => {
  const leer = async ({ where }: { where: Fila }) => {
    estado.llamadas.push("findMany");
    return estado.items
      .filter((item) => item.userId === where.userId && item.status === "confirmado")
      .filter((item) => (where.amountClp ? item.amountClp !== null : true))
      .filter((item) => (where.dueDate ? (item.dueDate as Date) >= (where.dueDate as { gte: Date }).gte && (item.dueDate as Date) <= (where.dueDate as { lte: Date }).lte : true));
  };
  const tabla = new Proxy(
    { findMany: leer },
    {
      get(objetivo, metodo: string) {
        if (metodo in objetivo) return objetivo[metodo as keyof typeof objetivo];
        return async () => {
          estado.llamadas.push(`ESCRITURA:${metodo}`);
          throw new Error(`El consultor intentó ${metodo}`);
        };
      },
    },
  );
  return { prisma: () => new Proxy({}, { get: () => tabla }) };
});

const item = (userId: string, title: string, dueDate: string, amountClp: number | null, cambio: Fila = {}) => ({
  userId,
  title,
  dueDate: new Date(`${dueDate}T00:00:00Z`),
  amountClp,
  status: "confirmado",
  ...cambio,
});

const respuestaDeN8n = (cuerpo: unknown, estadoHttp = 200) => new Response(JSON.stringify(cuerpo), { status: estadoHttp });

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-08T15:00:00Z") });
  vi.stubEnv("N8N_CONSULTOR_URL", "https://n8n.example/webhook/aldia-consultor");
  vi.stubEnv("N8N_SIGNING_SECRET", "secreto-de-prueba");
  estado.items.splice(0, estado.items.length,
    item("ana", "Cuenta de luz", "2026-12-10", 34780),
    item("ana", "Agua", "2026-12-30", 12000),
    item("ana", "Garantía", "2026-12-11", null),
    item("ana", "Hecho", "2026-12-10", 999, { status: "hecho" }),
    item("beto", "De otra persona", "2026-12-10", 50000),
  );
  estado.llamadas.length = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("datos del consultor", () => {
  it("entrega solo lo confirmado de esa persona: lo que vence esta semana y cuánto hay por pagar", async () => {
    expect(await datosParaConsultor("ana")).toEqual({
      hoy: "2026-12-08",
      semana: {
        cantidad: 2,
        totalClp: 34780,
        items: [
          { title: "Cuenta de luz", dueDate: "2026-12-10", amountClp: 34780 },
          { title: "Garantía", dueDate: "2026-12-11", amountClp: null },
        ],
      },
      porPagar: {
        cantidad: 2,
        totalClp: 46780,
        items: [
          { title: "Cuenta de luz", dueDate: "2026-12-10", amountClp: 34780 },
          { title: "Agua", dueDate: "2026-12-30", amountClp: 12000 },
        ],
      },
    });
  });
});

describe("pregunta", () => {
  it("envía la pregunta firmada y devuelve la respuesta", async () => {
    const llamada = vi.fn().mockResolvedValue(respuestaDeN8n({ respuesta: "Esta semana vencen $34.780." }));
    vi.stubGlobal("fetch", llamada);

    expect(await preguntarAlConsultor("ana", "  ¿Cuánto pago esta semana?  ")).toEqual({
      ok: true,
      respuesta: "Esta semana vencen $34.780.",
    });
    const [destino, { headers, body }] = llamada.mock.calls[0];
    expect(destino).toBe("https://n8n.example/webhook/aldia-consultor");
    expect(firmaValida(headers["x-aldia-marca"], headers["x-aldia-firma"], body)).toBe(true);
    expect(JSON.parse(body)).toMatchObject({ pregunta: "¿Cuánto pago esta semana?", semana: { cantidad: 2 } });
    expect(body).not.toContain("De otra persona");
  });

  it("solo lee: no escribe nada en la base", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(respuestaDeN8n({ respuesta: "Listo." })));
    await preguntarAlConsultor("ana", "¿Qué vence?");
    expect(estado.llamadas.length).toBeGreaterThan(0);
    expect(estado.llamadas.filter((llamada) => llamada.startsWith("ESCRITURA"))).toEqual([]);
  });

  it("rechaza respuestas que no cumplen el formato", async () => {
    const mensaje = "No pudimos consultar ahora. Intenta de nuevo.";
    const llamada = vi.fn();
    vi.stubGlobal("fetch", llamada);

    for (const respuesta of [
      respuestaDeN8n({ respuesta: "ok", accion: "borrar todo" }),
      respuestaDeN8n({ respuesta: "" }),
      respuestaDeN8n({ respuesta: "x".repeat(601) }),
      respuestaDeN8n({ texto: "otra forma" }),
      respuestaDeN8n({ error: "falló" }, 502),
      new Response("no es json"),
    ]) {
      llamada.mockResolvedValueOnce(respuesta);
      expect(await preguntarAlConsultor("ana", "¿Qué vence?")).toEqual({ ok: false, mensaje });
    }
    llamada.mockRejectedValueOnce(new Error("sin red"));
    expect(await preguntarAlConsultor("ana", "¿Qué vence?")).toEqual({ ok: false, mensaje });
  });

  it("no llama a n8n sin configuración, con la pregunta vacía o demasiado larga", async () => {
    const llamada = vi.fn();
    vi.stubGlobal("fetch", llamada);
    expect(await preguntarAlConsultor("ana", "   ")).toMatchObject({ ok: false });
    expect(await preguntarAlConsultor("ana", "a".repeat(301))).toMatchObject({ ok: false });
    vi.stubEnv("N8N_CONSULTOR_URL", "");
    expect(await preguntarAlConsultor("ana", "¿Qué vence?")).toEqual({
      ok: false,
      mensaje: "El consultor todavía no está disponible.",
    });
    expect(llamada).not.toHaveBeenCalled();
  });
});
