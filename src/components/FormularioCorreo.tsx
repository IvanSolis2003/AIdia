"use client";

import { useActionState } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import { inscribirCorreo } from "@/app/(app)/mas/acciones";

export function FormularioCorreo() {
  const [estado, enviar, pendiente] = useActionState(inscribirCorreo, { error: "" });

  return (
    <Stack component="form" action={enviar} spacing={1} sx={{ mt: 1.5 }}>
      <Stack direction="row" spacing={1}>
        <TextField
          name="correo"
          type="email"
          label="Tu correo"
          size="small"
          required
          fullWidth
          slotProps={{ htmlInput: { maxLength: 254 } }}
        />
        <Button type="submit" variant="outlined" size="small" disabled={pendiente}>
          Inscribir
        </Button>
      </Stack>
      {estado.error && <Alert severity="warning">{estado.error}</Alert>}
    </Stack>
  );
}
