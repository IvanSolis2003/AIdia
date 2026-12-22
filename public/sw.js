const VERSION = "v1";
const ESTATICOS = `aldia-estaticos-${VERSION}`;
const PAGINAS = `aldia-paginas-${VERSION}`;
const SIN_CONEXION = "/sin-conexion.html";
const COMPARTIDO = "aldia-compartido";
const DESTINO_COMPARTIDO = "/capturar/compartir";
const ESPERA_RED_MS = 3500;
const MAX_PAGINAS = 30;
const MAX_ESTATICOS = 200;

self.addEventListener("install", (evento) => {
  evento.waitUntil(
    caches
      .open(ESTATICOS)
      .then((cache) => cache.add(SIN_CONEXION))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (evento) => {
  evento.waitUntil(
    (async () => {
      const nombres = await caches.keys();
      await Promise.all(
        nombres
          .filter((nombre) => nombre.startsWith("aldia-") && ![ESTATICOS, PAGINAS, COMPARTIDO].includes(nombre))
          .map((nombre) => caches.delete(nombre)),
      );
      await self.clients.claim();
    })(),
  );
});

function esperar(ms) {
  return new Promise((resolver) => setTimeout(resolver, ms));
}

function paginaSinConexion() {
  return caches.match(SIN_CONEXION, { ignoreVary: true }).then((guardada) => guardada ?? Response.error());
}

async function recortar(cache, maximo) {
  const llaves = (await cache.keys()).filter((llave) => new URL(llave.url).pathname !== SIN_CONEXION);
  await Promise.all(llaves.slice(0, Math.max(0, llaves.length - maximo)).map((llave) => cache.delete(llave)));
}

async function primeroEstatico(request) {
  const cache = await caches.open(ESTATICOS);
  const guardada = await cache.match(request);
  if (guardada) return guardada;
  const respuesta = await fetch(request);
  if (respuesta.ok) cache.put(request, respuesta.clone()).then(() => recortar(cache, MAX_ESTATICOS));
  return respuesta;
}

async function redPrimero(request) {
  const cache = await caches.open(PAGINAS);
  const guardada = await cache.match(request, { ignoreVary: true });

  const red = fetch(request).then((respuesta) => {
    if (respuesta.ok && !respuesta.redirected) {
      cache.put(request, respuesta.clone()).then(() => recortar(cache, MAX_PAGINAS));
    }
    return respuesta;
  });

  if (guardada) {
    return Promise.race([red.catch(() => guardada), esperar(ESPERA_RED_MS).then(() => guardada)]);
  }

  return red.catch(paginaSinConexion);
}

async function recibirCompartido(request) {
  const datos = await request.formData();
  await caches.delete(COMPARTIDO);
  const cache = await caches.open(COMPARTIDO);
  const archivos = datos.getAll("archivo").filter((archivo) => typeof archivo !== "string");

  await Promise.all(
    archivos.map((archivo, indice) =>
      cache.put(
        `/compartido/archivo-${indice}`,
        new Response(archivo, {
          headers: { "Content-Type": archivo.type, "X-Nombre": encodeURIComponent(archivo.name) },
        }),
      ),
    ),
  );

  const texto = ["title", "text", "url"].map((campo) => datos.get(campo)).filter(Boolean).join("\n");
  if (!archivos.length && texto) await cache.put("/compartido/texto", new Response(texto));

  return Response.redirect("/capturar?compartido=1", 303);
}

self.addEventListener("push", (evento) => {
  let aviso = {};
  try {
    aviso = evento.data ? evento.data.json() : {};
  } catch {
    aviso = {};
  }
  const titulo = typeof aviso.titulo === "string" && aviso.titulo ? aviso.titulo : "AlDía";
  const texto = typeof aviso.texto === "string" ? aviso.texto : "";
  const ruta = typeof aviso.url === "string" && /^\/(?!\/)/.test(aviso.url) ? aviso.url : "/";
  evento.waitUntil(
    self.registration.showNotification(titulo, {
      body: texto,
      icon: "/icons/icon-192.png",
      badge: "/icons/icon-192.png",
      data: { ruta },
    }),
  );
});

self.addEventListener("notificationclick", (evento) => {
  evento.notification.close();
  const destino = new URL(evento.notification.data?.ruta ?? "/", self.location.origin).href;
  evento.waitUntil(
    (async () => {
      const ventanas = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      const abierta = ventanas.find((ventana) => ventana.url.startsWith(self.location.origin));
      if (!abierta) return self.clients.openWindow(destino);
      await abierta.navigate(destino);
      return abierta.focus();
    })(),
  );
});

self.addEventListener("fetch", (evento) => {
  const request = evento.request;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  const ruta = url.pathname;
  if (request.method === "POST" && ruta === DESTINO_COMPARTIDO) {
    evento.respondWith(recibirCompartido(request));
    return;
  }
  if (request.method !== "GET") return;
  if (ruta.startsWith("/api/")) return;

  if (ruta.startsWith("/_next/static/") || ruta.startsWith("/icons/") || ruta === "/apple-touch-icon.png") {
    evento.respondWith(primeroEstatico(request));
    return;
  }

  if (request.mode === "navigate") {
    evento.respondWith(ruta === "/entrar" ? fetch(request).catch(paginaSinConexion) : redPrimero(request));
  }
});
