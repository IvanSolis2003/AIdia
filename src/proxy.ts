export { auth as proxy } from "@/auth";

export const config = {
  matcher: ["/((?!api/auth|api/n8n/|_next/static|_next/image|icons/|apple-touch-icon.png|favicon.ico|manifest.webmanifest|sw.js|sin-conexion.html).*)"],
};
