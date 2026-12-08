"use client";

import { useState, useTransition } from "react";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogContentText from "@mui/material/DialogContentText";
import DialogTitle from "@mui/material/DialogTitle";
import { eliminarCaptura } from "@/app/(app)/capturar/acciones";

export function BotonBorrar({ id, nombre }: { id: string; nombre: string }) {
  const [abierto, setAbierto] = useState(false);
  const [fallo, setFallo] = useState(false);
  const [borrando, iniciar] = useTransition();

  function borrar() {
    setFallo(false);
    iniciar(async () => {
      try {
        await eliminarCaptura(id);
        setAbierto(false);
      } catch {
        setFallo(true);
      }
    });
  }

  return (
    <>
      <Button size="small" color="error" aria-label={`Borrar ${nombre}`} onClick={() => setAbierto(true)}>
        Borrar
      </Button>
      <Dialog open={abierto} onClose={() => !borrando && setAbierto(false)}>
        <DialogTitle>¿Borrar esta captura?</DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ wordBreak: "break-word" }}>
            Se elimina «{nombre}» y su archivo. No se puede deshacer.
          </DialogContentText>
          {fallo && (
            <Alert severity="error" sx={{ mt: 2 }}>
              No pudimos borrarla. Inténtalo otra vez.
            </Alert>
          )}
        </DialogContent>
        <DialogActions>
          <Button disabled={borrando} onClick={() => setAbierto(false)}>
            Cancelar
          </Button>
          <Button color="error" variant="contained" disabled={borrando} onClick={borrar}>
            Borrar
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );
}
