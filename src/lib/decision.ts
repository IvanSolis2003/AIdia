const UMBRAL_AUTO = 0.9;
const UMBRAL_REVISAR = 0.8;

type Lectura = { confidence: number; validation: string; evidence: string | null };

export function hoyEnSantiago(ahora = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago" }).format(ahora);
}

export function horaEnSantiago(ahora = new Date()) {
  return Number(new Intl.DateTimeFormat("en-GB", { timeZone: "America/Santiago", hour: "2-digit", hourCycle: "h23" }).format(ahora));
}

export function esDomingoEnSantiago(ahora = new Date()) {
  return new Intl.DateTimeFormat("en-US", { timeZone: "America/Santiago", weekday: "long" }).format(ahora) === "Sunday";
}

export function fechaDudosa(fecha: string, hoy = hoyEnSantiago()) {
  const limite = `${Number(hoy.slice(0, 4)) + 2}${hoy.slice(4)}`;
  return fecha < hoy || fecha > limite;
}

export function claveDuplicado(titulo: string, fecha: string, monto: number | null) {
  const limpio = titulo
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
  return `${limpio}|${fecha}|${monto ?? ""}`;
}

export function seAgendaSola(lectura: Lectura, fecha: string, activa: boolean) {
  return (
    activa &&
    lectura.confidence >= UMBRAL_AUTO &&
    lectura.validation === "ok" &&
    Boolean(lectura.evidence) &&
    !fechaDudosa(fecha)
  );
}

export function avisoDeRevision(lectura: Pick<Lectura, "confidence" | "validation">, fecha: string) {
  if (lectura.validation === "duplicado") return "Puede estar repetido";
  if (lectura.confidence < UMBRAL_REVISAR || lectura.validation === "revisar" || fechaDudosa(fecha)) {
    return "Revisa la fecha";
  }
  return null;
}
