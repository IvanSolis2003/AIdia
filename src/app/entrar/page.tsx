import { redirect } from "next/navigation";
import Alert from "@mui/material/Alert";
import Button from "@mui/material/Button";
import Container from "@mui/material/Container";
import Stack from "@mui/material/Stack";
import Typography from "@mui/material/Typography";
import { auth, signIn } from "@/auth";
import { CreditoIasmtech } from "@/components/CreditoIasmtech";

export default async function Entrar({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  const sesion = await auth();
  if (sesion?.user?.id) redirect("/");
  const { error } = await searchParams;

  async function entrarConGoogle() {
    "use server";
    await signIn("google", { redirectTo: "/" });
  }

  return (
    <Container maxWidth="xs" sx={{ minHeight: "100dvh", display: "flex", flexDirection: "column" }}>
      <Stack component="main" spacing={2} sx={{ flex: 1, justifyContent: "center", textAlign: "center" }}>
        <Typography variant="h4" component="h1" sx={{ fontWeight: 800 }}>
          AlDía
        </Typography>
        <Typography color="text.secondary">Captura cuentas, avisos y garantías, y déjalos en tu calendario.</Typography>
        {error && (
          <Alert severity="error">
            {error === "AccessDenied" ? "Esta cuenta no tiene acceso a AlDía." : "No pudimos iniciar tu sesión. Inténtalo otra vez."}
          </Alert>
        )}
        <form action={entrarConGoogle}>
          <Button type="submit" variant="contained" size="large" fullWidth>
            Entrar con Google
          </Button>
        </form>
      </Stack>
      <CreditoIasmtech />
    </Container>
  );
}
