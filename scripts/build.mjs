import { build } from "esbuild";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

await build({
  entryPoints: [path.join(root, "client/main.js")],
  bundle: true,
  format: "iife",
  platform: "browser",
  target: ["es2020"],
  outfile: path.join(root, "public/vendor/app.js"),
  minify: process.env.NO_MINIFY !== "1",
  sourcemap: process.env.NO_MINIFY === "1" ? "inline" : false,
  legalComments: "none",
  logLevel: "info",
});

console.log("Built public/vendor/app.js");