export function puntuar(esperado, obtenido) {
  const fecha = (obtenido?.dueDate ?? null) === (esperado.dueDate ?? null);
  const monto = (obtenido?.amountClp ?? null) === (esperado.amountClp ?? null);
  const segura = Number(obtenido?.confidence ?? 0) >= 0.9;
  return { fecha, monto, ambos: fecha && monto, falsaSegura: segura && !fecha };
}

export function resumir(filas) {
  const casos = filas.length;
  const porcentaje = (campo) =>
    casos === 0 ? 0 : Math.round((filas.filter((fila) => fila.puntos[campo]).length / casos) * 1000) / 10;
  return {
    casos,
    fecha: porcentaje("fecha"),
    monto: porcentaje("monto"),
    ambos: porcentaje("ambos"),
    falsasSeguras: filas.filter((fila) => fila.puntos.falsaSegura).length,
  };
}
