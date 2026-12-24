import { createServer } from "node:http";

const puerto = Number(process.env.GOOGLE_FALSO_PUERTO ?? 5680);
const eventos = new Map();

function responder(respuesta, estado, datos) {
  respuesta.writeHead(estado, { "Content-Type": "application/json" });
  respuesta.end(datos === undefined ? undefined : JSON.stringify(datos));
}

createServer((pedido, respuesta) => {
  const trozos = [];
  pedido.on("data", (trozo) => trozos.push(trozo));
  pedido.on("end", () => {
    const { pathname } = new URL(pedido.url, "http://localhost");
    if (pathname === "/_eventos") {
      if (pedido.method === "DELETE") eventos.clear();
      return responder(respuesta, 200, [...eventos.values()]);
    }

    const coincidencia = pathname.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/);
    if (!coincidencia || !pedido.headers.authorization?.startsWith("Bearer ")) return responder(respuesta, 404, { error: "no existe" });
    const [, , id] = coincidencia;
    const cuerpo = trozos.length ? JSON.parse(Buffer.concat(trozos).toString("utf8")) : {};

    if (pedido.method === "POST" && !id) {
      if (!cuerpo.id) return responder(respuesta, 400, { error: "falta el id" });
      if (eventos.has(cuerpo.id)) return responder(respuesta, 409, { error: "ya existe" });
      eventos.set(cuerpo.id, { ...cuerpo, status: "confirmed" });
      return responder(respuesta, 200, eventos.get(cuerpo.id));
    }
    const evento = id && eventos.get(id);
    if (!evento) return responder(respuesta, 404, { error: "no existe" });
    if (pedido.method === "GET") return responder(respuesta, 200, evento);
    if (pedido.method === "PATCH") {
      Object.assign(evento, cuerpo);
      return responder(respuesta, 200, evento);
    }
    if (pedido.method === "DELETE") {
      evento.status = "cancelled";
      return responder(respuesta, 204);
    }
    return responder(respuesta, 405, { error: "método no permitido" });
  });
}).listen(puerto, () => console.log(`Google falso en http://localhost:${puerto}`));
