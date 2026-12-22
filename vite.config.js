import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// `npm run dev` forwards /api to a local copy of the Python function on :8765
export default defineConfig({
  plugins: [react()],
  server: { proxy: { "/api": "http://127.0.0.1:8765" } },
  preview: { proxy: { "/api": "http://127.0.0.1:8765" } },
});
