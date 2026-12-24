import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Chip from "@mui/material/Chip";
import FormControlLabel from "@mui/material/FormControlLabel";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Switch from "@mui/material/Switch";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { cambiarAgendaAutomatica, desconectarCalendario } from "@/app/(app)/acciones";
import { desinscribirCorreo, guardarAjustesAvisos } from "@/app/(app)/mas/acciones";
import { auth, signOut } from "@/auth";
import { BotonAvisos } from "@/components/BotonAvisos";
import { BotonSalir } from "@/components/BotonSalir";
import { FormularioCorreo } from "@/components/FormularioCorreo";
import { Pantalla } from "@/components/Pantalla";
import { MAX_CORREOS, listarCorreos } from "@/lib/correos";
import { prisma } from "@/lib/db";
import { conexionDe } from "@/lib/google";

const AVISOS = {
  conectado: { severidad: "success", texto: "Google Calendar quedó conectado." },
  cancelado: { severidad: "info", texto: "No se conectó Google Calendar." },
  sin_permiso: { severidad: "warning", texto: "Falta aceptar el permiso del calendario. Vuelve a intentarlo y deja marcada la casilla." },
  sin_configurar: { severidad: "warning", texto: "Faltan variables de entorno para conectar Google Calendar." },
  invalido: { severidad: "error", texto: "No pudimos verificar la conexión. Vuelve a intentarlo." },
  error: { severidad: "error", texto: "Google no completó la conexión. Vuelve a intentarlo." },
} as const;

const HORAS = Array.from({ length: 17 }, (_, indice) => indice + 6);

const ESTADOS = {
  conectado: { etiqueta: "Conectado", color: "success" },
  expirado: { etiqueta: "Expirado", color: "warning" },
  desconectado: { etiqueta: "Desconectado", color: "default" },
} as const;

export default async function Mas({ searchParams }: { searchParams: Promise<{ google?: string }> }) {
  const sesion = await auth();
  const userId = sesion?.user?.id ?? "";
  const usuario = await prisma().user.findUnique({ where: { id: userId } });
  const conexion = userId ? await conexionDe(userId) : null;
  const correos = userId ? await listarCorreos(userId) : [];
  const { google } = await searchParams;
  const activa = usuario?.autoSchedule ?? false;
  const estado = conexion?.status ?? "desconectado";
  const aviso = Object.hasOwn(AVISOS, google ?? "") ? AVISOS[google as keyof typeof AVISOS] : null;

  async function salir() {
    "use server";
    await signOut({ redirectTo: "/entrar" });
  }

  return (
    <Pantalla titulo="Más" texto={`Sesión iniciada como ${sesion?.user?.email ?? ""}.`}>
      {aviso && <Alert severity={aviso.severidad}>{aviso.texto}</Alert>}
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Stack direction="row" spacing={1} sx={{ alignItems: "center", mb: 0.5 }}>
          <Typography sx={{ fontWeight: 700 }}>Google Calendar</Typography>
          <Chip size="small" label={ESTADOS[estado].etiqueta} color={ESTADOS[estado].color} />
        </Stack>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {estado === "conectado" &&
            `Los vencimientos que confirmes se agendan en ${conexion?.calendarId === "primary" ? "tu calendario principal" : "el calendario AlDía"}.`}
          {estado === "expirado" && "La conexión expiró. Tus vencimientos siguen aquí y se agendarán al reconectar."}
          {estado === "desconectado" && "Conéctalo para que lo que confirmes aparezca en tu calendario."}
        </Typography>
        {estado === "conectado" ? (
          <form action={desconectarCalendario}>
            <Button type="submit" variant="outlined" size="small">
              Desconectar
            </Button>
          </form>
        ) : (
          <Stack component="form" action="/api/google/conectar" method="get" spacing={1} sx={{ alignItems: "flex-start" }}>
            <Button type="submit" name="calendario" value="principal" variant="contained" size="small">
              {estado === "expirado" ? "Reconectar" : "Conectar"} con mi calendario principal
            </Button>
            <Button type="submit" name="calendario" value="aldia" variant="outlined" size="small">
              {estado === "expirado" ? "Reconectar" : "Conectar"} con un calendario propio de AlDía
            </Button>
          </Stack>
        )}
      </Paper>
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
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography sx={{ fontWeight: 700, mb: 0.5 }}>Avisos</Typography>
        <BotonAvisos clave={process.env.VAPID_PUBLIC_KEY ?? ""} />
        <Stack component="form" action={guardarAjustesAvisos} spacing={0.5} sx={{ mt: 1.5, alignItems: "flex-start" }}>
          <FormControlLabel control={<Switch name="pausa" defaultChecked={usuario?.pushPaused} />} label="Pausar todos los avisos" />
          <FormControlLabel control={<Switch name="tres_dias" defaultChecked={usuario?.remind3Days ?? true} />} label="Avisar 3 días antes" />
          <FormControlLabel control={<Switch name="resumen" defaultChecked={usuario?.weeklySummary ?? true} />} label="Resumen de los domingos" />
          <TextField
            select
            name="hora"
            label="Hora de los avisos"
            size="small"
            defaultValue={usuario?.reminderHour ?? 9}
            helperText="Hora de Chile. Siempre te avisamos el día 1 antes."
            slotProps={{ select: { native: true } }}
            sx={{ mt: 1, minWidth: 220 }}
          >
            {HORAS.map((hora) => (
              <option key={hora} value={hora}>
                {String(hora).padStart(2, "0")}:00
              </option>
            ))}
          </TextField>
          <Button type="submit" variant="outlined" size="small" sx={{ mt: 1 }}>
            Guardar ajustes
          </Button>
        </Stack>
      </Paper>
      <Paper variant="outlined" sx={{ p: 2 }}>
        <Typography sx={{ fontWeight: 700, mb: 0.5 }}>Correos inscritos</Typography>
        <Typography variant="body2" color="text.secondary">
          {process.env.CORREO_DE_ALDIA
            ? `Reenvía una cuenta o un aviso a ${process.env.CORREO_DE_ALDIA} desde uno de estos correos y queda como propuesta en Hoy. `
            : "El reenvío por correo aún no está configurado. "}
          Los correos de otras direcciones se descartan. Hasta {MAX_CORREOS} correos.
        </Typography>
        <Stack spacing={0.5} sx={{ mt: 1 }}>
          {correos.map((correo) => (
            <Stack key={correo.id} direction="row" sx={{ alignItems: "center", justifyContent: "space-between" }}>
              <Typography variant="body2">{correo.address}</Typography>
              <form action={desinscribirCorreo.bind(null, correo.id)}>
                <Button type="submit" size="small" color="inherit">
                  Quitar
                </Button>
              </form>
            </Stack>
          ))}
        </Stack>
        <FormularioCorreo />
      </Paper>
      <BotonSalir salir={salir} />
    </Pantalla>
  );
}
