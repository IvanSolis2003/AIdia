const RUTAS_PUBLICAS = ["/entrar"];

export function esRutaPublica(ruta: string) {
  return RUTAS_PUBLICAS.includes(ruta);
}
