import { expect, test, type Page } from "@playwright/test";
import {
  CORREO,
  accionesRegistradas,
  contar,
  enDias,
  enviarCorreo,
  eventosDeGoogle,
  inscribirCorreo,
  iniciarSesion,
  nuevoUsuario,
  origenDeCaptura,
} from "./apoyo";

const tarjeta = (pagina: Page, titulo: string) => pagina.getByRole("article").filter({ hasText: titulo });

async function capturar(pagina: Page, texto: string) {
  await pagina.goto("/capturar");
  await pagina.getByLabel("Pega un texto").fill(texto);
  await pagina.getByRole("button", { name: "Guardar texto" }).click();
  await expect(pagina.getByLabel("Pega un texto")).toHaveValue("");
}

async function esperarTarjeta(pagina: Page, titulo: string) {
  await expect(async () => {
    await pagina.goto("/");
    await expect(tarjeta(pagina, titulo)).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 30_000 });
}

test("sin sesión se pide entrar y toda pantalla lleva el crédito de iasmtech.com", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/entrar/);
  await expect(page.getByRole("button", { name: "Entrar con Google" })).toBeVisible();
  await expect(page.getByText("iasmtech.com")).toBeVisible();
});

test("una captura llega como propuesta y al confirmarla queda en el calendario", async ({ page, context }) => {
  const usuario = await nuevoUsuario({ calendario: true });
  await iniciarSesion(context, usuario.id);
  const vence = enDias(10);

  await capturar(page, `Cuenta de luz\nVence el ${vence.chileno}. Total a pagar $34.780`);
  await esperarTarjeta(page, "Cuenta de luz");
  await expect(tarjeta(page, "Cuenta de luz")).toContainText("$34.780");
  expect(await eventosDeGoogle()).toHaveLength(0);

  await page.getByRole("button", { name: "Confirmar: Cuenta de luz" }).click();
  await expect(page.getByRole("button", { name: "Confirmar: Cuenta de luz" })).toHaveCount(0);

  await page.goto("/calendario");
  await expect(tarjeta(page, "Cuenta de luz").getByText("En tu calendario")).toBeVisible();
  const eventos = await eventosDeGoogle();
  expect(eventos).toHaveLength(1);
  expect(eventos[0]).toMatchObject({ summary: "Cuenta de luz", start: { date: vence.iso } });
});

test("lo seguro se agenda solo y se puede deshacer", async ({ page, context }) => {
  const usuario = await nuevoUsuario({ agendaAutomatica: true, calendario: true });
  await iniciarSesion(context, usuario.id);

  await capturar(page, `Cuenta de gas\nVence el ${enDias(12).chileno}. Total a pagar $27.990`);
  await esperarTarjeta(page, "Cuenta de gas");
  await expect(page.getByRole("heading", { name: "Agendado automáticamente" })).toBeVisible();
  expect(await eventosDeGoogle()).toHaveLength(1);

  await page.getByRole("button", { name: "Deshacer: Cuenta de gas" }).click();
  await expect(page.getByRole("button", { name: "Confirmar: Cuenta de gas" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Agendado automáticamente" })).toHaveCount(0);
  expect(await eventosDeGoogle()).toHaveLength(0);
  expect(await accionesRegistradas(usuario.id)).toEqual(expect.arrayContaining(["confirmar_auto", "crear_evento", "deshacer", "borrar_evento"]));
});

test("un documento repetido no crea un segundo vencimiento ni un segundo evento", async ({ page, context }) => {
  const usuario = await nuevoUsuario({ agendaAutomatica: true, calendario: true });
  await iniciarSesion(context, usuario.id);
  const texto = `Cuenta de agua\nVence el ${enDias(8).chileno}. Total a pagar $18.450`;

  await capturar(page, texto);
  await esperarTarjeta(page, "Cuenta de agua");
  await capturar(page, `${texto}\nCopia reenviada`);
  await expect(async () => {
    expect(await contar("Capture", usuario.id, "procesada")).toBe(2);
  }).toPass({ timeout: 30_000 });

  await page.goto("/");
  await expect(tarjeta(page, "Cuenta de agua")).toHaveCount(1);
  expect(await contar("Item", usuario.id)).toBe(1);
  expect(await eventosDeGoogle()).toHaveLength(1);
});

test("un correo de una dirección inscrita y verificada llega como propuesta", async ({ page, context, request }) => {
  const usuario = await nuevoUsuario();
  await iniciarSesion(context, usuario.id);
  await inscribirCorreo(usuario.id, CORREO);
  const correo = { remitente: CORREO, asunto: "Cuenta de internet", texto: `Vence el ${enDias(9).chileno}. Total $19.990`, autenticado: true };

  const sinVerificar = await enviarCorreo({ ...correo, autenticado: false });
  expect(await sinVerificar.json()).toEqual({ estado: "descartado", capturas: 0 });
  const desconocido = await enviarCorreo({ ...correo, remitente: "otra@example.com" });
  expect(await desconocido.json()).toEqual({ estado: "descartado", capturas: 0 });
  expect(await contar("Capture", usuario.id)).toBe(0);

  const aceptado = await enviarCorreo(correo);
  expect(await aceptado.json()).toEqual({ estado: "recibido", capturas: 1 });
  await esperarTarjeta(page, "Cuenta de internet");
  expect(await origenDeCaptura(usuario.id)).toBe("correo");

  const sinFirma = await request.post("/api/n8n/correo", { data: correo });
  expect(sinFirma.status()).toBe(401);
});
