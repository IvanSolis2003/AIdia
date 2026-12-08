# Flujos de n8n

| Archivo | Qué hace |
| --- | --- |
| `aldia-01-orquestador.json` | Recibe el aviso de la app, clasifica y devuelve el resultado firmado |
| `aldia-02-extractor.json` | Lee título, fecha, monto, categoría, confianza y evidencia |
| `aldia-03-validador.json` | Marca duplicados y fechas dudosas |

Hechos para n8n 2.44. Las pruebas del repositorio ejecutan el código de sus nodos, pero todavía no se han importado en un n8n real.

## Instalación

1. Crea dos credenciales en n8n:
   - **Crypto**: en *Hmac Secret*, el mismo valor de `N8N_SIGNING_SECRET` de la app.
   - **Google Gemini(PaLM) Api**: tu clave de Gemini.
2. Importa primero el Extractor y el Validador, y copia el ID de cada uno desde su dirección.
3. Importa el Orquestador y completa su nodo **Config**: `app_url`, `modelo`, `wf_extractor` y `wf_validador`.
4. Elige las credenciales: Crypto en **Calcular firma** y **Firmar resultado**; Gemini en **Clasificar** y en **Leer con Gemini**.
5. Publica los tres flujos.
6. En la app, define `N8N_WEBHOOK_URL` con la dirección de producción del webhook (`https://TU_N8N/webhook/aldia-captura`).

## Privacidad

Los tres flujos tienen desactivado el guardado de ejecuciones, para que n8n no conserve documentos. Para depurar un problema puedes activarlo un momento y volver a apagarlo.

Revisa las condiciones de datos de Gemini antes de enviar documentos reales.

## Prueba

Pega en Capturar: `Cuenta de luz. Vence el 09/01/2027. Total a pagar $34.780`. En Hoy debe aparecer la propuesta con la fecha, el monto y la frase.
