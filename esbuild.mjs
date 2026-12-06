import * as esbuild from "esbuild";

const watch = process.argv.includes("--watch");

/** @type {import("esbuild").BuildOptions} */
const extensionConfig = {
  entryPoints: ["src/extension.ts"],
  outfile: "dist/extension.js",
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  sourcemap: true,
  external: ["vscode"],
  minify: !watch,
};

/** @type {import("esbuild").BuildOptions} */
const uninstallConfig = {
  entryPoints: ["src/patcher/uninstall.ts"],
  outfile: "dist/uninstall.js",
  bundle: true,
  platform: "node",
  target: "node20",
  format: "cjs",
  sourcemap: false,
  external: [],
  minify: true,
};

if (watch) {
  const [extCtx, uninstallCtx] = await Promise.all([
    esbuild.context(extensionConfig),
    esbuild.context(uninstallConfig),
  ]);
  await Promise.all([extCtx.watch(), uninstallCtx.watch()]);
  console.log("[esbuild] Watching extension & uninstall bundles...");
} else {
  await Promise.all([
    esbuild.build(extensionConfig),
    esbuild.build(uninstallConfig),
  ]);
  console.log("[esbuild] Built dist/extension.js and dist/uninstall.js");
}
