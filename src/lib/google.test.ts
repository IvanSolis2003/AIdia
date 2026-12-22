import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET as callback } from "@/app/api/google/callback/route";
import { GET as conectar } from "@/app/api/google/conectar/route";
import { COOKIE_GOOGLE, conectarGoogle } from "@/lib/google";

const sesion = vi.hoisted(() => ({ userId: "ana" as string | null, cookies: new Map<string, string>() }));

vi.mock("@/lib/sesion", () => ({ usuarioActual: async () => sesion.userId }));
vi.mock("@/lib/calendario", () => ({ reintentarPendientes: vi.fn() }));
vi.mock("@/lib/google", async (original) => ({ ...(await original<object>()), conectarGoogle: vi.fn(async () => "conectado") }));
vi.mock("next/server", () => ({ after: (tarea: () => unknown) => tarea() }));
vi.mock("next/navigation", () => ({
  redirect: (destino: string) => {
    throw new Error(`REDIRECT ${destino}`);
  },
}));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (nombre: string) => (sesion.cookies.has(nombre) ? { value: sesion.cookies.get(nombre) } : undefined),
    set: (nombre: string, valor: string) => sesion.cookies.set(nombre, valor),
  }),
}));

const ir = (ruta: string, ...parametros: [typeof conectar | typeof callback]) =>
  parametros[0](new Request(`https://aldia.example${ruta}`)).catch((fallo: Error) => fallo.message);

beforeEach(() => {
  sesion.userId = "ana";
  sesion.cookies.clear();
  vi.mocked(conectarGoogle).mockClear();
  vi.stubEnv("GOOGLE_TOKEN_KEY", Buffer.alloc(32, 7).toString("base64"));
  vi.stubEnv("AUTH_GOOGLE_ID", "cliente");
  vi.stubEnv("AUTH_GOOGLE_SECRET", "secreto");
  vi.stubEnv("APP_URL", "https://aldia.example");
});

describe("iniciar la conexión", () => {
  it("pide solo el permiso que corresponde y guarda el estado en una cookie", async () => {
    const principal = new URL(String(await ir("/api/google/conectar?calendario=principal", conectar)).replace("REDIRECT ", ""));
    expect(principal.host).toBe("accounts.google.com");
    expect(principal.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/calendar.events");
    expect(principal.searchParams.get("access_type")).toBe("offline");
    expect(sesion.cookies.get(COOKIE_GOOGLE)).toBe(`${principal.searchParams.get("state")}.principal`);

    const propio = new URL(String(await ir("/api/google/conectar?calendario=aldia", conectar)).replace("REDIRECT ", ""));
    expect(propio.searchParams.get("scope")).toBe("https://www.googleapis.com/auth/calendar.app.created");
  });

  it("no empieza sin sesión ni sin configuración", async () => {
    sesion.userId = null;
    expect(await ir("/api/google/conectar", conectar)).toBe("REDIRECT /entrar");
    sesion.userId = "ana";
    vi.stubEnv("GOOGLE_TOKEN_KEY", "");
    expect(await ir("/api/google/conectar", conectar)).toBe("REDIRECT /mas?google=sin_configurar");
  });
});

describe("volver desde Google", () => {
  it("rechaza un estado que no coincide o que no se pidió", async () => {
    sesion.cookies.set(COOKIE_GOOGLE, "esperado.principal");
    expect(await ir("/api/google/callback?state=otro&code=c", callback)).toBe("REDIRECT /mas?google=invalido");
    expect(await ir("/api/google/callback?state=esperado&code=c", callback)).toBe("REDIRECT /mas?google=invalido");
    expect(conectarGoogle).not.toHaveBeenCalled();
  });

  it("conecta con el estado correcto y respeta el calendario elegido", async () => {
    sesion.cookies.set(COOKIE_GOOGLE, "esperado.aldia");
    expect(await ir("/api/google/callback?state=esperado&code=codigo", callback)).toBe("REDIRECT /mas?google=conectado");
    expect(conectarGoogle).toHaveBeenCalledWith("ana", "codigo", "aldia");
  });

  it("avisa si la persona cancela o no hay sesión", async () => {
    sesion.cookies.set(COOKIE_GOOGLE, "esperado.principal");
    expect(await ir("/api/google/callback?state=esperado&error=access_denied", callback)).toBe("REDIRECT /mas?google=cancelado");
    sesion.userId = null;
    expect(await ir("/api/google/callback?state=esperado&code=c", callback)).toBe("REDIRECT /entrar");
    expect(conectarGoogle).not.toHaveBeenCalled();
  });
});
