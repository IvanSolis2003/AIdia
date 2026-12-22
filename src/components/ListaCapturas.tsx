import Chip from "@mui/material/Chip";
import Link from "@mui/material/Link";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { BotonBorrar } from "@/components/BotonBorrar";
import { type listarCapturas, motivoSinAgenda } from "@/lib/capturas";

type Captura = Awaited<ReturnType<typeof listarCapturas>>[number];

const ORIGENES = { foto: "Foto", pdf: "PDF", texto: "Texto", correo: "Correo" };

const ESTADOS = {
  recibida: { etiqueta: "Recibida", color: "default" },
  procesando: { etiqueta: "Procesando", color: "info" },
  procesada: { etiqueta: "Procesada", color: "success" },
  fallo: { etiqueta: "Falló", color: "error" },
} as const;

const FECHA = new Intl.DateTimeFormat("es-CL", {
  timeZone: "America/Santiago",
  dateStyle: "medium",
  timeStyle: "short",
});

function nombre(captura: Captura) {
  if (captura.fileUrl) {
    const archivo = captura.fileUrl.split("/").pop() ?? "";
    return decodeURIComponent(archivo).replace(/-[A-Za-z0-9]{20,}(?=\.[^.]*$|$)/, "");
  }
  return captura.text?.split("\n")[0].slice(0, 60) ?? "";
}

function Motivo({ captura }: { captura: Captura }) {
  const motivo = motivoSinAgenda(captura.extractions[0]);
  return (
    motivo && (
      <Typography variant="body2" color="text.secondary">
        {motivo}
      </Typography>
    )
  );
}

export function ListaCapturas({ capturas }: { capturas: Captura[] }) {
  if (capturas.length === 0) {
    return <Typography color="text.secondary">Todavía no has capturado nada.</Typography>;
  }

  return (
    <Stack component="ul" spacing={1} sx={{ listStyle: "none", p: 0, m: 0 }}>
      {capturas.map((captura) => (
        <Paper component="li" key={captura.id} variant="outlined" sx={{ p: 1.5 }}>
          <Stack direction="row" spacing={1} sx={{ justifyContent: "space-between", alignItems: "center" }}>
            <Typography noWrap sx={{ fontWeight: 600, minWidth: 0 }}>
              {nombre(captura)}
            </Typography>
            <Chip size="small" label={ESTADOS[captura.status].etiqueta} color={ESTADOS[captura.status].color} />
          </Stack>
          <Typography variant="caption" color="text.secondary">
            {ORIGENES[captura.origin]} · {FECHA.format(captura.createdAt)}
          </Typography>
          {captura.fileUrl && (
            <Link href={`/api/capturas/${captura.id}/archivo`} target="_blank" variant="caption" sx={{ ml: 1 }}>
              Ver archivo
            </Link>
          )}
          <Motivo captura={captura} />
          <Stack direction="row" sx={{ justifyContent: "flex-end" }}>
            <BotonBorrar id={captura.id} nombre={nombre(captura)} />
          </Stack>
        </Paper>
      ))}
    </Stack>
  );
}
