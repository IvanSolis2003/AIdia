# AlDía

PWA instalable para capturar cuentas, avisos y garantías, revisar la fecha y el monto, y dejarlos en Google Calendar.

Estado: etapa 1 de 6 (base de la PWA).

## Requisitos

- Node.js 24
- Una base PostgreSQL en [Neon](https://neon.tech)
- Un cliente OAuth de Google Cloud

## Variables de entorno

Copia `.env.example` a `.env.local` y completa:

| Variable | Qué es |
| --- | --- |
| `DATABASE_URL` | Cadena de conexión de Neon (usa una rama propia para desarrollo) |
| `AUTH_SECRET` | Secreto de la sesión; genera uno con `npx auth secret` |
| `AUTH_GOOGLE_ID` | ID del cliente OAuth |
| `AUTH_GOOGLE_SECRET` | Secreto del cliente OAuth |
| `ALLOWED_EMAILS` | Correos de Google que pueden entrar, separados por coma. Vacía, no entra nadie |

## Google Cloud

1. Configura la pantalla de consentimiento en modo de prueba y agrégate como usuario de prueba.
2. Crea un cliente OAuth de tipo aplicación web.
3. Agrega como URI de redirección `http://localhost:3000/api/auth/callback/google` y la equivalente de cada dominio donde publiques.

La app pide solo perfil y correo.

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
| `vitest` | Pruebas |
| `typescript`, `eslint`, `eslint-config-next`, `@types/*` | Tipos y revisión de código |
