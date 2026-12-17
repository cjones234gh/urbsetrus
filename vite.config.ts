import { defineConfig } from "vite";

// base "./" so the built app can be opened from any path (file:// or a subdir).
export default defineConfig({
  base: "./",
  build: {
    target: "es2022",
    outDir: "dist",
  },
  server: {
    host: true,
  },
});
