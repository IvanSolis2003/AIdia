import { afterEach, describe, expect, it, vi } from "vitest";
import { esCorreoPermitido } from "./acceso";

describe("esCorreoPermitido", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("acepta los correos de la lista sin distinguir mayúsculas ni espacios", () => {
    vi.stubEnv("ALLOWED_EMAILS", " Ana@example.com , beto@example.com");
    expect(esCorreoPermitido("ana@example.com")).toBe(true);
    expect(esCorreoPermitido("BETO@example.com")).toBe(true);
  });

  it("rechaza un correo que no está en la lista", () => {
    vi.stubEnv("ALLOWED_EMAILS", "ana@example.com");
    expect(esCorreoPermitido("otra@example.com")).toBe(false);
    expect(esCorreoPermitido("na@example.com")).toBe(false);
    expect(esCorreoPermitido(null)).toBe(false);
  });

  it("no deja entrar a nadie con la lista vacía", () => {
    vi.stubEnv("ALLOWED_EMAILS", "");
    expect(esCorreoPermitido("ana@example.com")).toBe(false);
  });
});
