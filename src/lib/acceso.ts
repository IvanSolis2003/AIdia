export function esCorreoPermitido(correo: string | null | undefined) {
  if (!correo) return false;
  const permitidos = (process.env.ALLOWED_EMAILS ?? "")
    .split(",")
    .map((permitido) => permitido.trim().toLowerCase())
    .filter(Boolean);
  return permitidos.includes(correo.toLowerCase());
}
