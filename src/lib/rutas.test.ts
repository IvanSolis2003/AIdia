import { describe, expect, it } from "vitest";
import { esRutaPublica } from "./rutas";

describe("esRutaPublica", () => {
  it("permite entrar sin sesión", () => {
    expect(esRutaPublica("/entrar")).toBe(true);
  });

  it("protege las cuatro pestañas", () => {
    for (const ruta of ["/", "/capturar", "/calendario", "/mas"]) {
      expect(esRutaPublica(ruta)).toBe(false);
    }
  });

  it("no abre rutas que solo comparten el comienzo", () => {
    expect(esRutaPublica("/entrar/otra")).toBe(false);
    expect(esRutaPublica("/entrar-privada")).toBe(false);
  });
});
