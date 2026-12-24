# AlDía

PWA instalable para capturar cuentas, avisos y garantías, revisar la fecha y el monto, y dejarlos en Google Calendar.

Estado: etapa 6 de 6 (correos, evaluación y cierre). Falta probar todo con servicios reales.

Cómo se pensó y qué decisiones se tomaron: [caso de estudio](docs/caso-de-estudio.md).

Para ponerla en marcha con servicios reales: [guía de puesta en marcha](docs/puesta-en-marcha.md).

## Arquitectura

```mermaid
flowchart LR
  persona([Persona]) -->|foto, PDF, texto| app[AlDía: Next.js en Vercel]
  persona -->|reenvía un correo| buzon[Buzón de AlDía en Gmail]
  buzon --> n8nCorreo[n8n: Correo]
  n8nCorreo -->|firmado| app
  app -->|firmado| orq[n8n: Orquestador]
  orq --> ext[Extractor con Gemini]
  orq --> val[Validador]
  orq -->|resultado firmado| app
  app --> bd[(PostgreSQL en Neon)]
  app --> blob[(Vercel Blob privado)]
  app -->|evento| cal[Google Calendar]
  rec[n8n: Recordador, cada hora] -->|firmado| app
  app -->|push| persona
```

La app es la única que toca la base de datos: n8n y la IA solo reciben datos y devuelven JSON, que la app valida con Zod antes de guardar. Todo lo que cruza entre la app y n8n va firmado con HMAC. Nada se agenda solo sin confianza de 0,90 o más y sin duplicado; el resto queda propuesto hasta que la persona confirma.

## Requisitos

- Node.js 24
- Una base PostgreSQL en [Neon](https://neon.tech)
- Un cliente OAuth de Google Cloud
- Un almacén privado de Vercel Blob

## Variables de entorno

Copia `.env.example` a `.env.local` y completa:

| Variable | Qué es |
| --- | --- |
| `DATABASE_URL` | Cadena de conexión de Neon (usa una rama propia para desarrollo) |
| `AUTH_SECRET` | Secreto de la sesión; genera uno con `npx auth secret` |
| `AUTH_GOOGLE_ID` | ID del cliente OAuth |
| `AUTH_GOOGLE_SECRET` | Secreto del cliente OAuth |
| `ALLOWED_EMAILS` | Correos de Google que pueden entrar, separados por coma. Vacía, no entra nadie |
| `BLOB_READ_WRITE_TOKEN` | Token del almacén de Vercel Blob |
| `APP_URL` | Dirección pública de la app, para que n8n descargue los archivos |
| `N8N_WEBHOOK_URL` | Webhook de n8n. Vacía, las capturas quedan como recibidas |
| `N8N_SIGNING_SECRET` | Secreto compartido para firmar las llamadas; usa 32 bytes aleatorios o más |
| `VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` | Claves de los avisos push; genéralas con `node scripts/generar-vapid.mjs`. Vacías, no se envían avisos |
| `N8N_CONSULTOR_URL` | Webhook del flujo Consultor. Vacía, el cuadro «Pregúntale» no aparece |
| `CORREO_DE_ALDIA` | Dirección del buzón de AlDía, solo para mostrarla en Más. Vacía, Más avisa que el reenvío no está configurado |
| `GOOGLE_TOKEN_KEY` | Clave para cifrar los tokens de Google (AES-256-GCM): 32 bytes en base64, con `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Si la cambias, hay que reconectar Google |

## Google Cloud

1. Configura la pantalla de consentimiento en modo de prueba y agrégate como usuario de prueba.
2. Crea un cliente OAuth de tipo aplicación web.
3. Agrega como URI de redirección `http://localhost:3000/api/auth/callback/google` y la equivalente de cada dominio donde publiques.

El inicio de sesión pide solo perfil y correo.

### Google Calendar

1. En el mismo proyecto de Google Cloud, activa la API de Google Calendar.
2. En la pantalla de consentimiento, agrega el permiso `calendar.events` (calendario principal) y `calendar.app.created` (calendario propio de AlDía, que solo da acceso a los calendarios que crea la app).
3. Agrega como URI de redirección `http://localhost:3000/api/google/callback` y la equivalente de cada dominio.
4. En Más, elige **Conectar** con tu calendario principal o con uno propio de AlDía. La app pide solo el permiso de la opción elegida.

Mientras el proyecto de Google esté en modo de prueba, la conexión puede expirar a los 7 días: Más y Calendario avisan, los vencimientos se conservan y se agendan al reconectar. Desconectar borra los tokens y revoca el acceso; los eventos ya creados quedan en tu calendario.

## Vercel Blob

1. En el proyecto de Vercel, crea un almacén Blob con acceso **privado** (no se puede cambiar después).
2. Al conectarlo, marca la opción para agregar la variable del token de lectura y escritura.
3. Copia `BLOB_READ_WRITE_TOKEN` a `.env.local`.

El navegador sube el archivo directo al almacén, porque las funciones de Vercel no reciben más de 4,5 MB.

## Avisos

1. Genera las claves con `node scripts/generar-vapid.mjs` y copia las dos líneas a `.env.local` y a Vercel. Si las cambias, hay que volver a activar los avisos en cada dispositivo.
2. En Más, toca **Activar avisos**. El permiso se pide solo en ese momento. **Enviar aviso de prueba** confirma que llega.
3. En Más eliges la hora de los avisos, si quieres el de 3 días antes (el de 1 día siempre sale) y el resumen de los domingos. **Pausar todos los avisos** los detiene sin borrar los dispositivos.
4. Importa el flujo Recordador en n8n (ver `n8n/LEEME.md`): llama a la app cada hora y la app avisa a quien corresponda, una sola vez por aviso.

En iPhone, los avisos solo funcionan con AlDía instalada en la pantalla de inicio (iOS 16.4 o más). Las suscripciones que el servicio de push rechaza como caducadas se borran solas. La app solo acepta suscripciones de Chrome, Firefox, Safari y Edge.

## Correos

1. Crea una cuenta de Gmail solo para AlDía, distinta de la tuya, y pon su dirección en `CORREO_DE_ALDIA`. Importa el flujo Correo en n8n (ver `n8n/LEEME.md`) con las credenciales de ese buzón.
2. En Más, en **Correos inscritos**, agrega la dirección desde la que reenviarás (hasta 5).
3. Reenvía una cuenta o un aviso al buzón de AlDía. Queda como propuesta en Hoy, igual que una captura.

Qué hace el flujo con cada correo:

- Solo cuenta lo que viene de un remitente inscrito **y** que Gmail verificó (DMARC). El resto se descarta; si es una dirección inscrita sin verificar, queda en el registro de esa persona.
- A la app llegan el asunto, el cuerpo (hasta 20.000 caracteres) y un adjunto de imagen o PDF de hasta 3 MB. Pasan por el mismo proceso que una captura. El correo original se borra del buzón al terminar y no se guarda.
- Si la app no responde, el correo queda sin leer en el buzón y no se vuelve a procesar solo: revísalo a mano.

## Evaluación

`eval/casos.json` tiene 30 documentos de ejemplo, sin datos reales, con la fecha y el monto esperados. Para medir una versión del Extractor necesitas una clave de Gemini en `GEMINI_API_KEY` (en `.env.local`):

```bash
npm run eval
npm run eval -- --flujo ruta/a/otro-extractor.json
```

El script ejecuta el código de los nodos del flujo tal como está en n8n, cuenta fechas y montos correctos, y cuántas veces la fecha salió mal con confianza de 0,90 o más (esas serían las que se agendarían solas). Guarda el resultado en `eval/resultados/<versión>.json` y muestra una tabla comparando todas las versiones. Para comparar un prompt nuevo, copia el flujo, cambia el prompt y su `promptVersion`, y córrelo con `--flujo`. Sirve también para decidir si el umbral de 0,90 se queda o sube.

## Compartir hacia AlDía

Con la app instalada en Android, AlDía aparece en el menú de compartir. En iPhone no está disponible: usa los botones de Capturar.

## Puente con n8n

Los flujos para importar, y cómo instalarlos, están en [`n8n/`](n8n/LEEME.md).

Las llamadas en ambos sentidos llevan dos cabeceras: `x-aldia-marca` (segundos desde 1970) y `x-aldia-firma` (HMAC-SHA256 en hexadecimal de `marca.cuerpo`). Se rechaza lo que tenga más de 5 minutos.

| Dirección | Contenido |
| --- | --- |
| n8n → `POST /api/n8n/correo` | `remitente`, `asunto`, `texto`, `autenticado` y un `adjunto` opcional (`nombre`, `tipo`, `contenido` en base64). La app decide a quién pertenece según los correos inscritos |
| App → `N8N_WEBHOOK_URL` | `captureId`, `today`, `text`, `fileUrl` (enlace firmado) e `items` existentes |
| n8n → `POST /api/n8n/resultado` | El contrato de `src/lib/contrato.ts`, o `{ captureId, error }` |

Para probar sin n8n, define `APP_URL=http://localhost:3000`, `N8N_WEBHOOK_URL=http://localhost:5679/webhook/aldia-captura` y un secreto, y en otra terminal corre:

```bash
node --env-file=.env.local scripts/simulador-n8n.mjs
```

## Correr en local

```bash
npm install
npm run db:desplegar
npm run dev
```

El service worker se registra solo en producción: para probar la instalación y la página sin conexión usa `npm run build` y `npm start`. Fuera de Vercel, `npm start` necesita además `AUTH_TRUST_HOST=true` en `.env.local`.

## Comprobaciones

```bash
npm run lint
npm run tipos
npm test
npm run build
```

### Pruebas de extremo a extremo

Corren la app compilada en un navegador con tamaño de teléfono (Playwright), contra una base PostgreSQL local, un n8n simulado (`scripts/simulador-n8n.mjs`) y un Google Calendar falso (`e2e/google-falso.mjs`). Cubren: sin sesión se pide entrar y el crédito de iasmtech.com, captura → propuesta → confirmación → evento, agendado automático → deshacer → evento borrado, un documento repetido sin duplicar vencimiento ni evento, y correos (inscrito y verificado entra; sin verificar o de otra dirección se descarta).

Necesitan Docker. La sesión se simula con una cookie firmada con el secreto de prueba de `e2e/entorno.env`, que solo sirve para esta base local:

```bash
npm run e2e:base
npm run e2e:migrar
npm run build
npm run e2e
```

`e2e:base` levanta PostgreSQL y un proxy de WebSocket (`wsproxy`, de Neon) para que el mismo adaptador de Neon de producción funcione en local. La app solo lo usa si existe `DATABASE_WS_PROXY`, que nunca se define en producción. Con `GOOGLE_CALENDAR_API_URL` la app apunta a otro servidor de Calendar; sin ella usa el de Google. El CI las corre en un trabajo aparte.

## Dependencias y por qué

| Paquete | Para qué |
| --- | --- |
| `next`, `react`, `react-dom` | Pantallas y API en una sola app |
| `@mui/material`, `@mui/material-nextjs`, `@emotion/*` | Componentes y estilos con renderizado en el servidor |
| `next-auth` (Auth.js v5, en beta) | Inicio de sesión con Google y sesión en cookie httpOnly |
| `prisma`, `@prisma/client`, `@prisma/adapter-neon` | Modelo de datos, migraciones y conexión a Neon |
| `@vercel/blob` | Archivos privados y subida directa desde el navegador |
| `@neondatabase/serverless` | Controlador de Neon que usa el adaptador de Prisma. Ya se instalaba como dependencia del adaptador; se declara porque `src/lib/db.ts` y las pruebas de extremo a extremo lo importan |
| `zod` | Validar lo que devuelven n8n y la IA antes de guardarlo |
| `@playwright/test` | Pruebas de extremo a extremo en un navegador (solo desarrollo) |
| `vitest` | Pruebas |
| `typescript`, `eslint`, `eslint-config-next`, `@types/*` | Tipos y revisión de código |
