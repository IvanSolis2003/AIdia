import { CACHE_COMPARTIDO } from "@/lib/archivos";

export type Compartido = { archivos: File[]; texto: string };

export async function limpiarPaginasGuardadas() {
  if (typeof caches === "undefined") return;
  const nombres = await caches.keys();
  await Promise.all(
    nombres
      .filter((nombre) => nombre.startsWith("aldia-paginas-") || nombre === CACHE_COMPARTIDO)
      .map((nombre) => caches.delete(nombre)),
  );
}

export async function leerCompartido(): Promise<Compartido | null> {
  if (typeof caches === "undefined") return null;
  const cache = await caches.open(CACHE_COMPARTIDO);
  const compartido: Compartido = { archivos: [], texto: "" };
  for (const llave of await cache.keys()) {
    const respuesta = await cache.match(llave);
    if (!respuesta) continue;
    if (new URL(llave.url).pathname === "/compartido/texto") {
      compartido.texto = await respuesta.text();
    } else {
      const nombre = decodeURIComponent(respuesta.headers.get("X-Nombre") ?? "archivo");
      const contenido = await respuesta.blob();
      compartido.archivos.push(new File([contenido], nombre, { type: contenido.type }));
    }
  }
  return compartido.archivos.length || compartido.texto ? compartido : null;
}

export function borrarCompartido() {
  return caches.delete(CACHE_COMPARTIDO);
}
