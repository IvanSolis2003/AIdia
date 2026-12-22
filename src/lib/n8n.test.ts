import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/n8n/archivo/route";
import { POST } from "@/app/api/n8n/resultado/route";
import { avisoDeRevision, claveDuplicado, fechaDudosa, seAgendaSola } from "@/lib/decision";
import { firmar, marcaActual } from "@/lib/firma";
import { enviarCaptura } from "@/lib/n8n";
import { resolverItem } from "@/lib/pendientes";

type Fila = Record<string, unknown>;

const estado = vi.hoisted(() => ({
  tablas: { capture: [], extraction: [], item: [], auditLog: [], googleConnection: [] } as Record<
    string,
    Record<string, unknown>[]
  >,
  agendaSola: false,
}));

vi.mock("@/lib/almacen", () => ({
  leerArchivo: async () => ({ url: "u", tipo: "application/pdf", contenido: new Response("%PDF-1.7").body }),
}));

vi.mock("@/lib/db", () => {
  const coincide = (fila: Fila, filtro: Fila): boolean =>
    Object.entries(filtro).every(([campo, valor]) => {
      if (campo === "userId_dedupeKey") return coincide(fila, valor as Fila);
      if (valor && typeof valor === "object" && "notIn" in valor) return !(valor.notIn as unknown[]).includes(fila[campo]);
      if (valor && typeof valor === "object" && "in" in valor) return (valor.in as unknown[]).includes(fila[campo]);
      return fila[campo] === valor;
    });
  const tabla = (nombre: string) => ({
    findUnique: async ({ where }: { where: Fila }) => {
      const fila = estado.tablas[nombre].find((candidata) => coincide(candidata, where));
      return fila ? { ...fila, user: { autoSchedule: estado.agendaSola } } : null;
    },
    findFirst: async ({ where }: { where: Fila }) => estado.tablas[nombre].find((fila) => coincide(fila, where)) ?? null,
    findMany: async ({ where }: { where: Fila }) => estado.tablas[nombre].filter((fila) => coincide(fila, where)),
    create: async ({ data }: { data: Fila }) => {
      const fila = { id: `${nombre}_${estado.tablas[nombre].length + 1}`, ...data };
      estado.tablas[nombre].push(fila);
      return fila;
    },
    updateMany: async ({ where, data }: { where: Fila; data: Fila }) => {
      const filas = estado.tablas[nombre].filter((fila) => coincide(fila, where));
      filas.forEach((fila) => Object.assign(fila, data));
      return { count: filas.length };
    },
  });
  const cliente = {
    capture: tabla("capture"),
    extraction: tabla("extraction"),
    item: tabla("item"),
    auditLog: tabla("auditLog"),
    googleConnection: tabla("googleConnection"),
    $transaction: async (tarea: (tx: unknown) => unknown) => tarea(cliente),
  };
  return { prisma: () => cliente };
});

const resultado = {
  captureId: "cap_1",
  kind: "cuenta",
  title: "Cuenta de luz",
  dueDate: "2027-01-09",
  amountClp: 34780,
  category: "Hogar",
  confidence: 0.96,
  evidence: "Vence el 09/01/2027. Total a pagar $34.780",
  promptVersion: "extractor-v1",
};

function enviarResultado(cuerpo: string, cabeceras?: Record<string, string>) {
  const marca = marcaActual();
  return POST(
    new Request("http://localhost/api/n8n/resultado", {
      method: "POST",
      headers: cabeceras ?? { "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, cuerpo) },
      body: cuerpo,
    }),
  );
}

const recibir = async (datos: object) => (await enviarResultado(JSON.stringify(datos))).json();

function capturar(id: string, userId = "ana") {
  estado.tablas.capture.push({ id, userId, status: "procesando", text: "texto", fileUrl: null });
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-08T15:00:00Z") });
  vi.stubEnv("N8N_SIGNING_SECRET", "secreto-de-prueba");
  vi.stubEnv("APP_URL", "https://aldia.example");
  Object.values(estado.tablas).forEach((filas) => filas.splice(0));
  estado.agendaSola = false;
  capturar("cap_1");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("firma", () => {
  it("rechaza sin firma, con firma ajena o con el cuerpo cambiado", async () => {
    const cuerpo = JSON.stringify(resultado);
    const marca = marcaActual();
    expect((await enviarResultado(cuerpo, {})).status).toBe(401);
    expect((await enviarResultado(cuerpo, { "x-aldia-marca": marca, "x-aldia-firma": "falsa" })).status).toBe(401);
    const deOtroCuerpo = { "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, `${cuerpo} `) };
    expect((await enviarResultado(cuerpo, deOtroCuerpo)).status).toBe(401);
    expect(estado.tablas.item).toEqual([]);
  });

  it("rechaza una firma de más de 5 minutos", async () => {
    const cuerpo = JSON.stringify(resultado);
    const marca = String(Number(marcaActual()) - 301);
    const vieja = { "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, cuerpo) };
    expect((await enviarResultado(cuerpo, vieja)).status).toBe(401);
  });
});

describe("contrato", () => {
  it("rechaza JSON inválido, campos fuera de rango y campos extra", async () => {
    expect((await enviarResultado("{no es json")).status).toBe(400);
    for (const cambio of [{ confidence: 2 }, { dueDate: "09/01/2027" }, { amountClp: -1 }, { userId: "beto" }]) {
      expect((await enviarResultado(JSON.stringify({ ...resultado, ...cambio }))).status).toBe(400);
    }
    expect(estado.tablas.extraction).toEqual([]);
  });

  it("marca la captura como fallida cuando n8n informa un error", async () => {
    expect(await recibir({ captureId: "cap_1", error: "Gemini no respondió" })).toEqual({ estado: "fallo" });
    expect(estado.tablas.capture[0].status).toBe("fallo");
  });
});

describe("resultado", () => {
  it("guarda la extracción y un ítem propuesto para el dueño de la captura", async () => {
    expect(await recibir(resultado)).toEqual({ estado: "guardado" });
    expect(estado.tablas.item).toMatchObject([{ userId: "ana", status: "propuesto", origin: "manual" }]);
    expect(estado.tablas.capture[0].status).toBe("procesada");
  });

  it("no crea nada al repetir la llamada", async () => {
    await recibir(resultado);
    expect(await recibir(resultado)).toEqual({ estado: "repetido" });
    expect(estado.tablas.extraction).toHaveLength(1);
    expect(estado.tablas.item).toHaveLength(1);
  });

  it("no crea un segundo ítem para el mismo vencimiento", async () => {
    await recibir(resultado);
    capturar("cap_2");
    expect(await recibir({ ...resultado, captureId: "cap_2", title: "CUENTA  de Luz" })).toEqual({ estado: "duplicado" });
    expect(estado.tablas.item).toHaveLength(1);
  });

  it("agenda sola y lo registra solo con la opción activa", async () => {
    estado.agendaSola = true;
    await recibir(resultado);
    expect(estado.tablas.item).toMatchObject([{ status: "confirmado", origin: "auto" }]);
    expect(estado.tablas.auditLog).toMatchObject([{ action: "confirmar_auto" }]);
  });

  it("no crea ítem sin fecha", async () => {
    expect(await recibir({ ...resultado, dueDate: null })).toEqual({ estado: "sin_item" });
    expect(estado.tablas.item).toEqual([]);
  });
});

describe("regla de decisión", () => {
  const lectura = { confidence: 0.9, validation: "ok", evidence: "Vence el 09/01/2027" };

  it("exige confianza, validación, evidencia, fecha razonable y opción activa", () => {
    expect(seAgendaSola(lectura, "2027-01-09", true)).toBe(true);
    expect(seAgendaSola(lectura, "2027-01-09", false)).toBe(false);
    expect(seAgendaSola({ ...lectura, confidence: 0.89 }, "2027-01-09", true)).toBe(false);
    expect(seAgendaSola({ ...lectura, validation: "duplicado" }, "2027-01-09", true)).toBe(false);
    expect(seAgendaSola({ ...lectura, evidence: null }, "2027-01-09", true)).toBe(false);
    expect(seAgendaSola(lectura, "2026-12-07", true)).toBe(false);
  });

  it("pide revisar bajo 0,80 o con fechas pasadas o a más de 2 años", () => {
    expect(avisoDeRevision({ confidence: 0.85, validation: "ok" }, "2027-01-09")).toBeNull();
    expect(avisoDeRevision({ confidence: 0.79, validation: "ok" }, "2027-01-09")).toBe("Revisa la fecha");
    expect(fechaDudosa("2028-12-08")).toBe(false);
    expect(fechaDudosa("2028-12-09")).toBe(true);
  });

  it("normaliza la clave anti-duplicado", () => {
    expect(claveDuplicado("Cuenta de  Lúz", "2027-01-09", 100)).toBe(claveDuplicado("cuenta de luz", "2027-01-09", 100));
    expect(claveDuplicado("Cuenta de luz", "2027-01-09", 100)).not.toBe(claveDuplicado("Cuenta de luz", "2027-02-09", 100));
  });
});

describe("envío a n8n", () => {
  it("firma el aviso y entrega el enlace del archivo", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.example/webhook/aldia");
    const llamada = vi.fn().mockResolvedValue(new Response(null, { status: 202 }));
    vi.stubGlobal("fetch", llamada);
    estado.tablas.capture[0] = { ...estado.tablas.capture[0], status: "recibida", fileUrl: "https://blob/a.pdf" };

    await enviarCaptura("ana", "cap_1", [0, 0, 0]);

    const { headers, body } = llamada.mock.calls[0][1];
    expect(headers["x-aldia-firma"]).toBe(firmar(headers["x-aldia-marca"], body));
    const { fileUrl } = JSON.parse(body);
    expect((await GET(new Request(fileUrl))).status).toBe(200);
    expect((await GET(new Request(fileUrl.replace("cap_1", "cap_2")))).status).toBe(401);
    expect(estado.tablas.capture[0].status).toBe("procesando");
  });

  it("reintenta 3 veces y deja la captura como fallida", async () => {
    vi.stubEnv("N8N_WEBHOOK_URL", "https://n8n.example/webhook/aldia");
    const llamada = vi.fn().mockRejectedValue(new Error("sin red"));
    vi.stubGlobal("fetch", llamada);
    estado.tablas.capture[0].status = "recibida";

    await enviarCaptura("ana", "cap_1", [0, 0, 0]);

    expect(llamada).toHaveBeenCalledTimes(4);
    expect(estado.tablas.capture[0].status).toBe("fallo");
  });

  it("deja la captura como recibida si n8n no está configurado", async () => {
    estado.tablas.capture[0].status = "recibida";
    await enviarCaptura("ana", "cap_1");
    expect(estado.tablas.capture[0].status).toBe("recibida");
  });
});

describe("confirmación", () => {
  beforeEach(async () => {
    await recibir(resultado);
  });

  it("no deja actuar sobre el ítem de otro usuario", async () => {
    expect(await resolverItem("beto", "item_1", "confirmar")).toBe(false);
    expect(estado.tablas.item[0].status).toBe("propuesto");
  });

  it("confirma una sola vez y lo registra", async () => {
    estado.tablas.item[0].dueDate = new Date("2027-01-09T00:00:00Z");
    expect(await resolverItem("ana", "item_1", "mover")).toBe(true);
    expect(estado.tablas.item[0].dueDate).toEqual(new Date("2027-01-10T00:00:00Z"));
    expect(await resolverItem("ana", "item_1", "confirmar")).toBe(true);
    expect(await resolverItem("ana", "item_1", "confirmar")).toBe(false);
    expect(await resolverItem("ana", "item_1", "deshacer")).toBe(false);
    expect(estado.tablas.auditLog).toMatchObject([{ action: "mover" }, { action: "confirmar" }]);
  });
});
