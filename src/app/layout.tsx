import type { Metadata, Viewport } from "next";
import { ProveedorTema } from "@/components/ProveedorTema";
import { RegistroServiceWorker } from "@/components/RegistroServiceWorker";

export const metadata: Metadata = {
  title: "AlDía",
  description: "Captura cuentas, avisos y garantías, y déjalos en tu calendario.",
  applicationName: "AlDía",
  appleWebApp: { capable: true, title: "AlDía", statusBarStyle: "default" },
  icons: { icon: "/icons/icon-192.png", apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  themeColor: "#0F766E",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-CL">
      <body>
        <ProveedorTema>{children}</ProveedorTema>
        <RegistroServiceWorker />
      </body>
    </html>
  );
}
