import { beforeEach, describe, expect, it, vi } from "vitest";
import { cifrar, descifrar, descifrarONulo } from "@/lib/cifrado";

beforeEach(() => {
  vi.stubEnv("GOOGLE_TOKEN_KEY", Buffer.alloc(32, 7).toString("base64"));
});

describe("cifrado de tokens", () => {
  it("devuelve el mismo texto y no lo deja a la vista", () => {
    const guardado = cifrar("refresco-secreto", "ana");
    expect(guardado).not.toContain("refresco-secreto");
    expect(descifrar(guardado, "ana")).toBe("refresco-secreto");
  });

  it("usa un valor distinto en cada cifrado", () => {
    expect(cifrar("igual", "ana")).not.toBe(cifrar("igual", "ana"));
  });

  it("no se puede leer con otro usuario ni si lo alteran", () => {
    const guardado = cifrar("refresco-secreto", "ana");
    expect(() => descifrar(guardado, "beto")).toThrow();
    const [iv, etiqueta, contenido] = guardado.split(".");
    expect(() => descifrar([iv, etiqueta, `${contenido}A`].join("."), "ana")).toThrow();
    expect(descifrarONulo("basura", "ana")).toBeNull();
  });

  it("exige una clave de 32 bytes", () => {
    vi.stubEnv("GOOGLE_TOKEN_KEY", Buffer.alloc(16).toString("base64"));
    expect(() => cifrar("x", "ana")).toThrow("GOOGLE_TOKEN_KEY");
    vi.stubEnv("GOOGLE_TOKEN_KEY", "");
    expect(() => cifrar("x", "ana")).toThrow("GOOGLE_TOKEN_KEY");
  });
});
