import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/n8n/correo/route";
import { MAX_ADJUNTO_BYTES, MAX_CORREOS, agregarCorreo, esquemaCorreo, quitarCorreo, recibirCorreo } from "@/lib/correos";
import { firmar, marcaActual } from "@/lib/firma";
import { enviarCaptura } from "@/lib/n8n";

type Fuente = { id: string; userId: string; address: string; active: boolean };
type Captura = { id: string; userId: string; hash: string; origin: string; fileUrl?: string; text?: string };

const estado = vi.hoisted(() => ({
  fuentes: [] as { id: string; userId: string; address: string; active: boolean }[],
  capturas: [] as { id: string; userId: string; hash: string; origin: string; fileUrl?: string; text?: string }[],
  auditoria: [] as { userId: string; action: string; detail?: unknown }[],
  archivos: new Map<string, string>(),
}));

vi.mock("next/server", () => ({ after: (tarea: () => unknown) => tarea() }));
vi.mock("@/lib/n8n", () => ({ enviarCaptura: vi.fn(async () => undefined) }));

vi.mock("@/lib/almacen", () => ({
  guardarArchivo: async (ruta: string, contenido: Buffer) => {
    const pathname = `${ruta}-${estado.archivos.size + 1}`;
    estado.archivos.set(pathname, contenido.toString("latin1"));
    return { pathname, url: pathname };
  },
  leerArchivo: async (ubicacion: string) => {
    const contenido = estado.archivos.get(ubicacion);
    if (contenido === undefined) return null;
    return { url: ubicacion, tipo: "application/pdf", contenido: new Response(Buffer.from(contenido, "latin1")).body };
  },
  borrarArchivo: async (ubicacion: string) => {
    estado.archivos.delete(ubicacion);
  },
}));

vi.mock("@/lib/db", () => {
  const coincide = (fila: object, filtro: object) =>
    Object.entries(filtro).every(([campo, valor]) => (fila as Record<string, unknown>)[campo] === valor);
  return {
    prisma: () => ({
      inboxSource: {
        count: async ({ where }: { where: object }) => estado.fuentes.filter((fila) => coincide(fila, where)).length,
        findMany: async ({ where }: { where: object }) => estado.fuentes.filter((fila) => coincide(fila, where)),
        create: async ({ data }: { data: Omit<Fuente, "id" | "active"> }) => {
          if (estado.fuentes.some((fila) => fila.userId === data.userId && fila.address === data.address)) {
            throw Object.assign(new Error("Unique"), { code: "P2002" });
          }
          const fuente = { id: `fuente_${estado.fuentes.length + 1}`, active: true, ...data };
          estado.fuentes.push(fuente);
          return fuente;
        },
        deleteMany: async ({ where }: { where: object }) => {
          const antes = estado.fuentes.length;
          estado.fuentes.splice(0, antes, ...estado.fuentes.filter((fila) => !coincide(fila, where)));
          return { count: antes - estado.fuentes.length };
        },
      },
      capture: {
        findUnique: async ({ where }: { where: { userId_hash: object } }) =>
          estado.capturas.find((fila) => coincide(fila, where.userId_hash)) ?? null,
        create: async ({ data }: { data: Omit<Captura, "id"> }) => {
          const fila = { id: `cap_${estado.capturas.length + 1}`, ...data };
          estado.capturas.push(fila);
          return fila;
        },
      },
      auditLog: {
        create: async ({ data }: { data: { userId: string; action: string; detail?: unknown } }) => {
          estado.auditoria.push(data);
        },
      },
    }),
  };
});

const PDF = "%PDF-1.4 cuenta de luz";
const adjunto = (contenido: string, tipo = "application/pdf", nombre = "cuenta.pdf") => ({
  nombre,
  tipo,
  contenido: Buffer.from(contenido, "latin1").toString("base64"),
});
const correo = (cambio: object = {}) => ({
  remitente: "ana@gmail.com",
  asunto: "Cuenta de luz",
  texto: "Vence el 09/01/2027 y el total es $34.780",
  autenticado: true,
  ...cambio,
});
const esquema = (datos: object) => esquemaCorreo.parse(datos);
const inscribir = (userId: string, address: string, active = true) =>
  estado.fuentes.push({ id: `f_${estado.fuentes.length + 1}`, userId, address, active });

beforeEach(() => {
  estado.fuentes.length = 0;
  estado.capturas.length = 0;
  estado.auditoria.length = 0;
  estado.archivos.clear();
  vi.stubEnv("N8N_SIGNING_SECRET", "secreto-de-prueba");
  vi.mocked(enviarCaptura).mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("correos inscritos", () => {
  it("normaliza la dirección, rechaza lo inválido y los repetidos, y deja registro", async () => {
    expect(await agregarCorreo("u1", "  Ana@Gmail.COM ")).toEqual({ ok: true, mensaje: "" });
    expect(estado.fuentes).toMatchObject([{ userId: "u1", address: "ana@gmail.com" }]);
    expect(estado.auditoria).toMatchObject([{ userId: "u1", action: "inscribir_correo" }]);
    expect((await agregarCorreo("u1", "ana@gmail.com")).mensaje).toBe("Ese correo ya está inscrito.");
    for (const malo of ["", "sin-arroba", "a@b", "x".repeat(250) + "@gmail.com"]) {
      expect((await agregarCorreo("u1", malo)).ok).toBe(false);
    }
    expect(estado.fuentes).toHaveLength(1);
  });

  it("limita la cantidad por persona y no mezcla personas", async () => {
    for (let i = 0; i < MAX_CORREOS; i++) await agregarCorreo("u1", `c${i}@gmail.com`);
    expect((await agregarCorreo("u1", "otro@gmail.com")).ok).toBe(false);
    expect((await agregarCorreo("u2", "otro@gmail.com")).ok).toBe(true);
  });

  it("solo quita los correos propios", async () => {
    inscribir("u1", "ana@gmail.com");
    expect(await quitarCorreo("u2", "f_1")).toBe(false);
    expect(estado.fuentes).toHaveLength(1);
    expect(await quitarCorreo("u1", "f_1")).toBe(true);
    expect(estado.fuentes).toHaveLength(0);
    expect(estado.auditoria).toMatchObject([{ userId: "u1", action: "quitar_correo" }]);
  });
});

describe("recibir un correo", () => {
  it("descarta al remitente que nadie inscribió, sin crear nada", async () => {
    inscribir("u1", "otra@gmail.com");
    const resultado = await recibirCorreo(esquema(correo()));
    expect(resultado).toEqual({ estado: "descartado", creadas: [] });
    expect(estado.capturas).toEqual([]);
    expect(estado.auditoria).toEqual([]);
  });

  it("ignora las inscripciones desactivadas", async () => {
    inscribir("u1", "ana@gmail.com", false);
    expect((await recibirCorreo(esquema(correo()))).creadas).toEqual([]);
  });

  it("si no es auténtico lo descarta y lo deja en el registro de quien lo inscribió", async () => {
    inscribir("u1", "ana@gmail.com");
    const resultado = await recibirCorreo(esquema(correo({ autenticado: false })));
    expect(resultado).toEqual({ estado: "descartado", creadas: [] });
    expect(estado.capturas).toEqual([]);
    expect(estado.auditoria).toMatchObject([{ userId: "u1", action: "correo_descartado", detail: { motivo: "sin_autenticar" } }]);
  });

  it("el asunto y el cuerpo quedan como una captura de origen correo, y el mismo correo no se repite", async () => {
    inscribir("u1", "ana@gmail.com");
    const primero = await recibirCorreo(esquema(correo()));
    expect(primero).toEqual({ estado: "recibido", creadas: [{ userId: "u1", id: "cap_1" }] });
    expect(estado.capturas).toMatchObject([
      { userId: "u1", origin: "correo", text: "Cuenta de luz\n\nVence el 09/01/2027 y el total es $34.780" },
    ]);
    expect((await recibirCorreo(esquema(correo()))).creadas).toEqual([]);
    expect(estado.capturas).toHaveLength(1);
    expect(estado.auditoria.map((fila) => fila.action)).toEqual(["correo_recibido", "correo_recibido"]);
  });

  it("guarda el adjunto como captura propia y no guarda un cuerpo corto", async () => {
    inscribir("u1", "ana@gmail.com");
    const resultado = await recibirCorreo(esquema(correo({ texto: "Te la reenvío", adjunto: adjunto(PDF) })));
    expect(resultado.creadas).toHaveLength(1);
    expect(estado.capturas).toMatchObject([{ userId: "u1", origin: "correo" }]);
    expect(estado.capturas[0].fileUrl).toMatch(/^capturas\/u1\/cuenta\.pdf-/);
    expect(estado.capturas[0].text).toBeUndefined();
  });

  it("con adjunto y un cuerpo con contenido guarda las dos cosas", async () => {
    inscribir("u1", "ana@gmail.com");
    const resultado = await recibirCorreo(esquema(correo({ adjunto: adjunto(PDF) })));
    expect(resultado.creadas).toHaveLength(2);
  });

  it("no acepta adjuntos de otro tipo ni que no sean lo que dicen, y sigue con el texto", async () => {
    inscribir("u1", "ana@gmail.com");
    for (const malo of [adjunto(PDF, "application/zip", "a.zip"), adjunto("MZ ejecutable", "application/pdf"), adjunto("")]) {
      estado.capturas.length = 0;
      const resultado = await recibirCorreo(esquema(correo({ texto: "Vence el 09/01/2027", adjunto: malo })));
      expect(estado.capturas.map((fila) => fila.fileUrl)).toEqual([undefined]);
      expect(resultado.creadas).toHaveLength(1);
    }
    expect(estado.archivos.size).toBe(0);
  });

  it("cada persona que inscribió la dirección recibe lo suyo, con su propio userId", async () => {
    inscribir("u1", "ana@gmail.com");
    inscribir("u2", "ana@gmail.com");
    const resultado = await recibirCorreo(esquema(correo()));
    expect(resultado.creadas.map((fila) => fila.userId)).toEqual(["u1", "u2"]);
    expect(estado.capturas.map((fila) => fila.userId)).toEqual(["u1", "u2"]);
  });
});

function llamar(cuerpo: object | string, firmada = true) {
  const texto = typeof cuerpo === "string" ? cuerpo : JSON.stringify(cuerpo);
  const marca = marcaActual();
  const cabeceras: Record<string, string> = firmada ? { "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, texto) } : {};
  return POST(new Request("http://localhost/api/n8n/correo", { method: "POST", headers: cabeceras, body: texto }));
}

describe("endpoint del correo", () => {
  it("rechaza lo que no viene firmado por n8n y no crea nada", async () => {
    inscribir("u1", "ana@gmail.com");
    expect((await llamar(correo(), false)).status).toBe(401);
    expect(estado.capturas).toEqual([]);
  });

  it("rechaza lo que no cumple el contrato, incluido un userId que mande el cliente", async () => {
    inscribir("u1", "ana@gmail.com");
    const exceso = { contenido: "A".repeat(Math.ceil((MAX_ADJUNTO_BYTES * 4) / 3) + 100), nombre: "a.pdf", tipo: "application/pdf" };
    for (const malo of [
      "no es json",
      correo({ userId: "u2" }),
      correo({ remitente: "no-es-correo" }),
      correo({ autenticado: "si" }),
      correo({ adjunto: exceso }),
      { asunto: "sin remitente" },
    ]) {
      expect((await llamar(malo)).status).toBe(400);
    }
    expect(estado.capturas).toEqual([]);
  });

  it("con la firma correcta crea la captura y la manda a procesar con el userId de la inscripción", async () => {
    inscribir("u1", "ana@gmail.com");
    const respuesta = await llamar(correo());
    expect(respuesta.status).toBe(200);
    expect(await respuesta.json()).toEqual({ estado: "recibido", capturas: 1 });
    expect(enviarCaptura).toHaveBeenCalledExactlyOnceWith("u1", "cap_1");
  });

  it("un remitente sin inscribir recibe la misma respuesta de éxito y no procesa nada", async () => {
    const respuesta = await llamar(correo());
    expect(respuesta.status).toBe(200);
    expect(await respuesta.json()).toEqual({ estado: "descartado", capturas: 0 });
    expect(enviarCaptura).not.toHaveBeenCalled();
  });
});
