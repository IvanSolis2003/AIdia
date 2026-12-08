import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { resolver } from "@/app/(app)/acciones";
import { avisoDeRevision } from "@/lib/decision";
import type { listarPendientes } from "@/lib/pendientes";

type Item = Awaited<ReturnType<typeof listarPendientes>>[number];

const FECHA = new Intl.DateTimeFormat("es-CL", { timeZone: "UTC", weekday: "short", day: "numeric", month: "long", year: "numeric" });
const MONTO = new Intl.NumberFormat("es-CL", { style: "currency", currency: "CLP" });

function aviso(item: Item) {
  if (!item.extraction) return null;
  const lectura = item.extraction.rawJson as { validation?: string };
  return avisoDeRevision(
    { confidence: item.extraction.confidence, validation: lectura.validation ?? "ok" },
    item.dueDate.toISOString().slice(0, 10),
  );
}

export function TarjetaItem({ item }: { item: Item }) {
  const revision = item.status === "propuesto" ? aviso(item) : null;
  const acciones =
    item.status === "propuesto"
      ? ([
          ["confirmar", "Confirmar", "contained"],
          ["mover", "Mover un día", "outlined"],
          ["descartar", "Descartar", "text"],
        ] as const)
      : ([["deshacer", "Deshacer", "outlined"]] as const);

  return (
    <Paper component="article" variant="outlined" sx={{ p: 2 }}>
      <Typography sx={{ fontWeight: 700 }}>{item.title}</Typography>
      <Typography variant="body2">
        {FECHA.format(item.dueDate)}
        {item.amountClp !== null && ` · ${MONTO.format(item.amountClp)}`}
        {item.category && ` · ${item.category}`}
      </Typography>
      {item.extraction?.evidence && (
        <Typography variant="caption" color="text.secondary" sx={{ display: "block", mt: 0.5 }}>
          «{item.extraction.evidence}»
        </Typography>
      )}
      {revision && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {revision}
        </Alert>
      )}
      <Stack direction="row" spacing={1} useFlexGap sx={{ mt: 1.5, flexWrap: "wrap" }}>
        {acciones.map(([accion, etiqueta, variante]) => (
          <form key={accion} action={resolver.bind(null, item.id, accion)}>
            <Button type="submit" size="small" variant={variante} aria-label={`${etiqueta}: ${item.title}`}>
              {etiqueta}
            </Button>
          </form>
        ))}
      </Stack>
    </Paper>
  );
}
