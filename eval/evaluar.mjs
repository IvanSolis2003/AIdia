import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { puntuar, resumir } from "./puntuar.mjs";

const AsyncFunction = Object.getPrototypeOf(async () => {}).constructor;
const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const MODELO = "gemini-3.6-flash";
const HOY = "2026-12-10";

async function correr(flujo, nombre, entrada) {
  const nodo = flujo.nodes.find((candidato) => candidato.name === nombre);
  if (!nodo?.parameters?.jsCode) throw new Error(`El flujo no tiene el nodo de código «${nombre}»`);
  const salida = await new AsyncFunction("$input", nodo.parameters.jsCode)({ first: () => ({ json: entrada }) });
  return salida[0].json;
}

export async function evaluarCaso(flujo, caso, { hoy, modelo, llamar }) {
  const parte = { text: `<documento>\n${caso.texto}\n</documento>` };
  const preparada = await correr(flujo, "Preparar extracción", { kind: caso.kind, today: hoy, modelo, parte });
  const respuesta = await llamar(preparada.modelo, preparada.solicitud);
  return correr(flujo, "Limpiar extracción", respuesta);
}

async function llamarGemini(modelo, solicitud) {
  for (let intento = 0; intento < 4; intento++) {
    const respuesta = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelo}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY },
      body: JSON.stringify(solicitud),
      signal: AbortSignal.timeout(90_000),
    });
    if (respuesta.ok) return respuesta.json();
    if (respuesta.status !== 429 && respuesta.status < 500) throw new Error(`Gemini respondió ${respuesta.status}`);
    await new Promise((esperar) => setTimeout(esperar, 2000 * 2 ** intento));
  }
  throw new Error("Gemini no respondió");
}

function leerOpciones(argumentos) {
  const opciones = { flujo: "n8n/aldia-02-extractor.json", modelo: MODELO, hoy: HOY };
  for (let i = 0; i < argumentos.length; i += 2) {
    const nombre = argumentos[i]?.replace(/^--/, "");
    if (!Object.hasOwn(opciones, nombre) || !argumentos[i + 1]) throw new Error("Uso: --flujo ruta --modelo nombre --hoy AAAA-MM-DD");
    opciones[nombre] = argumentos[i + 1];
  }
  return opciones;
}

function tabla(carpeta) {
  const filas = readdirSync(carpeta)
    .filter((archivo) => archivo.endsWith(".json"))
    .map((archivo) => JSON.parse(readFileSync(path.join(carpeta, archivo), "utf8")))
    .sort((a, b) => a.promptVersion.localeCompare(b.promptVersion));
  const linea = (columnas) => columnas.map((columna, i) => String(columna).padEnd([18, 20, 7, 8, 8, 8, 13][i])).join(" ");
  return [
    linea(["Versión", "Modelo", "Casos", "Fechas", "Montos", "Ambos", "Falsas seguras"]),
    ...filas.map((f) => linea([f.promptVersion, f.modelo, f.resumen.casos, `${f.resumen.fecha}%`, `${f.resumen.monto}%`, `${f.resumen.ambos}%`, f.resumen.falsasSeguras])),
  ].join("\n");
}

async function principal() {
  if (!process.env.GEMINI_API_KEY) throw new Error("Falta la variable GEMINI_API_KEY");
  const { flujo: rutaFlujo, modelo, hoy } = leerOpciones(process.argv.slice(2));
  const flujo = JSON.parse(readFileSync(path.resolve(rutaFlujo), "utf8"));
  const casos = JSON.parse(readFileSync(path.join(RAIZ, "casos.json"), "utf8"));

  const filas = [];
  let promptVersion = null;
  for (const caso of casos) {
    let obtenido = null;
    try {
      obtenido = await evaluarCaso(flujo, caso, { hoy, modelo, llamar: llamarGemini });
      promptVersion ??= obtenido.promptVersion;
    } catch (fallo) {
      console.error(`${caso.id}: ${fallo.message}`);
    }
    filas.push({
      id: caso.id,
      esperado: caso.esperado,
      obtenido: obtenido && { dueDate: obtenido.dueDate, amountClp: obtenido.amountClp, confidence: obtenido.confidence },
      puntos: puntuar(caso.esperado, obtenido),
    });
  }
  if (!promptVersion) throw new Error("Ningún caso se pudo evaluar");

  const resumen = resumir(filas);
  const carpeta = path.join(RAIZ, "resultados");
  mkdirSync(carpeta, { recursive: true });
  const registro = { promptVersion, modelo, hoy, resumen, casos: filas };
  writeFileSync(path.join(carpeta, `${promptVersion}.json`), `${JSON.stringify(registro, null, 2)}\n`);

  for (const fila of filas.filter((candidata) => !candidata.puntos.ambos)) {
    console.log(`${fila.id}: esperado ${JSON.stringify(fila.esperado)}, obtenido ${JSON.stringify(fila.obtenido)}`);
  }
  console.log(`\n${tabla(carpeta)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  principal().catch((fallo) => {
    console.error(fallo.message);
    process.exit(1);
  });
}
