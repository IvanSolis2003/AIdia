import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Link from "@mui/material/Link";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { reintentarCalendario } from "@/app/(app)/acciones";
import { Pantalla } from "@/components/Pantalla";
import { TarjetaItem } from "@/components/TarjetaItem";
import { reintentarPendientes } from "@/lib/calendario";
import { conexionDe } from "@/lib/google";
import { listarConfirmados } from "@/lib/pendientes";
import { usuarioActual } from "@/lib/sesion";

export default async function Calendario() {
  const userId = await usuarioActual();
  if (!userId) redirect("/entrar");
  const [items, conexion] = await Promise.all([listarConfirmados(userId), conexionDe(userId)]);
  after(() => reintentarPendientes(userId));
  const hayPendientes = items.some((item) => item.syncState === "pendiente");

  return (
    <Pantalla
      titulo="Calendario"
      texto={items.length ? "Tus vencimientos confirmados, por fecha." : "Aún no has confirmado ningún vencimiento."}
    >
      {conexion?.status === "expirado" && (
        <Alert severity="warning">
          La conexión con Google expiró. Tus vencimientos siguen aquí; reconecta desde{" "}
          <Link href="/mas">Más</Link>.
        </Alert>
      )}
      {hayPendientes && conexion?.status === "conectado" && (
        <Alert
          severity="info"
          action={
            <form action={reintentarCalendario}>
              <Button type="submit" color="inherit" size="small">
                Reintentar
              </Button>
            </form>
          }
        >
          Hay vencimientos que Google todavía no recibió.
        </Alert>
      )}
      {items.map((item) => (
        <TarjetaItem key={item.id} item={item} />
      ))}
    </Pantalla>
  );
}
