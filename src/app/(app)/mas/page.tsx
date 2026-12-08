import { auth, signOut } from "@/auth";
import { BotonSalir } from "@/components/BotonSalir";
import { Pantalla } from "@/components/Pantalla";

export default async function Mas() {
  const sesion = await auth();

  async function salir() {
    "use server";
    await signOut({ redirectTo: "/entrar" });
  }

  return (
    <Pantalla titulo="Más" texto={`Sesión iniciada como ${sesion?.user?.email ?? ""}.`}>
      <BotonSalir salir={salir} />
    </Pantalla>
  );
}
