import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// The server renders build/index.pug at /configure and serves build/ at
// /configure/build, so built asset URLs are relative to the site root.
export default defineConfig({
  experimental: {
    renderBuiltUrl(filename, { hostType }) {
      return hostType === "html"
        ? `configure/build/${filename}`
        : { relative: true };
    },
  },
  plugins: [react()],
  // Source files keep JSX in .js files
  esbuild: {
    loader: "jsx",
    include: /src\/.*\.js$/,
    exclude: [],
  },
  optimizeDeps: {
    esbuildOptions: {
      loader: { ".js": "jsx" },
    },
  },
  build: {
    outDir: "build",
    sourcemap: process.env.GENERATE_SOURCEMAP === "true",
    chunkSizeWarningLimit: 5000,
  },
});
