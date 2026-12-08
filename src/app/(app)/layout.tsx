import { redirect } from "next/navigation";
import Container from "@mui/material/Container";
import { auth } from "@/auth";
import { BarraInferior } from "@/components/BarraInferior";
import { CreditoIasmtech } from "@/components/CreditoIasmtech";

export default async function LayoutApp({ children }: Readonly<{ children: React.ReactNode }>) {
  const sesion = await auth();
  if (!sesion?.user?.id) redirect("/entrar");

  return (
    <>
      <Container component="main" maxWidth="sm" sx={{ pt: 3, pb: 12 }}>
        {children}
        <CreditoIasmtech />
      </Container>
      <BarraInferior />
    </>
  );
}
