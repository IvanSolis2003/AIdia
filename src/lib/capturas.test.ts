import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/capturas/[id]/archivo/route";
import { POST } from "@/app/api/capturas/subida/route";
import { LIMITE_BYTES, esRutaPropia, problemaDeArchivo, rutaDeArchivo } from "@/lib/archivos";
import { borrarCaptura, listarCapturas, motivoSinAgenda, registrarArchivo, registrarTexto } from "@/lib/capturas";

type Fila = { id: string; userId: string; hash: string; fileUrl?: string; origin: string; status: string };

const estado = vi.hoisted(() => ({
  filas: [] as Fila[],
  archivos: new Map<string, string>(),
  usuario: null as string | null,
  itemsBorrados: [] as unknown[],
}));

vi.mock("@/lib/sesion", () => ({ usuarioActual: async () => estado.usuario }));

vi.mock("@/lib/almacen", () => ({
  leerArchivo: async (ubicacion: string) => {
    const contenido = estado.archivos.get(ubicacion);
    if (contenido === undefined) return null;
    return { url: ubicacion, tipo: "application/pdf", contenido: new Response(contenido).body };
  },
  borrarArchivo: async (ubicacion: string) => {
    estado.archivos.delete(ubicacion);
  },
}));

vi.mock("@/lib/db", () => {
  const coincide = (fila: Fila, filtro: Partial<Fila>) =>
    Object.entries(filtro).every(([campo, valor]) => fila[campo as keyof Fila] === valor);
  return {
    prisma: () => ({
      $transaction: async (operaciones: Promise<unknown>[]) => Promise.all(operaciones),
      item: {
        deleteMany: async ({ where }: { where: unknown }) => {
          estado.itemsBorrados.push(where);
        },
      },
      capture: {
        deleteMany: async ({ where }: { where: Partial<Fila> }) => {
          estado.filas.splice(0, estado.filas.length, ...estado.filas.filter((fila) => !coincide(fila, where)));
        },
        findUnique: async ({ where }: { where: { userId_hash: Partial<Fila> } }) =>
          estado.filas.find((fila) => coincide(fila, where.userId_hash)) ?? null,
        findFirst: async ({ where }: { where: Partial<Fila> }) =>
          estado.filas.find((fila) => coincide(fila, where)) ?? null,
        findMany: async ({ where }: { where: Partial<Fila> }) => estado.filas.filter((fila) => coincide(fila, where)),
        create: async ({ data }: { data: Omit<Fila, "id"> }) => {
          const fila = { id: `cap_${estado.filas.length + 1}`, ...data };
          estado.filas.push(fila);
          return fila;
        },
      },
    }),
  };
});

function subir(userId: string, nombre: string, contenido: string) {
  const ruta = rutaDeArchivo(userId, nombre);
  estado.archivos.set(ruta, contenido);
  return ruta;
}

function verArchivo(id: string) {
  return GET(new Request("http://localhost"), { params: Promise.resolve({ id }) });
}

function pedirSubida(ruta: string) {
  return POST(
    new Request("http://localhost/api/capturas/subida", {
      method: "POST",
      body: JSON.stringify({
        type: "blob.generate-client-token",
        payload: { pathname: ruta, clientPayload: null, multipart: false },
      }),
    }),
  );
}

beforeEach(() => {
  estado.filas.length = 0;
  estado.archivos.clear();
  estado.usuario = null;
  estado.itemsBorrados.length = 0;
  vi.stubEnv("BLOB_READ_WRITE_TOKEN", "vercel_blob_rw_tiendaprueba_secretoprueba");
});

describe("subida válida", () => {
  it("crea la captura como recibida", async () => {
    const ruta = subir("ana", "cuenta de luz.pdf", "%PDF-1.7 cuenta");
    expect(await registrarArchivo("ana", ruta)).toMatchObject({ estado: "creada" });
    expect(estado.filas).toMatchObject([{ userId: "ana", origin: "pdf", status: "recibida", fileUrl: ruta }]);
  });

  it("guarda un texto pegado", async () => {
    expect(await registrarTexto("ana", "  Vence el 09/12  ")).toMatchObject({ estado: "creada" });
    expect(estado.filas).toMatchObject([{ origin: "texto", status: "recibida" }]);
  });

  it("entrega permiso de subida solo para la carpeta propia", async () => {
    estado.usuario = "ana";
    expect((await pedirSubida(rutaDeArchivo("ana", "a.pdf"))).status).toBe(200);
    expect((await pedirSubida(rutaDeArchivo("beto", "a.pdf"))).status).toBe(400);
  });
});

describe("tipo no permitido", () => {
  it("rechaza por tipo declarado y por tamaño", () => {
    expect(problemaDeArchivo("image/gif", 10)).toBe("Solo se aceptan imágenes o PDF.");
    expect(problemaDeArchivo("application/pdf", LIMITE_BYTES + 1)).toBe("El archivo supera los 10 MB.");
    expect(problemaDeArchivo("application/pdf", LIMITE_BYTES)).toBeNull();
  });

  it("borra un archivo que no es imagen ni PDF aunque diga serlo", async () => {
    const ruta = subir("ana", "falso.pdf", "<html></html>");
    expect(await registrarArchivo("ana", ruta)).toMatchObject({ estado: "error" });
    expect(estado.filas).toEqual([]);
    expect(estado.archivos.has(ruta)).toBe(false);
  });
});

describe("archivo repetido", () => {
  it("avisa, no duplica y borra la copia nueva", async () => {
    const primera = subir("ana", "cuenta-1.pdf", "%PDF-1.7 igual");
    const segunda = subir("ana", "cuenta-2.pdf", "%PDF-1.7 igual");
    await registrarArchivo("ana", primera);
    expect(await registrarArchivo("ana", segunda)).toEqual({ estado: "repetida" });
    expect(estado.filas).toHaveLength(1);
    expect([...estado.archivos.keys()]).toEqual([primera]);
  });

  it("no borra el archivo si se registra dos veces la misma subida", async () => {
    const ruta = subir("ana", "cuenta.pdf", "%PDF-1.7 una");
    await registrarArchivo("ana", ruta);
    expect(await registrarArchivo("ana", ruta)).toEqual({ estado: "repetida" });
    expect(estado.archivos.has(ruta)).toBe(true);
  });

  it("cuenta los repetidos por usuario", async () => {
    await registrarArchivo("ana", subir("ana", "a.pdf", "%PDF-1.7 igual"));
    expect(await registrarArchivo("beto", subir("beto", "a.pdf", "%PDF-1.7 igual"))).toMatchObject({ estado: "creada" });
  });
});

describe("capturas de otro usuario", () => {
  it("no deja registrar un archivo ajeno", async () => {
    const ajena = subir("ana", "cuenta.pdf", "%PDF-1.7 de ana");
    expect(await registrarArchivo("beto", ajena)).toMatchObject({ estado: "error" });
    expect(estado.filas).toEqual([]);
    expect(estado.archivos.has(ajena)).toBe(true);
  });

  it("rechaza rutas que intentan salir de la carpeta propia", () => {
    for (const ruta of ["capturas/beto/../ana/a.pdf", "capturas/beto/..", "capturas/beto/%2e%2e/a", "capturas/beto/a/b"]) {
      expect(esRutaPropia("beto", ruta)).toBe(false);
    }
  });

  it("no las lista ni entrega su archivo", async () => {
    await registrarArchivo("ana", subir("ana", "cuenta.pdf", "%PDF-1.7 de ana"));
    expect(await listarCapturas("beto")).toEqual([]);

    expect((await verArchivo("cap_1")).status).toBe(401);
    estado.usuario = "beto";
    expect((await verArchivo("cap_1")).status).toBe(404);
    estado.usuario = "ana";
    expect((await verArchivo("cap_1")).status).toBe(200);
  });
});

describe("borrar una captura", () => {
  it("elimina el archivo, la captura y solo los ítems sin confirmar", async () => {
    await registrarArchivo("ana", subir("ana", "cuenta.pdf", "%PDF-1.7 de ana"));
    expect(await borrarCaptura("ana", "cap_1")).toBe(true);
    expect(estado.filas).toEqual([]);
    expect(estado.archivos.size).toBe(0);
    expect(estado.itemsBorrados).toEqual([
      { userId: "ana", status: { in: ["propuesto", "descartado"] }, extraction: { captureId: "cap_1" } },
    ]);
  });

  it("permite volver a subir lo borrado", async () => {
    await registrarTexto("ana", "Vence el 09/12");
    await borrarCaptura("ana", "cap_1");
    expect(await registrarTexto("ana", "Vence el 09/12")).toMatchObject({ estado: "creada" });
  });

  it("no borra la captura de otro usuario", async () => {
    await registrarArchivo("ana", subir("ana", "cuenta.pdf", "%PDF-1.7 de ana"));
    expect(await borrarCaptura("beto", "cap_1")).toBe(false);
    expect(estado.filas).toHaveLength(1);
    expect(estado.archivos.size).toBe(1);
    expect(estado.itemsBorrados).toEqual([]);
  });
});

describe("motivo de una captura sin agenda", () => {
  const lectura = { kind: "cuenta", dueDate: new Date("2027-01-09"), _count: { items: 0 } };

  it("explica por qué no se creó nada", () => {
    expect(motivoSinAgenda({ ...lectura, kind: "otro", dueDate: null })).toBe("No encontramos nada que agendar.");
    expect(motivoSinAgenda({ ...lectura, dueDate: null })).toBe("No encontramos una fecha.");
    expect(motivoSinAgenda(lectura)).toBe("Ya tenías este vencimiento, así que no lo repetimos.");
  });

  it("no dice nada si hay un ítem o todavía no se lee", () => {
    expect(motivoSinAgenda({ ...lectura, _count: { items: 1 } })).toBeNull();
    expect(motivoSinAgenda(undefined)).toBeNull();
  });
});
