import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { procesarAvisos, resumenDeSemana } from "@/lib/avisos";
import { notificar, pushConfigurado } from "@/lib/push";

type Fila = Record<string, unknown>;

const estado = vi.hoisted(() => ({
  tablas: { user: [], item: [], reminder: [] } as Record<string, Record<string, unknown>[]>,
}));

vi.mock("@/lib/push", () => ({ notificar: vi.fn(), pushConfigurado: vi.fn() }));

vi.mock("@/lib/db", () => {
  const igual = (valor: unknown, esperado: unknown) =>
    valor instanceof Date && esperado instanceof Date ? valor.getTime() === esperado.getTime() : valor === esperado;
  const cumple = (valor: unknown, filtro: unknown): boolean => {
    if (!filtro || typeof filtro !== "object" || filtro instanceof Date) return igual(valor, filtro);
    return Object.entries(filtro).every(([operador, esperado]) => {
      if (operador === "in") return (esperado as unknown[]).some((opcion) => igual(valor, opcion));
      if (operador === "gte") return (valor as Date) >= (esperado as Date);
      if (operador === "lte") return (valor as Date) <= (esperado as Date);
      if (operador === "lt") return (valor as Date) < (esperado as Date);
      return false;
    });
  };
  const coincide = (fila: Fila, donde: Fila): boolean =>
    Object.entries(donde).every(([campo, filtro]) => {
      if (campo === "OR") return (filtro as Fila[]).some((opcion) => coincide(fila, opcion));
      if (campo === "pushSubscriptions") return Boolean(fila.conSuscripcion);
      return cumple(fila[campo], filtro);
    });
  const tabla = (nombre: string) => ({
    findMany: async ({ where }: { where: Fila }) =>
      estado.tablas[nombre].filter((fila) => coincide(fila, where)).map((fila) => ({ ...fila })),
    create: async ({ data }: { data: Fila }) => {
      const repetido = estado.tablas[nombre].some((fila) => igual(fila.itemId, data.itemId) && igual(fila.remindAt, data.remindAt));
      if (nombre === "reminder" && repetido) throw Object.assign(new Error("Unique"), { code: "P2002" });
      estado.tablas[nombre].push({ id: `${nombre}_${estado.tablas[nombre].length + 1}`, ...data });
    },
    updateMany: async ({ where, data }: { where: Fila; data: Fila }) => {
      const filas = estado.tablas[nombre].filter((fila) => coincide(fila, where));
      filas.forEach((fila) => Object.assign(fila, data));
      return { count: filas.length };
    },
    deleteMany: async ({ where }: { where: Fila }) => {
      const quedan = estado.tablas[nombre].filter((fila) => !coincide(fila, where));
      estado.tablas[nombre].splice(0, estado.tablas[nombre].length, ...quedan);
    },
  });
  return { prisma: () => ({ user: tabla("user"), item: tabla("item"), reminder: tabla("reminder") }) };
});

const MARTES = "2026-12-08T15:00:00Z";
const DOMINGO = "2026-12-13T15:00:00Z";
const fecha = (texto: string) => new Date(`${texto}T00:00:00Z`);

function usuario(id: string, cambio: Fila = {}) {
  estado.tablas.user.push({
    id,
    pushPaused: false,
    remind3Days: true,
    weeklySummary: true,
    reminderHour: 9,
    lastSummaryOn: null,
    conSuscripcion: true,
    ...cambio,
  });
}

let secuencia = 0;
function vencimiento(dueDate: string, cambio: Fila = {}) {
  estado.tablas.item.push({
    id: `item_${++secuencia}`,
    userId: "ana",
    title: "Cuenta de luz",
    dueDate: fecha(dueDate),
    amountClp: 34780,
    status: "confirmado",
    ...cambio,
  });
}

const avisos = () => vi.mocked(notificar).mock.calls.map(([userId, aviso]) => ({ userId, ...aviso }));

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"], now: new Date(MARTES) });
  Object.values(estado.tablas).forEach((filas) => filas.splice(0));
  vi.mocked(notificar).mockReset().mockResolvedValue(1);
  vi.mocked(pushConfigurado).mockReturnValue(true);
  usuario("ana");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("recordatorios", () => {
  it("avisa a 3 días y a 1 día, y solo lo confirmado", async () => {
    vencimiento("2026-12-11");
    vencimiento("2026-12-09", { title: "Agua" });
    vencimiento("2026-12-10", { title: "Gas" });
    vencimiento("2026-12-09", { title: "Propuesto", status: "propuesto" });
    vencimiento("2026-12-09", { title: "Hecho", status: "hecho" });

    expect(await procesarAvisos()).toMatchObject({ usuarios: 1, enviados: 2, fallidos: 0 });
    expect(avisos()).toEqual([
      { userId: "ana", titulo: "Vence en 3 días", texto: expect.stringContaining("Cuenta de luz"), url: "/calendario" },
      { userId: "ana", titulo: "Vence mañana", texto: "Agua · $34.780", url: "/calendario" },
    ]);
  });

  it("agrupa varios vencimientos del mismo día en un solo aviso", async () => {
    vencimiento("2026-12-09", { title: "Agua" });
    vencimiento("2026-12-09", { title: "Luz" });
    await procesarAvisos();
    expect(avisos()).toMatchObject([{ titulo: "Vence mañana", texto: "Agua y 1 más" }]);
  });

  it("no envía dos veces, ni al repetirse la llamada ni al correr dos a la vez", async () => {
    vencimiento("2026-12-11");
    vencimiento("2026-12-09", { title: "Agua" });
    await procesarAvisos();
    await procesarAvisos();
    await Promise.all([procesarAvisos(), procesarAvisos()]);
    expect(avisos()).toHaveLength(2);
    expect(estado.tablas.reminder).toHaveLength(2);
  });

  it("vuelve a intentar si el aviso no llegó a ningún dispositivo", async () => {
    vencimiento("2026-12-09");
    vi.mocked(notificar).mockResolvedValueOnce(0);
    expect(await procesarAvisos()).toMatchObject({ enviados: 0 });
    expect(estado.tablas.reminder).toEqual([]);

    expect(await procesarAvisos()).toMatchObject({ enviados: 1 });
    expect(estado.tablas.reminder).toHaveLength(1);
  });

  it("respeta la pausa, la falta de dispositivos y la hora elegida", async () => {
    vencimiento("2026-12-09");
    estado.tablas.user[0].pushPaused = true;
    await procesarAvisos();
    estado.tablas.user[0].pushPaused = false;
    estado.tablas.user[0].conSuscripcion = false;
    await procesarAvisos();
    estado.tablas.user[0].conSuscripcion = true;
    estado.tablas.user[0].reminderHour = 14;
    await procesarAvisos();
    expect(notificar).not.toHaveBeenCalled();

    vi.setSystemTime(new Date("2026-12-08T17:30:00Z"));
    await procesarAvisos();
    expect(notificar).toHaveBeenCalledTimes(1);
  });

  it("omite el aviso de 3 días si la persona lo desactivó, pero no el de 1 día", async () => {
    estado.tablas.user[0].remind3Days = false;
    vencimiento("2026-12-11");
    vencimiento("2026-12-09", { title: "Agua" });
    await procesarAvisos();
    expect(avisos()).toMatchObject([{ titulo: "Vence mañana" }]);
  });

  it("no hace nada si las claves de push no están configuradas", async () => {
    vi.mocked(pushConfigurado).mockReturnValue(false);
    vencimiento("2026-12-09");
    expect(await procesarAvisos()).toEqual({ usuarios: 0, enviados: 0, fallidos: 0 });
    expect(estado.tablas.reminder).toEqual([]);
  });

  it("cada persona recibe solo lo suyo y la falla de una no frena a la otra", async () => {
    usuario("beto");
    vencimiento("2026-12-09", { title: "De Ana" });
    vencimiento("2026-12-09", { title: "De Beto", userId: "beto" });
    vi.mocked(notificar).mockRejectedValueOnce(new Error("push caído"));

    expect(await procesarAvisos()).toMatchObject({ usuarios: 2, enviados: 1, fallidos: 1 });
    expect(avisos()).toMatchObject([{ userId: "ana" }, { userId: "beto", texto: expect.stringContaining("De Beto") }]);
  });
});

describe("resumen de los domingos", () => {
  beforeEach(() => {
    vi.setSystemTime(new Date(DOMINGO));
    vencimiento("2026-12-17", { amountClp: 10000 });
    vencimiento("2026-12-18", { title: "Agua", amountClp: 5000 });
    vencimiento("2026-12-30", { title: "Lejano" });
  });

  it("suma lo que vence en la semana y se envía una sola vez por domingo", async () => {
    await procesarAvisos();
    await procesarAvisos();
    expect(avisos()).toEqual([{ userId: "ana", titulo: "Tu semana en AlDía", texto: "2 vencimientos · $15.000", url: "/calendario" }]);
    expect(estado.tablas.user[0].lastSummaryOn).toEqual(fecha("2026-12-13"));
  });

  it("no se envía otros días ni si la persona lo desactivó", async () => {
    estado.tablas.user[0].weeklySummary = false;
    await procesarAvisos();
    estado.tablas.user[0].weeklySummary = true;
    vi.setSystemTime(new Date("2026-12-12T15:00:00Z"));
    await procesarAvisos();
    expect(notificar).not.toHaveBeenCalled();
  });

  it("se reintenta si no llegó a ningún dispositivo y no avisa cuando no hay nada", async () => {
    vi.mocked(notificar).mockResolvedValueOnce(0);
    await procesarAvisos();
    expect(estado.tablas.user[0].lastSummaryOn).toBeNull();
    await procesarAvisos();
    expect(notificar).toHaveBeenCalledTimes(2);

    estado.tablas.item.splice(0);
    estado.tablas.user[0].lastSummaryOn = null;
    await procesarAvisos();
    expect(notificar).toHaveBeenCalledTimes(2);
  });
});

describe("resumen de la semana", () => {
  it("cuenta hoy y los 6 días siguientes, solo de esa persona", async () => {
    vencimiento("2026-12-08", { amountClp: 1000 });
    vencimiento("2026-12-14", { amountClp: 2000 });
    vencimiento("2026-12-15", { amountClp: 4000 });
    vencimiento("2026-12-10", { userId: "beto", amountClp: 8000 });
    vencimiento("2026-12-10", { amountClp: null, title: "Garantía" });

    const { cantidad, totalClp } = await resumenDeSemana("ana", "2026-12-08");
    expect({ cantidad, totalClp }).toEqual({ cantidad: 3, totalClp: 3000 });
  });
});
