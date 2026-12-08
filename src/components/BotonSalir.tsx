"use client";

import Button from "@mui/material/Button";
import { limpiarPaginasGuardadas } from "@/lib/pwa";

export function BotonSalir({ salir }: { salir: () => Promise<void> }) {
  return (
    <form
      action={async () => {
        await limpiarPaginasGuardadas();
        await salir();
      }}
    >
      <Button type="submit" variant="outlined" fullWidth>
        Cerrar sesión
      </Button>
    </form>
  );
}
