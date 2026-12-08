import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Typography from "@mui/material/Typography";
import { cambiarAgendaAutomatica } from "@/app/(app)/acciones";
import { auth, signOut } from "@/auth";
import { BotonSalir } from "@/components/BotonSalir";
import { Pantalla } from "@/components/Pantalla";
import { prisma } from "@/lib/db";

export default async function Mas() {
  const sesion = await auth();
  const usuario = await prisma().user.findUnique({ where: { id: sesion?.user?.id ?? "" } });
  const activa = usuario?.autoSchedule ?? false;

  async function salir() {
    "use server";
    await signOut({ redirectTo: "/entrar" });
  }

  return (
    <Pantalla titulo="Más" texto={`Sesión iniciada como ${sesion?.user?.email ?? ""}.`}>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography sx={{ fontWeight: 700 }}>Agendar automáticamente: {activa ? "activado" : "desactivado"}</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Solo con 90% de confianza o más y sin duplicados. Siempre puedes deshacerlo en Hoy.
        </Typography>
        <form action={cambiarAgendaAutomatica.bind(null, !activa)}>
          <Button type="submit" variant="outlined" size="small">
            {activa ? "Desactivar" : "Activar"}
          </Button>
        </form>
      </Paper>
      <BotonSalir salir={salir} />
    </Pantalla>
  );
}
