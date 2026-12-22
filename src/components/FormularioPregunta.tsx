"use client";

import { useActionState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { preguntar } from "@/app/(app)/acciones";

export function FormularioPregunta() {
  const [estado, enviar, pendiente] = useActionState(preguntar, { respuesta: "", error: "" });

  return (
    <Paper variant="outlined" sx={{ p: 2 }}>
      <Typography sx={{ fontWeight: 700, mb: 1 }}>Pregúntale a AlDía</Typography>
      <Stack component="form" action={enviar} spacing={1}>
        <TextField
          name="pregunta"
          label="Por ejemplo: ¿cuánto tengo que pagar esta semana?"
          size="small"
          required
          fullWidth
          slotProps={{ htmlInput: { maxLength: 300 } }}
        />
        <Button type="submit" variant="outlined" size="small" disabled={pendiente} sx={{ alignSelf: "flex-start" }}>
          {pendiente ? "Consultando…" : "Preguntar"}
        </Button>
      </Stack>
      {estado.error && (
        <Alert severity="warning" sx={{ mt: 1.5 }}>
          {estado.error}
        </Alert>
      )}
      {estado.respuesta && (
        <Typography sx={{ mt: 1.5 }} role="status">
          {estado.respuesta}
        </Typography>
      )}
    </Paper>
  );
}
