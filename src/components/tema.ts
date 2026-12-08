"use client";

import { createTheme } from "@mui/material/styles";

export const tema = createTheme({
  palette: {
    primary: { main: "#0F766E" },
    background: { default: "#F6F7F9" },
  },
  shape: { borderRadius: 12 },
  typography: {
    fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    h5: { fontWeight: 800 },
    button: { textTransform: "none", fontWeight: 600 },
  },
});
