"use client";

import { useEffect, useState } from "react";
import { upload } from "@vercel/blob/client";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import LinearProgress from "@mui/material/LinearProgress";
import Paper from "@mui/material/Paper";
import Stack from "@mui/material/Stack";
import TextField from "@mui/material/TextField";
import Typography from "@mui/material/Typography";
import { guardarArchivo, guardarTexto } from "@/app/(app)/capturar/acciones";
import { MAX_TEXTO, problemaDeArchivo, rutaDeArchivo } from "@/lib/archivos";
import type { Resultado } from "@/lib/capturas";
import { borrarCompartido, leerCompartido, type Compartido } from "@/lib/pwa";

type Aviso = { tipo: "success" | "info" | "error"; mensaje: string };

function resumir(resultados: Resultado[]): Aviso {
  const fallo = resultados.find((resultado) => resultado.estado === "error");
  if (fallo) return { tipo: "error", mensaje: fallo.mensaje };
  if (resultados.every((resultado) => resultado.estado === "repetida")) {
    return { tipo: "info", mensaje: "Ya lo tienes: no lo guardamos otra vez." };
  }
  return { tipo: "success", mensaje: "Guardado." };
}

export function FormularioCaptura({ userId, compartido }: { userId: string; compartido: boolean }) {
  const [aviso, setAviso] = useState<Aviso | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [texto, setTexto] = useState("");
  const [pendiente, setPendiente] = useState<Compartido | null>(null);

  useEffect(() => {
    if (!compartido) return;
    leerCompartido().then(setPendiente);
  }, [compartido]);

  async function subirArchivo(archivo: File): Promise<Resultado> {
    const problema = problemaDeArchivo(archivo.type, archivo.size);
    if (problema) return { estado: "error", mensaje: problema };
    const subido = await upload(rutaDeArchivo(userId, archivo.name), archivo, {
      access: "private",
      handleUploadUrl: "/api/capturas/subida",
      contentType: archivo.type,
    });
    return guardarArchivo(subido.pathname);
  }

  async function ejecutar(tarea: () => Promise<Resultado[]>) {
    setOcupado(true);
    setAviso(null);
    try {
      const resultados = await tarea();
      setAviso(resumir(resultados));
      return resultados.every((resultado) => resultado.estado !== "error");
    } catch {
      setAviso({ tipo: "error", mensaje: "No pudimos guardarlo. Revisa tu conexión e inténtalo otra vez." });
      return false;
    } finally {
      setOcupado(false);
    }
  }

  function elegir(evento: React.ChangeEvent<HTMLInputElement>) {
    const archivo = evento.target.files?.[0];
    evento.target.value = "";
    if (archivo) ejecutar(async () => [await subirArchivo(archivo)]);
  }

  async function descartarCompartido() {
    await borrarCompartido();
    setPendiente(null);
  }

  async function guardarCompartido({ archivos, texto }: Compartido) {
    const guardado = await ejecutar(async () => {
      const resultados: Resultado[] = [];
      for (const archivo of archivos) resultados.push(await subirArchivo(archivo));
      if (texto) resultados.push(await guardarTexto(texto));
      return resultados;
    });
    if (guardado) await descartarCompartido();
  }

  return (
    <Stack spacing={2}>
      {pendiente && (
        <Paper variant="outlined" sx={{ p: 2 }}>
          <Typography sx={{ mb: 1, wordBreak: "break-word" }}>
            Compartiste: {pendiente.archivos.map((archivo) => archivo.name).join(", ") || pendiente.texto.slice(0, 120)}
          </Typography>
          <Stack direction="row" spacing={1}>
            <Button variant="contained" disabled={ocupado} onClick={() => guardarCompartido(pendiente)}>
              Guardar
            </Button>
            <Button disabled={ocupado} onClick={descartarCompartido}>
              Descartar
            </Button>
          </Stack>
        </Paper>
      )}

      <Button component="label" variant="contained" size="large" disabled={ocupado}>
        Tomar o elegir foto
        <input hidden type="file" accept="image/*" onChange={elegir} />
      </Button>
      <Button component="label" variant="outlined" size="large" disabled={ocupado}>
        Subir PDF
        <input hidden type="file" accept="application/pdf" onChange={elegir} />
      </Button>

      <TextField
        label="Pega un texto"
        multiline
        minRows={3}
        value={texto}
        onChange={(evento) => setTexto(evento.target.value)}
        slotProps={{ htmlInput: { maxLength: MAX_TEXTO } }}
      />
      <Button
        variant="outlined"
        disabled={ocupado || !texto.trim()}
        onClick={async () => {
          if (await ejecutar(async () => [await guardarTexto(texto)])) setTexto("");
        }}
      >
        Guardar texto
      </Button>

      {ocupado && <LinearProgress aria-label="Guardando" />}
      {aviso && <Alert severity={aviso.tipo}>{aviso.mensaje}</Alert>}
    </Stack>
  );
}
