"use client";

import { useEffect, useState } from "react";
import Button from "@mui/material/Button";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { borrarSuscripcion, guardarSuscripcion, probarAvisos } from "@/app/(app)/mas/acciones";

type Estado = "cargando" | "sin_soporte" | "bloqueado" | "inactivo" | "activo";

const MENSAJES: Record<Estado, string> = {
  cargando: "",
  sin_soporte: "Este navegador no permite avisos. En iPhone, instala AlDía en la pantalla de inicio y ábrela desde ahí.",
  bloqueado: "Bloqueaste las notificaciones. Actívalas en los ajustes del navegador.",
  inactivo: "Los avisos están desactivados en este dispositivo.",
  activo: "Los avisos están activos en este dispositivo.",
};

function dispositivo() {
  const agente = navigator.userAgent;
  if (/iPhone|iPad/.test(agente)) return "iPhone";
  if (/Android/.test(agente)) return "Android";
  return "Computador";
}

function claveDeServidor(clave: string) {
  const relleno = "=".repeat((4 - (clave.length % 4)) % 4);
  const binario = atob((clave + relleno).replaceAll("-", "+").replaceAll("_", "/"));
  return Uint8Array.from(binario, (letra) => letra.charCodeAt(0));
}

async function leerEstado(): Promise<Estado> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "sin_soporte";
  if (Notification.permission === "denied") return "bloqueado";
  const registro = await navigator.serviceWorker.getRegistration();
  return (await registro?.pushManager.getSubscription()) ? "activo" : "inactivo";
}

export function BotonAvisos({ clave }: { clave: string }) {
  const [estado, setEstado] = useState<Estado>("cargando");
  const [ocupado, setOcupado] = useState(false);
  const [nota, setNota] = useState("");

  useEffect(() => {
    leerEstado().then(setEstado);
  }, []);

  async function activar() {
    setOcupado(true);
    setNota("");
    try {
      if ((await Notification.requestPermission()) !== "granted") {
        setEstado(await leerEstado());
        return;
      }
      const registro = await navigator.serviceWorker.getRegistration();
      if (!registro) {
        setNota("Los avisos funcionan en la versión publicada de AlDía.");
        return;
      }
      const suscripcion = await registro.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: claveDeServidor(clave),
      });
      if (await guardarSuscripcion(suscripcion.toJSON(), dispositivo())) {
        setEstado("activo");
      } else {
        await suscripcion.unsubscribe();
        setNota("No pudimos activar los avisos.");
      }
    } catch {
      setNota("No pudimos activar los avisos.");
    } finally {
      setOcupado(false);
    }
  }

  async function desactivar() {
    setOcupado(true);
    setNota("");
    try {
      const registro = await navigator.serviceWorker.getRegistration();
      const suscripcion = await registro?.pushManager.getSubscription();
      if (suscripcion) {
        await borrarSuscripcion(suscripcion.endpoint);
        await suscripcion.unsubscribe();
      }
      setEstado("inactivo");
    } catch {
      setNota("No pudimos desactivar los avisos.");
    } finally {
      setOcupado(false);
    }
  }

  async function probar() {
    setOcupado(true);
    const entregados = await probarAvisos().catch(() => 0);
    setNota(entregados ? "Te enviamos un aviso de prueba." : "No pudimos enviar el aviso de prueba.");
    setOcupado(false);
  }

  return (
    <Stack spacing={1} sx={{ alignItems: "flex-start" }}>
      <Typography variant="body2" color="text.secondary">
        {clave ? MENSAJES[estado] : "Faltan las claves VAPID en el servidor."}
      </Typography>
      {clave && estado === "inactivo" && (
        <Button variant="contained" size="small" onClick={activar} disabled={ocupado}>
          Activar avisos
        </Button>
      )}
      {clave && estado === "activo" && (
        <Stack direction="row" spacing={1}>
          <Button variant="outlined" size="small" onClick={probar} disabled={ocupado}>
            Enviar aviso de prueba
          </Button>
          <Button size="small" onClick={desactivar} disabled={ocupado}>
            Desactivar
          </Button>
        </Stack>
      )}
      {nota && (
        <Typography variant="caption" role="status">
          {nota}
        </Typography>
      )}
    </Stack>
  );
}
