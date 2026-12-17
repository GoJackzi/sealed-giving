// Bundle the live frontend (viem + @fhevm/sdk, code-split so the FHE WASM
// loads lazily) into frontend/app.js + frontend/chunk-*.js for static
// Netlify hosting. Run: node scripts/build-frontend.mjs
import { build } from "esbuild";
import { readdirSync, rmSync } from "fs";

// Remove stale bundle outputs first (hashed chunk names change per build).
for (const f of readdirSync("frontend")) {
  if (/^chunk-.*\.js$/.test(f) || f === "app.bundle.js") rmSync("frontend/" + f);
}

await build({
  entryPoints: { app: "frontend/src/main.js" },
  bundle: true,
  splitting: true,
  minify: true,
  format: "esm",
  platform: "browser",
  target: ["es2022"],
  outdir: "frontend",
  chunkNames: "chunk-[hash]",
  external: ["node:*"],
  define: { "process.env.NODE_ENV": '"production"', global: "globalThis" },
  logLevel: "info",
});
console.log("built frontend/app.js (+ lazy FHE chunk)");
