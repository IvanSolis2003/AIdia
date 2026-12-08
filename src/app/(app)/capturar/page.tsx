import { redirect } from "next/navigation";
import { FormularioCaptura } from "@/components/FormularioCaptura";
import { ListaCapturas } from "@/components/ListaCapturas";
import { Pantalla } from "@/components/Pantalla";
import { listarCapturas } from "@/lib/capturas";
import { usuarioActual } from "@/lib/sesion";

export default async function Capturar({ searchParams }: { searchParams: Promise<{ compartido?: string }> }) {
  const userId = await usuarioActual();
  if (!userId) redirect("/entrar");
  const { compartido } = await searchParams;
  const capturas = await listarCapturas(userId);

  return (
    <Pantalla titulo="Capturar" texto="Sube una foto o un PDF de hasta 10 MB, o pega un texto.">
      <FormularioCaptura userId={userId} compartido={Boolean(compartido)} />
      <ListaCapturas capturas={capturas} />
    </Pantalla>
  );
}
