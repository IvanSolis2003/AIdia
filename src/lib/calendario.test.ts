import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { reintentarPendientes, sincronizarItem } from "@/lib/calendario";
import { descifrar } from "@/lib/cifrado";
import { conectarGoogle, desconectarGoogle, tokenDeAcceso } from "@/lib/google";
import { resolverItem } from "@/lib/pendientes";

type Fila = Record<string, unknown>;

const estado = vi.hoisted(() => ({
  tablas: { item: [], googleConnection: [], auditLog: [] } as Record<string, Record<string, unknown>[]>,
}));

const google = vi.hoisted(() => ({
  eventos: new Map<string, Record<string, unknown>>(),
  llamadas: [] as string[],
  validos: new Set<string>(),
  fallos: 0,
  revocado: false,
  renovaciones: 0,
  calendarios: 0,
  scope: "",
}));

vi.mock("@/lib/db", () => {
  const cumple = (valor: unknown, filtro: unknown): boolean => {
    if (!filtro || typeof filtro !== "object") return valor === filtro;
    return Object.entries(filtro).every(([operador, esperado]) => {
      if (operador === "in") return (esperado as unknown[]).includes(valor);
      if (operador === "notIn") return !(esperado as unknown[]).includes(valor);
      if (operador === "not") return valor !== esperado;
      if (operador === "gte") return (valor as Date) >= (esperado as Date);
      return false;
    });
  };
  const coincide = (fila: Fila, donde: Fila): boolean =>
    Object.entries(donde).every(([campo, filtro]) =>
      campo === "OR" ? (filtro as Fila[]).some((opcion) => coincide(fila, opcion)) : cumple(fila[campo], filtro),
    );
  const tabla = (nombre: string) => {
    const filas = () => estado.tablas[nombre];
    const buscar = async ({ where }: { where: Fila }) => {
      const fila = filas().find((candidata) => coincide(candidata, where));
      return fila ? { ...fila } : null;
    };
    return {
      findFirst: buscar,
      findUnique: buscar,
      findMany: async ({ where, take }: { where: Fila; take?: number }) =>
        filas()
          .filter((fila) => coincide(fila, where))
          .slice(0, take)
          .map((fila) => ({ ...fila })),
      create: async ({ data }: { data: Fila }) => {
        filas().push({ id: `${nombre}_${filas().length + 1}`, ...data });
      },
      updateMany: async ({ where, data }: { where: Fila; data: Fila }) => {
        const afectadas = filas().filter((fila) => coincide(fila, where));
        afectadas.forEach((fila) => Object.assign(fila, data));
        return { count: afectadas.length };
      },
      upsert: async ({ where, create, update }: { where: Fila; create: Fila; update: Fila }) => {
        const fila = filas().find((candidata) => coincide(candidata, where));
        if (fila) Object.assign(fila, update);
        else filas().push({ id: `${nombre}_${filas().length + 1}`, ...create });
      },
    };
  };
  return {
    prisma: () => ({
      item: tabla("item"),
      googleConnection: tabla("googleConnection"),
      auditLog: tabla("auditLog"),
    }),
  };
});

function simularGoogle() {
  vi.stubGlobal("fetch", async (entrada: string | URL, opciones: RequestInit = {}) => {
    const url = new URL(String(entrada));
    const metodo = opciones.method ?? "GET";
    google.llamadas.push(`${metodo} ${url.host}${url.pathname}`);
    const responder = (codigo: number, cuerpo?: unknown) =>
      new Response(cuerpo === undefined ? null : JSON.stringify(cuerpo), { status: codigo });

    if (url.host === "oauth2.googleapis.com") {
      if (url.pathname === "/revoke") return responder(200);
      const datos = new URLSearchParams(String(opciones.body));
      if (datos.get("grant_type") === "authorization_code") {
        if (datos.get("code") !== "codigo-bueno") return responder(400, { error: "invalid_grant" });
        google.validos.add("acceso-0");
        return responder(200, { access_token: "acceso-0", refresh_token: "refresco-0", expires_in: 3600, scope: google.scope });
      }
      if (google.revocado) return responder(400, { error: "invalid_grant" });
      const token = `acceso-${++google.renovaciones}`;
      google.validos.add(token);
      return responder(200, { access_token: token, expires_in: 3600, scope: google.scope });
    }

    const cabeceras = opciones.headers as Record<string, string>;
    if (!google.validos.has(cabeceras.Authorization.replace("Bearer ", ""))) return responder(401);
    if (google.fallos > 0) {
      google.fallos--;
      return responder(500);
    }

    const partes = url.pathname.split("/");
    if (partes.length === 4) {
      google.calendarios++;
      return responder(200, { id: "cal_aldia" });
    }
    const llave = `${partes[4]}/${partes[6]}`;
    const existente = google.eventos.get(llave);
    const cuerpo = opciones.body ? JSON.parse(String(opciones.body)) : {};
    if (metodo === "POST") {
      const nueva = `${partes[4]}/${cuerpo.id}`;
      if (google.eventos.has(nueva)) return responder(409);
      google.eventos.set(nueva, { ...cuerpo, status: "confirmed" });
      return responder(200, cuerpo);
    }
    if (!existente) return responder(404);
    if (metodo === "GET") return responder(200, existente);
    if (metodo === "PATCH") {
      if (existente.status === "cancelled") return responder(404);
      google.eventos.set(llave, { ...existente, ...cuerpo });
      return responder(200, cuerpo);
    }
    if (existente.status === "cancelled") return responder(410);
    google.eventos.set(llave, { ...existente, status: "cancelled" });
    return responder(204);
  });
}

const vivos = () => [...google.eventos.values()].filter((evento) => evento.status !== "cancelled");
const item = () => estado.tablas.item[0];
const conexion = () => estado.tablas.googleConnection[0];
const llamadasACalendario = () => google.llamadas.filter((llamada) => llamada.includes("www.googleapis.com"));

async function conectar(calendario: "principal" | "aldia" = "principal", userId = "ana") {
  google.scope =
    calendario === "principal"
      ? "https://www.googleapis.com/auth/calendar.events"
      : "https://www.googleapis.com/auth/calendar.app.created";
  expect(await conectarGoogle(userId, "codigo-bueno", calendario)).toBe("conectado");
}

function crearItem(cambio: Fila = {}) {
  estado.tablas.item.push({
    id: "item_1",
    userId: "ana",
    title: "Cuenta de luz",
    dueDate: new Date("2027-01-09T00:00:00Z"),
    amountClp: 34780,
    category: "Hogar",
    status: "confirmado",
    origin: "manual",
    syncState: "sin_calendario",
    calendarEventId: null,
    ...cambio,
  });
}

beforeEach(() => {
  vi.stubEnv("GOOGLE_TOKEN_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("AUTH_GOOGLE_ID", "cliente");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "secreto");
  vi.stubEnv("APP_URL", "https://aldia.example");
  Object.values(estado.tablas).forEach((filas) => filas.splice(0));
  google.eventos.clear();
  google.llamadas.length = 0;
  google.validos.clear();
  Object.assign(google, { fallos: 0, revocado: false, renovaciones: 0, calendarios: 0 });
  simularGoogle();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("crear el evento", () => {
  it("crea un evento de día completo con el monto y el enlace a la app", async () => {
    await conectar();
    crearItem();
    await sincronizarItem("ana", "item_1");

    expect(vivos()).toMatchObject([{ summary: "Cuenta de luz", start: { date: "2027-01-09" }, end: { date: "2027-01-10" } }]);
    expect(vivos()[0].description).toContain("34.780");
    expect(vivos()[0].description).toContain("https://aldia.example");
    expect(item()).toMatchObject({ syncState: "sincronizado" });
    expect(typeof item().calendarEventId).toBe("string");
    expect(estado.tablas.auditLog).toMatchObject([{ action: "conectar_google" }, { action: "crear_evento" }]);
  });

  it("no duplica si se confirma dos veces a la vez ni si la base perdió el identificador", async () => {
    await conectar();
    crearItem();
    await Promise.all([sincronizarItem("ana", "item_1"), sincronizarItem("ana", "item_1")]);
    expect(vivos()).toHaveLength(1);

    item().calendarEventId = null;
    await sincronizarItem("ana", "item_1");
    expect(vivos()).toHaveLength(1);
    expect(item().syncState).toBe("sincronizado");
  });

  it("no hace nada con un ítem propuesto ni sin conexión", async () => {
    crearItem({ status: "propuesto" });
    await sincronizarItem("ana", "item_1");
    item().status = "confirmado";
    await sincronizarItem("ana", "item_1");
    expect(google.llamadas).toEqual([]);
    expect(item()).toMatchObject({ syncState: "sin_calendario", calendarEventId: null });
  });

  it("no toca ítems de otro usuario", async () => {
    await conectar("principal", "beto");
    crearItem();
    await sincronizarItem("beto", "item_1");
    expect(llamadasACalendario()).toEqual([]);
    expect(item().syncState).toBe("sin_calendario");
  });
});

describe("mover, marcar hecho y descartar", () => {
  beforeEach(async () => {
    await conectar();
    crearItem();
    await sincronizarItem("ana", "item_1");
  });

  it("mover cambia el mismo evento", async () => {
    const id = item().calendarEventId;
    expect(await resolverItem("ana", "item_1", "mover")).toBe(true);
    await sincronizarItem("ana", "item_1");
    expect(vivos()).toMatchObject([{ start: { date: "2027-01-10" }, end: { date: "2027-01-11" } }]);
    expect(item().calendarEventId).toBe(id);
  });

  it("marcar hecho actualiza el mismo evento", async () => {
    const id = item().calendarEventId;
    expect(await resolverItem("ana", "item_1", "hecho")).toBe(true);
    await sincronizarItem("ana", "item_1");
    expect(vivos()).toMatchObject([{ summary: "✓ Cuenta de luz" }]);
    expect(item()).toMatchObject({ calendarEventId: id, syncState: "sincronizado" });
  });

  it("descartar borra el evento y deshacer un agendado automático también", async () => {
    expect(await resolverItem("ana", "item_1", "descartar")).toBe(true);
    await sincronizarItem("ana", "item_1");
    expect(vivos()).toEqual([]);
    expect(item()).toMatchObject({ status: "descartado", syncState: "sin_calendario", calendarEventId: null });

    crearItem({ id: "item_2", origin: "auto" });
    await sincronizarItem("ana", "item_2");
    expect(vivos()).toHaveLength(1);
    expect(await resolverItem("ana", "item_2", "deshacer")).toBe(true);
    await sincronizarItem("ana", "item_2");
    expect(vivos()).toEqual([]);
  });

  it("si borraron el evento a mano, crea uno nuevo y no deja dos", async () => {
    const [llave, evento] = [...google.eventos.entries()][0];
    google.eventos.set(llave, { ...evento, status: "cancelled" });
    const anterior = item().calendarEventId;

    await resolverItem("ana", "item_1", "mover");
    await sincronizarItem("ana", "item_1");

    expect(vivos()).toHaveLength(1);
    expect(item().calendarEventId).not.toBe(anterior);
    expect(item().syncState).toBe("sincronizado");
  });

  it("si el evento ya no existe al descartar, termina sin error", async () => {
    google.eventos.clear();
    await resolverItem("ana", "item_1", "descartar");
    await sincronizarItem("ana", "item_1");
    expect(item()).toMatchObject({ syncState: "sin_calendario", calendarEventId: null });
  });
});

describe("cuando Google falla", () => {
  it("deja el ítem pendiente y lo reintenta sin duplicar", async () => {
    await conectar();
    crearItem();
    google.fallos = 1;
    await sincronizarItem("ana", "item_1");
    expect(item()).toMatchObject({ status: "confirmado", syncState: "pendiente" });
    expect(vivos()).toEqual([]);

    await reintentarPendientes("ana");
    expect(item().syncState).toBe("sincronizado");
    expect(vivos()).toHaveLength(1);
  });

  it("al conectar por primera vez agenda lo que ya estaba confirmado", async () => {
    crearItem();
    crearItem({ id: "item_2", dueDate: new Date("2020-01-01T00:00:00Z") });
    await conectar();
    await reintentarPendientes("ana");
    expect(vivos()).toHaveLength(1);
    expect(estado.tablas.item[1].syncState).toBe("sin_calendario");
  });
});

describe("token de acceso", () => {
  it("renueva el token vencido sin pedir permiso otra vez", async () => {
    await conectar();
    crearItem();
    conexion().expiresAt = new Date(Date.now() - 1000);
    await sincronizarItem("ana", "item_1");
    expect(google.llamadas).toContain("POST oauth2.googleapis.com/token");
    expect(vivos()).toHaveLength(1);
    expect(descifrar(String(conexion().accessTokenEncrypted), "ana")).toBe("acceso-1");
  });

  it("si Google revoca el acceso, marca expirado, conserva los ítems y se recupera al reconectar", async () => {
    await conectar();
    crearItem();
    conexion().expiresAt = new Date(Date.now() - 1000);
    google.revocado = true;

    await sincronizarItem("ana", "item_1");
    expect(conexion().status).toBe("expirado");
    expect(item()).toMatchObject({ status: "confirmado", syncState: "pendiente" });

    const antes = google.llamadas.length;
    expect((await tokenDeAcceso("ana")).estado).toBe("expirado");
    expect(google.llamadas).toHaveLength(antes);

    google.revocado = false;
    await conectar();
    await reintentarPendientes("ana");
    expect(conexion().status).toBe("conectado");
    expect(item().syncState).toBe("sincronizado");
    expect(vivos()).toHaveLength(1);
  });
});

describe("conexión", () => {
  it("guarda los tokens cifrados y atados al usuario", async () => {
    await conectar();
    const { accessTokenEncrypted, refreshTokenEncrypted } = conexion();
    expect(JSON.stringify(conexion())).not.toMatch(/acceso-0|refresco-0/);
    expect(descifrar(String(accessTokenEncrypted), "ana")).toBe("acceso-0");
    expect(descifrar(String(refreshTokenEncrypted), "ana")).toBe("refresco-0");
    expect(() => descifrar(String(refreshTokenEncrypted), "beto")).toThrow();
    expect(conexion()).toMatchObject({ calendarId: "primary", status: "conectado" });
  });

  it("rechaza la conexión si falta el permiso del calendario", async () => {
    google.scope = "openid email";
    expect(await conectarGoogle("ana", "codigo-bueno", "principal")).toBe("sin_permiso");
    expect(await conectarGoogle("ana", "codigo-malo", "principal")).toBe("error");
    expect(estado.tablas.googleConnection).toEqual([]);
  });

  it("crea el calendario propio una sola vez y agenda ahí", async () => {
    await conectar("aldia");
    await conectar("aldia");
    expect(google.calendarios).toBe(1);
    expect(conexion().calendarId).toBe("cal_aldia");

    crearItem();
    await sincronizarItem("ana", "item_1");
    expect([...google.eventos.keys()][0]).toMatch(/^cal_aldia\//);
  });

  it("desconectar borra los tokens, revoca el acceso y deja los ítems solo en AlDía", async () => {
    await conectar();
    crearItem();
    await sincronizarItem("ana", "item_1");

    await desconectarGoogle("ana");
    expect(conexion()).toMatchObject({ status: "desconectado", accessTokenEncrypted: null, refreshTokenEncrypted: null });
    expect(google.llamadas).toContain("POST oauth2.googleapis.com/revoke");
    expect(item()).toMatchObject({ status: "confirmado", syncState: "sin_calendario", calendarEventId: null });

    const antes = google.llamadas.length;
    await sincronizarItem("ana", "item_1");
    expect(google.llamadas).toHaveLength(antes);
  });
});
