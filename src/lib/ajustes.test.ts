import { beforeEach, describe, expect, it, vi } from "vitest";
import { borrarSuscripcion, guardarAjustesAvisos, guardarSuscripcion, probarAvisos } from "@/app/(app)/mas/acciones";
import { notificar } from "@/lib/push";

type Fila = Record<string, unknown>;

const estado = vi.hoisted(() => ({
  userId: "ana" as string | null,
  suscripciones: [] as Record<string, unknown>[],
  usuarios: [] as Record<string, unknown>[],
  auditoria: [] as Record<string, unknown>[],
}));

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/sesion", () => ({ usuarioActual: async () => estado.userId }));
vi.mock("@/lib/push", async (original) => ({
  ...(await original<object>()),
  notificar: vi.fn(async () => 1),
  pushConfigurado: () => true,
}));
vi.mock("@/lib/db", () => ({
  prisma: () => ({
    auditLog: { create: async ({ data }: { data: Fila }) => estado.auditoria.push(data) },
    user: {
      update: async ({ where, data }: { where: Fila; data: Fila }) => {
        Object.assign(estado.usuarios.find((usuario) => usuario.id === where.id) ?? {}, data);
      },
    },
    pushSubscription: {
      upsert: async ({ where, create, update }: { where: Fila; create: Fila; update: Fila }) => {
        const fila = estado.suscripciones.find((candidata) => candidata.endpoint === where.endpoint);
        if (fila) Object.assign(fila, update);
        else estado.suscripciones.push(create);
      },
      deleteMany: async ({ where }: { where: Fila }) => {
        const quedan = estado.suscripciones.filter((fila) => !(fila.endpoint === where.endpoint && fila.userId === where.userId));
        estado.suscripciones.splice(0, estado.suscripciones.length, ...quedan);
      },
    },
  }),
}));

const clavePublica = Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url");
const navegador = (endpoint = "https://fcm.googleapis.com/fcm/send/abc") => ({
  endpoint,
  keys: { p256dh: clavePublica, auth: Buffer.alloc(16, 2).toString("base64url") },
});

function formulario(campos: Record<string, string>) {
  const datos = new FormData();
  Object.entries(campos).forEach(([nombre, valor]) => datos.set(nombre, valor));
  return datos;
}

beforeEach(() => {
  estado.userId = "ana";
  estado.suscripciones.splice(0);
  estado.auditoria.splice(0);
  estado.usuarios.splice(0, estado.usuarios.length, { id: "ana", pushPaused: false, remind3Days: true, weeklySummary: true, reminderHour: 9 });
  vi.mocked(notificar).mockClear();
});

describe("suscripciones", () => {
  it("guarda la suscripción a nombre de quien tiene la sesión", async () => {
    expect(await guardarSuscripcion(navegador(), "iPhone")).toBe(true);
    expect(estado.suscripciones).toMatchObject([{ userId: "ana", endpoint: "https://fcm.googleapis.com/fcm/send/abc", device: "iPhone" }]);
    expect(estado.auditoria).toMatchObject([{ action: "activar_avisos", userId: "ana" }]);
  });

  it("no guarda direcciones que no son un servicio de push ni sin sesión", async () => {
    expect(await guardarSuscripcion(navegador("https://169.254.169.254/latest"), "iPhone")).toBe(false);
    expect(await guardarSuscripcion({ endpoint: "https://fcm.googleapis.com/x" }, "iPhone")).toBe(false);
    estado.userId = null;
    expect(await guardarSuscripcion(navegador(), "iPhone")).toBe(false);
    expect(estado.suscripciones).toEqual([]);
  });

  it("solo borra las suscripciones propias", async () => {
    await guardarSuscripcion(navegador(), "iPhone");
    estado.userId = "beto";
    await borrarSuscripcion("https://fcm.googleapis.com/fcm/send/abc");
    expect(estado.suscripciones).toHaveLength(1);
    estado.userId = "ana";
    await borrarSuscripcion("https://fcm.googleapis.com/fcm/send/abc");
    expect(estado.suscripciones).toEqual([]);
  });

  it("el aviso de prueba va solo a la persona con sesión", async () => {
    expect(await probarAvisos()).toBe(1);
    expect(notificar).toHaveBeenCalledWith("ana", expect.objectContaining({ url: "/mas" }));
    estado.userId = null;
    expect(await probarAvisos()).toBe(0);
  });
});

describe("ajustes de avisos", () => {
  it("guarda los interruptores y la hora", async () => {
    await guardarAjustesAvisos(formulario({ pausa: "on", resumen: "on", hora: "18" }));
    expect(estado.usuarios[0]).toMatchObject({ pushPaused: true, remind3Days: false, weeklySummary: true, reminderHour: 18 });
    expect(estado.auditoria).toMatchObject([{ action: "cambiar_ajustes_avisos" }]);
  });

  it("rechaza horas fuera de rango o sin sesión", async () => {
    for (const hora of ["24", "-1", "9.5", "abc", ""]) {
      await guardarAjustesAvisos(formulario({ hora }));
    }
    estado.userId = null;
    await guardarAjustesAvisos(formulario({ hora: "10" }));
    expect(estado.usuarios[0]).toMatchObject({ reminderHour: 9, remind3Days: true });
    expect(estado.auditoria).toEqual([]);
  });
});
