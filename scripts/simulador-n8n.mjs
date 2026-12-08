import { createHmac, timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

const secreto = process.env.N8N_SIGNING_SECRET;
const app = process.env.APP_URL;
const puerto = Number(process.env.SIMULADOR_PUERTO ?? 5679);

if (!secreto || !app) {
  console.error("Faltan N8N_SIGNING_SECRET o APP_URL");
  process.exit(1);
}

const firmar = (marca, contenido) => createHmac("sha256", secreto).update(`${marca}.${contenido}`).digest("hex");

function leer(texto, hoy) {
  const fecha = texto.match(/(\d{2})[/-](\d{2})[/-](\d{4})/);
  const monto = texto.match(/\$\s?([\d.]+)/);
  const enDiezDias = new Date(Date.parse(`${hoy}T00:00:00Z`) + 10 * 86_400_000).toISOString().slice(0, 10);
  return {
    kind: "cuenta",
    title: texto.split("\n")[0].slice(0, 60) || "Cuenta de ejemplo",
    dueDate: fecha ? `${fecha[3]}-${fecha[2]}-${fecha[1]}` : enDiezDias,
    amountClp: monto ? Number(monto[1].replaceAll(".", "")) : null,
    category: "Hogar",
    confidence: fecha ? 0.96 : 0.7,
    evidence: fecha ? fecha[0] : null,
    promptVersion: "simulador-v1",
    validation: "ok",
  };
}

async function responder({ captureId, text, fileUrl, today }) {
  let texto = text ?? "";
  if (fileUrl) {
    const archivo = await fetch(fileUrl);
    if (!archivo.ok) throw new Error(`No se pudo descargar el archivo: ${archivo.status}`);
    texto = "Cuenta de ejemplo";
  }
  const cuerpo = JSON.stringify({ captureId, ...leer(texto, today) });
  const marca = String(Math.floor(Date.now() / 1000));
  const respuesta = await fetch(new URL("/api/n8n/resultado", app), {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-aldia-marca": marca, "x-aldia-firma": firmar(marca, cuerpo) },
    body: cuerpo,
  });
  console.log(captureId, respuesta.status, await respuesta.text());
}

createServer((pedido, respuesta) => {
  const trozos = [];
  pedido.on("data", (trozo) => trozos.push(trozo));
  pedido.on("end", () => {
    const cuerpo = Buffer.concat(trozos).toString("utf8");
    const marca = String(pedido.headers["x-aldia-marca"]);
    const recibida = Buffer.from(String(pedido.headers["x-aldia-firma"]));
    const esperada = Buffer.from(firmar(marca, cuerpo));
    const reciente = Math.abs(Date.now() / 1000 - Number(marca)) <= 300;
    if (pedido.method !== "POST" || !reciente || recibida.length !== esperada.length || !timingSafeEqual(recibida, esperada)) {
      respuesta.writeHead(401).end();
      return;
    }
    respuesta.writeHead(202).end();
    responder(JSON.parse(cuerpo)).catch((fallo) => console.error(fallo.message));
  });
}).listen(puerto, () => console.log(`Simulador de n8n en http://localhost:${puerto}`));
