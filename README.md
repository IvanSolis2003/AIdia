# AlDía

PWA instalable para capturar cuentas, avisos y garantías, revisar la fecha y el monto, y dejarlos en Google Calendar.

Estado: etapa 5 de 6 (avisos y preguntas).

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

## Compartir hacia AlDía

Con la app instalada en Android, AlDía aparece en el menú de compartir. En iPhone no está disponible: usa los botones de Capturar.

## Puente con n8n

Los flujos para importar, y cómo instalarlos, están en [`n8n/`](n8n/LEEME.md).

Las llamadas en ambos sentidos llevan dos cabeceras: `x-aldia-marca` (segundos desde 1970) y `x-aldia-firma` (HMAC-SHA256 en hexadecimal de `marca.cuerpo`). Se rechaza lo que tenga más de 5 minutos.

| Dirección | Contenido |
| --- | --- |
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

## Dependencias y por qué

| Paquete | Para qué |
| --- | --- |
| `next`, `react`, `react-dom` | Pantallas y API en una sola app |
| `@mui/material`, `@mui/material-nextjs`, `@emotion/*` | Componentes y estilos con renderizado en el servidor |
| `next-auth` (Auth.js v5, en beta) | Inicio de sesión con Google y sesión en cookie httpOnly |
| `prisma`, `@prisma/client`, `@prisma/adapter-neon` | Modelo de datos, migraciones y conexión a Neon |
| `@vercel/blob` | Archivos privados y subida directa desde el navegador |
| `zod` | Validar lo que devuelven n8n y la IA antes de guardarlo |
| `vitest` | Pruebas |
| `typescript`, `eslint`, `eslint-config-next`, `@types/*` | Tipos y revisión de código |
