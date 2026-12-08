import Box from "@mui/material/Box";
import Link from "@mui/material/Link";
import Typography from "@mui/material/Typography";

export function CreditoIasmtech() {
  return (
    <Typography component="footer" variant="caption" color="text.secondary" sx={{ display: "block", textAlign: "center", py: 2 }}>
      Desarrollado con{" "}
      <Box component="span" aria-label="amor" role="img" sx={{ color: "#E0245E" }}>
        ❤️
      </Box>{" "}
      por{" "}
      <Link href="https://iasmtech.com" target="_blank" rel="noopener noreferrer" color="inherit">
        iasmtech.com
      </Link>
    </Typography>
  );
}
