import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// In development, API + webhook calls go to the Node server on port 4000.
export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    host: true,
    allowedHosts: true, // lets ngrok / cloudflared URLs open the dev server
    proxy: {
      "/api": "http://localhost:4000",
      "/webhook": "http://localhost:4000",
      "/uploads": "http://localhost:4000",
    },
  },
});
