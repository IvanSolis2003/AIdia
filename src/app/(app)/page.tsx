import { redirect } from "next/navigation";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { FormularioPregunta } from "@/components/FormularioPregunta";
import { Pantalla } from "@/components/Pantalla";
import { TarjetaItem } from "@/components/TarjetaItem";
import { resumenDeSemana } from "@/lib/avisos";
import { MONTO_CLP } from "@/lib/formato";
import { listarAutomaticos, listarPendientes } from "@/lib/pendientes";
import { usuarioActual } from "@/lib/sesion";

export default async function Hoy() {
  const userId = await usuarioActual();
  if (!userId) redirect("/entrar");
  const [pendientes, automaticos, semana] = await Promise.all([
    listarPendientes(userId),
    listarAutomaticos(userId),
    resumenDeSemana(userId),
  ]);
  const texto = pendientes.length
    ? "Revisa y confirma lo que leímos."
    : "No tienes nada por confirmar.";

  return (
    <Pantalla titulo="Hoy" texto={texto}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography sx={{ fontWeight: 700 }}>Vence en los próximos 7 días</Typography>
        <Typography variant="h5" component="p">
          {MONTO_CLP.format(semana.totalClp)}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {semana.cantidad
            ? `${semana.cantidad} ${semana.cantidad === 1 ? "vencimiento confirmado" : "vencimientos confirmados"}`
            : "No tienes vencimientos confirmados esta semana."}
        </Typography>
      </Paper>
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
      {process.env.N8N_CONSULTOR_URL && <FormularioPregunta />}
    </Pantalla>
  );
}
