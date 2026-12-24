# Puesta en marcha

Esta guía lleva AlDía de cero a funcionando con servicios reales, en el orden en que cada paso necesita al anterior. Los secretos se escriben directo en Vercel, en n8n y en `.env.local`; nunca en el repositorio ni en un chat.

Tiempo estimado: 1 a 2 horas la primera vez.

## Orden

1. Neon (base de datos)
2. Google Cloud (inicio de sesión y Calendar)
3. Vercel (app y almacén de archivos)
4. Claves propias (firma, cifrado y avisos)
5. n8n (los flujos)
6. Prueba de humo
7. Opcional: correo y evaluación

Cada paso termina con una comprobación. Si falla, no sigas: busca la causa en [Si algo falla](#si-algo-falla).

## 1. Neon

1. Crea un proyecto en [Neon](https://neon.tech) y, en él, una rama para desarrollo distinta de la de producción.
2. Copia la cadena de conexión **directa** (sin `-pooler` en el nombre del servidor) de la rama de producción. Neon la recomienda para las migraciones.
3. Aplica las 3 migraciones (`inicial`, `agenda_automatica`, `avisos`) desde tu computador:

   ```bash
   # en .env.local
   DATABASE_URL=la cadena de conexión
   npm install
   npm run db:desplegar
   ```

**Comprobación:** el comando termina con «All migrations have been successfully applied» y en el panel de Neon aparecen las tablas `User`, `Capture`, `Extraction`, `Item`, `Reminder`, `PushSubscription`, `InboxSource`, `GoogleConnection` y `AuditLog`.

## 2. Google Cloud

Un solo proyecto sirve para el inicio de sesión y para Calendar.

1. Crea un proyecto y activa la **API de Google Calendar**.
2. En la pantalla de consentimiento, elige tipo externo y modo de prueba, y agrégate como usuario de prueba. Agrega los permisos `calendar.events` y `calendar.app.created`.
3. Crea un cliente OAuth de tipo **aplicación web** con estas dos URI de redirección (reemplaza el dominio por el tuyo cuando lo tengas; para probar en tu computador usa `http://localhost:3000`):
   - `https://TU_DOMINIO/api/auth/callback/google`
   - `https://TU_DOMINIO/api/google/callback`
4. Guarda el ID y el secreto del cliente: son `AUTH_GOOGLE_ID` y `AUTH_GOOGLE_SECRET`.

En modo de prueba, la conexión con Calendar puede expirar a los 7 días. AlDía lo avisa en Más y los vencimientos se conservan; basta reconectar.

**Comprobación:** las dos URI figuran en el cliente, la API de Calendar dice «Habilitada» y tu correo aparece como usuario de prueba.

## 3. Vercel

1. Importa el repositorio en Vercel y elige la rama `main` como producción.
2. En **Storage**, crea un almacén **Blob con acceso privado** (no se puede cambiar después) y conéctalo al proyecto; eso agrega `BLOB_READ_WRITE_TOKEN`.
3. Anota el dominio del proyecto: es el valor de `APP_URL`, sin barra final. Si usas el dominio de Vercel, vuelve al paso 2 y deja allí las URI con ese dominio.

**Comprobación:** el proyecto compila (el primer despliegue puede fallar por las variables que aún faltan; es normal).

## 4. Claves propias

Genera cada una en tu computador y pégala directo en Vercel:

| Variable | Cómo se genera |
| --- | --- |
| `AUTH_SECRET` | `npx auth secret` |
| `N8N_SIGNING_SECRET` | `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `GOOGLE_TOKEN_KEY` | `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` |
| `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` | `node scripts/generar-vapid.mjs` |

`GOOGLE_TOKEN_KEY` cifra los tokens de Google: si la cambias después, hay que reconectar Google. Las claves VAPID son de los avisos: si las cambias, hay que volver a activar los avisos en cada dispositivo.

Variables que completar en Vercel, en el entorno de producción:

| Variable | Valor |
| --- | --- |
| `DATABASE_URL` | La cadena de Neon (puede ser la de pooler en producción) |
| `AUTH_SECRET`, `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET` | Los de los pasos anteriores |
| `ALLOWED_EMAILS` | Tu correo de Google. Varios, separados por coma. Vacía, no entra nadie |
| `BLOB_READ_WRITE_TOKEN` | Ya viene del almacén |
| `APP_URL` | El dominio de la app, con `https://` y sin barra final |
| `N8N_SIGNING_SECRET`, `GOOGLE_TOKEN_KEY`, `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY` | Los que generaste |
| `N8N_WEBHOOK_URL`, `N8N_CONSULTOR_URL` | Se completan en el paso 5 |
| `CORREO_DE_ALDIA` | Solo si haces el paso 7 |

Después de cambiar variables, vuelve a desplegar.

**Comprobación:** entras a `APP_URL`, pulsas «Entrar con Google» y llegas a Hoy. Si tu correo no está en `ALLOWED_EMAILS`, la app responde «Esta cuenta no tiene acceso a AlDía», y eso también es correcto.

## 5. n8n

El detalle de cada flujo está en [`n8n/LEEME.md`](../n8n/LEEME.md). En orden:

1. Crea dos credenciales:
   - **Crypto**: en *Hmac Secret* pon el mismo valor de `N8N_SIGNING_SECRET`.
   - **Google Gemini(PaLM) Api**: tu clave de Gemini.
2. Importa el Extractor (`aldia-02`) y el Validador (`aldia-03`); copia el ID de cada uno desde su dirección.
3. Importa el Orquestador (`aldia-01`) y completa su nodo **Config**: `app_url` (el `APP_URL`), `wf_extractor`, `wf_validador` y el modelo. Elige las credenciales: Crypto en **Calcular firma** y **Firmar resultado**; Gemini en **Clasificar** y en **Leer con Gemini**.
4. Importa el Recordador (`aldia-04`): completa `app_url` y elige Crypto en **Firmar aviso**.
5. Importa el Consultor (`aldia-05`): Crypto en **Calcular firma** y Gemini en **Preguntar a Gemini**.
6. Publica los flujos.
7. Copia las direcciones de producción de los webhooks a Vercel y vuelve a desplegar:
   - `N8N_WEBHOOK_URL` = `https://TU_N8N/webhook/aldia-captura`
   - `N8N_CONSULTOR_URL` = `https://TU_N8N/webhook/aldia-consultor`

Los flujos no guardan ejecuciones, para que n8n no conserve tus documentos. Si necesitas depurar, actívalo un momento y vuelve a apagarlo. Revisa las condiciones de datos de Gemini antes de enviar documentos reales.

**Comprobación:** en n8n los flujos 01 a 05 figuran como activos.

## 6. Prueba de humo

Hazla en este orden; cada punto confirma una parte distinta.

1. **Entrar y capturar.** En Capturar, pega: `Cuenta de luz. Vence el 09/01/2027. Total a pagar $34.780`. En unos segundos debe aparecer en Hoy una propuesta con la fecha, el monto y la frase. Si la captura queda en «Recibida» o pasa a «Falló», mira [Si algo falla](#si-algo-falla).
2. **Archivo.** Sube una foto o un PDF de una cuenta real o de ejemplo. Debe llegar a Hoy igual que el texto.
3. **Confirmar y deshacer.** Confirma la propuesta. Después prueba «Mover un día» y «Descartar» en otra.
4. **Calendar.** En Más, conecta Google Calendar. Confirma un vencimiento y revisa que el evento exista en tu calendario. Confirma el mismo vencimiento otra vez y comprueba que no se duplica.
5. **Agendar automáticamente.** Actívalo en Más y pega una cuenta con fecha clara: debe agendarse sola y poder deshacerse desde Hoy.
6. **Avisos.** En Más, activa los avisos y pulsa «Enviar aviso de prueba». En iPhone solo funcionan con AlDía instalada en la pantalla de inicio (iOS 16.4 o más).
7. **Pregúntale.** En Hoy, pregunta «¿cuánto tengo que pagar esta semana?». Debe responder con tus datos.
8. **Instalar.** Instala la app en el celular y revisa que abra sin conexión la página de aviso.

Una etapa solo se da por lista cuando su punto pasó con servicios reales. Anota en la nota del proyecto en Obsidian cuáles pasaron y cuáles no.

## 7. Opcional: correo y evaluación

**Correo.** Sigue la sección «Correo» de [`n8n/LEEME.md`](../n8n/LEEME.md): un Gmail solo para AlDía, su credencial Gmail OAuth2 en n8n, el flujo `aldia-06` y la variable `CORREO_DE_ALDIA`. Después, en Más, inscribe la dirección desde la que reenviarás. Prueba reenviando una cuenta: debe aparecer como propuesta. Confirma además estos tres datos que solo un buzón real puede mostrar: el intervalo del trigger, que la primera cabecera `Authentication-Results` sea la de Gmail y el nombre del campo del adjunto.

**Evaluación.** Con una clave de Gemini en `GEMINI_API_KEY` dentro de `.env.local`, corre `npm run eval`. Te da el porcentaje de fechas y montos correctos y cuántas fechas malas salieron con confianza de 0,90 o más. Con eso decides si el umbral de agendado automático se queda en 0,90 o sube.

## Si algo falla

| Síntoma | Causa probable |
| --- | --- |
| Google dice «redirect_uri_mismatch» | Falta la URI exacta en el cliente OAuth, o `APP_URL` no coincide con el dominio |
| «Esta cuenta no tiene acceso a AlDía» al entrar | Tu correo no está en `ALLOWED_EMAILS`, o no es usuario de prueba en Google |
| La captura queda en «Recibida» | Falta `N8N_WEBHOOK_URL`, `APP_URL` o `N8N_SIGNING_SECRET` |
| La captura pasa a «Falló» | n8n no respondió (flujo sin publicar) o la firma no coincide: revisa que la credencial Crypto tenga el mismo secreto que `N8N_SIGNING_SECRET` |
| El Orquestador falla al descargar el archivo | `app_url` en su nodo Config no es exactamente `APP_URL` |
| No se puede subir un archivo | El almacén Blob no es privado, o falta `BLOB_READ_WRITE_TOKEN` |
| Calendar muestra «Expirado» | Es normal en modo de prueba tras 7 días: reconecta en Más |
| Más no muestra «Conectar» a Calendar o falla | Falta `GOOGLE_TOKEN_KEY` (32 bytes en base64) o `AUTH_GOOGLE_ID` |
| El botón de avisos no aparece o el aviso de prueba no llega | Faltan las claves VAPID, o en iPhone la app no está instalada |
| No aparece el cuadro «Pregúntale» | Falta `N8N_CONSULTOR_URL` |
| Los avisos no salen a la hora elegida | El Recordador no está publicado: corre cada hora y la app decide a quién avisar |
