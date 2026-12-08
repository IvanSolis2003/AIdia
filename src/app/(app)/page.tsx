import { redirect } from "next/navigation";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { Pantalla } from "@/components/Pantalla";
import { TarjetaItem } from "@/components/TarjetaItem";
import { listarAutomaticos, listarPendientes } from "@/lib/pendientes";
import { usuarioActual } from "@/lib/sesion";

export default async function Hoy() {
  const userId = await usuarioActual();
  if (!userId) redirect("/entrar");
  const [pendientes, automaticos] = await Promise.all([listarPendientes(userId), listarAutomaticos(userId)]);
  const texto = pendientes.length
    ? "Revisa y confirma lo que leímos."
    : "No tienes nada por confirmar.";

  return (
    <Pantalla titulo="Hoy" texto={texto}>
      {pendientes.map((item) => (
        <TarjetaItem key={item.id} item={item} />
      ))}
      {automaticos.length > 0 && (
        <Stack spacing={2}>
          <Typography variant="h6" component="h2">
            Agendado automáticamente
          </Typography>
          {automaticos.map((item) => (
            <TarjetaItem key={item.id} item={item} />
          ))}
        </Stack>
      )}
    </Pantalla>
  );
}
