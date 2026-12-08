"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import BottomNavigation from "@mui/material/BottomNavigation";
import BottomNavigationAction from "@mui/material/BottomNavigationAction";
import Paper from "@mui/material/Paper";

function Icono({ children }: { children: React.ReactNode }) {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      {children}
    </svg>
  );
}

const PESTANAS = [
  {
    href: "/",
    etiqueta: "Hoy",
    icono: <Icono><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.5 2.5L16 9.5" /></Icono>,
  },
  {
    href: "/capturar",
    etiqueta: "Capturar",
    icono: <Icono><path d="M4 8h3l1.5-2.5h7L17 8h3v11H4z" /><circle cx="12" cy="13" r="3.2" /></Icono>,
  },
  {
    href: "/calendario",
    etiqueta: "Calendario",
    icono: <Icono><rect x="3.5" y="5" width="17" height="15" rx="2" /><path d="M3.5 10h17M8 3v4M16 3v4" /></Icono>,
  },
  {
    href: "/mas",
    etiqueta: "Más",
    icono: <Icono><path d="M5 7h14M5 12h14M5 17h14" /></Icono>,
  },
];

export function BarraInferior() {
  const ruta = usePathname();

  return (
    <Paper component="nav" square elevation={8} sx={{ position: "fixed", insetInline: 0, bottom: 0, pb: "env(safe-area-inset-bottom)" }}>
      <BottomNavigation showLabels value={ruta}>
        {PESTANAS.map((pestana) => (
          <BottomNavigationAction
            key={pestana.href}
            component={Link}
            href={pestana.href}
            value={pestana.href}
            label={pestana.etiqueta}
            icon={pestana.icono}
          />
        ))}
      </BottomNavigation>
    </Paper>
  );
}
