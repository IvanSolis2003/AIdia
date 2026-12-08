import type { MetadataRoute } from "next";
import { TIPOS_PERMITIDOS } from "@/lib/archivos";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "AlDía",
    short_name: "AlDía",
    description: "Captura cuentas, avisos y garantías, y déjalos en tu calendario.",
    lang: "es-CL",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#F6F7F9",
    theme_color: "#0F766E",
    share_target: {
      action: "/capturar/compartir",
      method: "post",
      enctype: "multipart/form-data",
      params: {
        title: "title",
        text: "text",
        url: "url",
        files: [{ name: "archivo", accept: TIPOS_PERMITIDOS }],
      },
    },
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
