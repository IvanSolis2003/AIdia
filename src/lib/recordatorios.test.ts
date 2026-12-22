import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/n8n/recordatorios/route";
import { procesarAvisos } from "@/lib/avisos";
import { firmar, marcaActual } from "@/lib/firma";

vi.mock("@/lib/avisos", () => ({ procesarAvisos: vi.fn(async () => ({ usuarios: 1, enviados: 2, fallidos: 0 })) }));

function llamar(cabeceras?: Record<string, string>, cuerpo = "{}") {
  return POST(new Request("http://localhost/api/n8n/recordatorios", { method: "POST", headers: cabeceras, body: cuerpo }));
}

beforeEach(() => {
  vi.stubEnv("N8N_SIGNING_SECRET", "secreto-de-prueba");
  vi.mocked(procesarAvisos).mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("endpoint del Recordador", () => {
  it("rechaza lo que no viene firmado por n8n y no envía nada", async () => {
    const marca = marcaActual();
    const vieja = String(Number(marca) - 301);
    for (const cabeceras of [
      undefined,
      { "x-aldia-marca": marca, "x-aldia-firma": "falsa" },
      { "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, "{ }") },
      { "x-aldia-marca": vieja, "x-aldia-firma": firmar(vieja, "{}") },
    ]) {
      expect((await llamar(cabeceras)).status).toBe(401);
    }
    expect(procesarAvisos).not.toHaveBeenCalled();
  });

  it("con la firma correcta procesa los avisos y devuelve el recuento", async () => {
    const marca = marcaActual();
    const respuesta = await llamar({ "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, "{}") });
    expect(respuesta.status).toBe(200);
    expect(await respuesta.json()).toEqual({ usuarios: 1, enviados: 2, fallidos: 0 });
    expect(procesarAvisos).toHaveBeenCalledTimes(1);
  });
});
