import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), babel({ presets: [reactCompilerPreset()] }), tailwindcss()],
  server: {
    port: 4174,
    proxy: {
      "/api": { target: process.env["LIBERTY_API"] ?? "http://127.0.0.1:4180", changeOrigin: true },
    },
  },
  preview: { port: 4174, strictPort: true },
});
