# Flujos de n8n

| Archivo | Qué hace |
| --- | --- |
| `aldia-01-orquestador.json` | Recibe el aviso de la app, clasifica y devuelve el resultado firmado |
| `aldia-02-extractor.json` | Lee título, fecha, monto, categoría, confianza y evidencia |
| `aldia-03-validador.json` | Marca duplicados y fechas dudosas |
| `aldia-04-recordador.json` | Cada hora le pide a la app que revise qué avisar |
| `aldia-05-consultor.json` | Responde preguntas con los datos que la app le envía |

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

### Recordador y Consultor

1. Importa `aldia-04-recordador.json`, completa su nodo **Config** (`app_url`) y elige la credencial Crypto en **Firmar aviso**. Publícalo: corre cada hora y la app decide qué avisar, a la hora que cada persona eligió. Cada aviso sale una sola vez.
2. Importa `aldia-05-consultor.json`, elige Crypto en **Calcular firma** y Gemini en **Preguntar a Gemini**, y publícalo.
3. En la app, define `N8N_CONSULTOR_URL` con la dirección de producción de su webhook (`https://TU_N8N/webhook/aldia-consultor`). Sin esa variable, el cuadro «Pregúntale» no aparece.

El Consultor solo recibe los vencimientos de la semana y lo que hay por pagar, y solo responde texto: no usa herramientas, no llama a la app y no puede escribir nada.

## Privacidad

Los cinco flujos tienen desactivado el guardado de ejecuciones, para que n8n no conserve documentos ni preguntas. Para depurar un problema puedes activarlo un momento y volver a apagarlo.

Revisa las condiciones de datos de Gemini antes de enviar documentos reales. El Consultor le envía a Gemini los títulos, fechas y montos de lo que vence.

## Prueba

Pega en Capturar: `Cuenta de luz. Vence el 09/01/2027. Total a pagar $34.780`. En Hoy debe aparecer la propuesta con la fecha, el monto y la frase.
