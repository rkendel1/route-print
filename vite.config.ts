// The web app (the default target): the screens in native/, on react-native-web. iOS and Android are built from the same
// screens by `feltkit build ios|android`, which does not use this file.
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const web = (file: string) => new URL(`./src/web/${file}`, import.meta.url).pathname;
const extensions = [".web.tsx", ".web.ts", ".web.jsx", ".web.js", ".mjs", ".js", ".mts", ".ts", ".jsx", ".tsx", ".json"];

export default defineConfig({
  plugins: [react()],
  define: { global: "globalThis", __DEV__: "false" },
  resolve: {
    extensions,
    alias: [
      { find: /^react-native$/, replacement: web("react-native.ts") },
      { find: /^expo-file-system$/, replacement: web("expo-file-system.ts") },
      { find: /^expo-document-picker$/, replacement: web("expo-document-picker.ts") },
      { find: /^expo-sharing$/, replacement: web("expo-sharing.ts") },
      { find: "@react-native/assets-registry/registry", replacement: web("assets-registry.ts") },
    ],
  },
  optimizeDeps: { rolldownOptions: { resolve: { extensions } } },
});
