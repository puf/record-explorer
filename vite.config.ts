import { fileURLToPath } from "node:url";
import tailwindcss from "tailwindcss";
import { defineConfig } from "vite";

export default defineConfig({
  root: fileURLToPath(new URL("./frontend/", import.meta.url)),
  build: {
    outDir: fileURLToPath(new URL("./dist/", import.meta.url)),
    emptyOutDir: true,
  },
  css: {
    postcss: {
      plugins: [tailwindcss({ content: ["./frontend/**/*.{html,ts,tsx}"] })],
    },
  },
});
