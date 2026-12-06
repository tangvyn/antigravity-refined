import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import * as esbuild from "esbuild";

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, "..");

function loadTs(relPath) {
  const abs = path.resolve(ROOT, relPath);
  const res = esbuild.buildSync({
    entryPoints: [abs],
    bundle: true,
    platform: "node",
    target: "node20",
    format: "cjs",
    write: false,
  });
  const mod = { exports: {} };
  const fn = new Function(
    "exports",
    "require",
    "module",
    "__filename",
    "__dirname",
    res.outputFiles[0].text
  );
  fn(mod.exports, require, mod, abs, path.dirname(abs));
  return mod.exports;
}

const antigravity = loadTs("src/patcher/antigravity.ts");
const manifestPatch = loadTs("src/patcher/manifestPatch.ts");
const hostPatch = loadTs("src/patcher/hostPatch.ts");
const backup = loadTs("src/patcher/backup.ts");
const engine = loadTs("src/patcher/engine.ts");

function makeSyntheticHost() {
  return (
    `const cfg={prefix:"antigravity",viewId:"antigravity.panel",viewLocation:"sidebar"};\n` +
    `lO.CommentsManager=class{constructor(a,b={}){this.api=a;}};\n` +
    `const html=\`<iframe id="jetski-frame" src="\${c}" style="width:100%"></iframe>\`;\n`
  );
}

function makeSyntheticManifest() {
  return {
    name: "google-antigravity",
    version: "1.14.0",
    main: "./extension.js",
    contributes: {
      views: {
        "antigravity-sidebar": [{ id: "antigravity.panel", name: "Antigravity" }],
      },
      viewsContainers: {
        activitybar: [{ id: "antigravity-sidebar", title: "Antigravity", icon: "img/logo.svg" }],
      },
    },
  };
}

function resolveRealInstallDir() {
  if (process.env.ANTIGRAVITY_TEST_DIR && fs.existsSync(process.env.ANTIGRAVITY_TEST_DIR)) {
    return process.env.ANTIGRAVITY_TEST_DIR;
  }
  const defaultExtensionsRoot = path.join(os.homedir(), ".vscode", "extensions");
  const installs = antigravity.findInstalls([defaultExtensionsRoot]);
  return installs[0]?.dir;
}

test("manifestPatch moves container to secondarySidebar and restores byte-identically", () => {
  const original = JSON.stringify(makeSyntheticManifest(), null, "\t");
  const obj = JSON.parse(original);

  assert.equal(manifestPatch.manifestState(obj), "off");
  assert.equal(manifestPatch.setManifest(obj, true), true);
  assert.equal(manifestPatch.manifestState(obj), "on");
  assert.equal(obj.contributes.viewsContainers.activitybar.length, 0);
  assert.equal(obj.contributes.viewsContainers.secondarySidebar[0].id, "antigravity-sidebar");
  assert.deepEqual(obj.contributes.viewsContainers.secondarySidebar[0].antigravityRefined, {
    movedFrom: "activitybar",
    index: 0,
  });

  // Idempotent second call
  assert.equal(manifestPatch.setManifest(obj, true), false);

  // Restore
  assert.equal(manifestPatch.setManifest(obj, false), true);
  assert.equal(manifestPatch.manifestState(obj), "off");
  assert.equal(manifestPatch.serializeManifest(obj, original), original);
});

test("ensureCleanBackup strips existing ar: markers before writing SHA-256 baseline", () => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ar-backup-test-"));
  const installDir = path.join(tmpRoot, "install");
  const backupRoot = path.join(tmpRoot, "backups");
  fs.mkdirSync(installDir, { recursive: true });

  const cleanPkgRaw = JSON.stringify(makeSyntheticManifest(), null, "\t");
  const cleanHostRaw = makeSyntheticHost();

  try {
    // Write clean files first, then patch them before calling ensureCleanBackup
    fs.writeFileSync(path.join(installDir, "package.json"), cleanPkgRaw, "utf8");
    fs.writeFileSync(path.join(installDir, "extension.js"), cleanHostRaw, "latin1");

    engine.reconcileInstall(installDir, "1.14.0", {
      sideBar: true,
      apiHook: true,
      frameHold: true,
      uiStyle: true,
    });

    backup.ensureCleanBackup(backupRoot, installDir, "1.14.0");
    assert.equal(
      backup.verifyBackupAgainstClean(backupRoot, "1.14.0", cleanPkgRaw, {
        fileName: "extension.js",
        content: cleanHostRaw,
      }),
      true
    );
  } finally {
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
});

test("hostPatch applies all 4 patches, stays idempotent, and restores byte-identically", () => {
  const clean = makeSyntheticHost();
  const wanted = { sideBar: true, apiHook: true, frameHold: true, uiStyle: true };

  const patched = hostPatch.applyHostPatches(clean, wanted);
  assert.deepEqual(patched.states, {
    sideBarHost: "on",
    apiHook: "on",
    frameHold: "on",
    uiStyle: "on",
  });
  assert.deepEqual(patched.degraded, []);

  // Ensure injected HTML/JS contains no template-breaking backticks or ${
  const injectedHoldAndUi = patched.code.slice(
    patched.code.indexOf("<!--ar:hold-->"),
    patched.code.indexOf("<!--ar:uiEnd-->") + "<!--ar:uiEnd-->".length
  );
  assert.equal(injectedHoldAndUi.includes("`"), false);
  assert.equal(injectedHoldAndUi.includes("${"), false);
  assert.equal(injectedHoldAndUi.includes("\\"), false);

  // Idempotent second pass
  const second = hostPatch.applyHostPatches(patched.code, wanted);
  assert.equal(second.code, patched.code);

  // Restore to clean native
  assert.equal(hostPatch.stripHostToNative(patched.code), clean);
});

test("hostPatch degrades gracefully per anchor without breaking native code", () => {
  const partialHost =
    `const cfg={prefix:"antigravity",viewId:"antigravity.panel",viewLocation:"sidebar"};\n` +
    `// CommentsManager removed in hypothetical future build\n` +
    `<iframe id="jetski-frame"></iframe>\n`;

  const res = hostPatch.applyHostPatches(partialHost, {
    sideBar: true,
    apiHook: true,
    frameHold: true,
    uiStyle: true,
  });

  assert.equal(res.states.sideBarHost, "on");
  assert.equal(res.states.apiHook, "incompatible");
  assert.equal(res.states.frameHold, "on");
  assert.equal(res.states.uiStyle, "on");
  assert.deepEqual(res.degraded, ["apiHook"]);
  assert.equal(hostPatch.stripHostToNative(res.code), partialHost);
});

test("UI style script leaves transform unset by default and clamps scaling to [0.85, 1.15]", () => {
  const clean = makeSyntheticHost();
  const res = hostPatch.applyHostPatches(clean, {
    sideBar: false,
    apiHook: false,
    frameHold: false,
    uiStyle: true,
  });
  const start = res.code.indexOf("<script>", res.code.indexOf("<!--ar:ui-->"));
  const end = res.code.indexOf("</script>", start);
  const scriptBody = res.code.slice(start + "<script>".length, end);

  let messageHandler = null;
  const styleEl = { textContent: "" };
  const props = new Map();
  const frameProps = new Map();
  const frameEl = {
    offsetWidth: 360,
    offsetHeight: 700,
    style: { setProperty: (k, v) => frameProps.set(k, v) },
  };
  const rootStyle = {
    getPropertyValue: (k) => props.get(k) ?? "",
    setProperty: (k, v) => props.set(k, v),
    removeProperty: (k) => props.delete(k),
  };

  const sandboxFn = new Function(
    "document",
    "window",
    "matchMedia",
    "requestAnimationFrame",
    scriptBody
  );
  sandboxFn(
    {
      documentElement: { style: rootStyle },
      getElementById: (id) =>
        id === "antigravity-refined-ui" ? styleEl : id === "jetski-frame" ? frameEl : null,
    },
    {
      addEventListener: (ev, fn) => {
        if (ev === "message") messageHandler = fn;
      },
    },
    () => ({ matches: false }),
    (cb) => cb()
  );

  assert.ok(messageHandler);

  // Default: compactMode=false, fontSize=0 -> NO transform
  messageHandler({
    data: {
      type: "antigravityRefined:uiConfig",
      config: { compactMode: false, fontSize: 0, codeFontSize: 0, lineHeight: 0 },
    },
  });
  assert.equal(styleEl.textContent.includes("transform"), false);

  // Compact mode enabled -> clamped scale 0.9 with transform-origin: 0 0
  messageHandler({
    data: {
      type: "antigravityRefined:uiConfig",
      config: { compactMode: true, fontSize: 0, codeFontSize: 12, lineHeight: 1.4 },
    },
  });
  assert.ok(styleEl.textContent.includes("transform:scale(0.9);transform-origin:0 0;"));
  assert.ok(styleEl.textContent.includes("--ar-code-font-size:12px;"));
  assert.ok(styleEl.textContent.includes("--ar-line-height:1.4;"));

  // Extreme small fontSize=6 -> clamped at 0.85
  messageHandler({
    data: {
      type: "antigravityRefined:uiConfig",
      config: { compactMode: true, fontSize: 6, codeFontSize: 0, lineHeight: 0 },
    },
  });
  assert.ok(styleEl.textContent.includes("transform:scale(0.85);"));

  // Extreme large fontSize=24 -> clamped at 1.15
  messageHandler({
    data: {
      type: "antigravityRefined:uiConfig",
      config: { compactMode: false, fontSize: 24, codeFontSize: 0, lineHeight: 0 },
    },
  });
  assert.ok(styleEl.textContent.includes("transform:scale(1.15);"));
});

test("dist/uninstall.js bundle has zero vscode imports", () => {
  const uninstallPath = path.resolve(ROOT, "dist/uninstall.js");
  assert.equal(fs.existsSync(uninstallPath), true);
  const code = fs.readFileSync(uninstallPath, "utf8");
  assert.equal(/require\(["']vscode["']\)/.test(code), false);
});

const realInstallDir = resolveRealInstallDir();

test(
  "Real google.google-antigravity read-only temp dry-run: clean baseline -> patch -> idempotent -> 100% byte-level restore",
  { skip: !realInstallDir },
  () => {
    const realPkgPath = path.join(realInstallDir, "package.json");
    const realExtPath = path.join(realInstallDir, "extension.js");

    const beforePkgStat = fs.statSync(realPkgPath);
    const beforeExtStat = fs.statSync(realExtPath);

    // Strictly READ-ONLY reads from disk
    const diskPkgRaw = fs.readFileSync(realPkgPath, "utf8");
    const diskExtRaw = fs.readFileSync(realExtPath, "latin1");
    const version = JSON.parse(diskPkgRaw).version ?? "1.14.0";

    // Compute clean native baseline in memory
    const cleanPkgObj = JSON.parse(diskPkgRaw);
    manifestPatch.stripManifestToNative(cleanPkgObj);
    const cleanPkgRaw = manifestPatch.serializeManifest(cleanPkgObj, diskPkgRaw);
    const cleanExtRaw = hostPatch.stripHostToNative(diskExtRaw);

    const cleanPkgSha = backup.sha256(cleanPkgRaw, "utf8");
    const cleanExtSha = backup.sha256(cleanExtRaw, "latin1");

    // Stage copies inside an isolated temp folder (never touching real extension dir)
    const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), "ar-dryrun-"));
    const tmpInstallDir = path.join(tmpRoot, "install");
    const tmpBackupRoot = path.join(tmpRoot, "backups");
    fs.mkdirSync(tmpInstallDir, { recursive: true });
    fs.writeFileSync(path.join(tmpInstallDir, "package.json"), cleanPkgRaw, "utf8");
    fs.writeFileSync(path.join(tmpInstallDir, "extension.js"), cleanExtRaw, "latin1");

    try {
      const r1 = engine.reconcileInstall(
        tmpInstallDir,
        version,
        { sideBar: true, apiHook: true, frameHold: true, uiStyle: true },
        { backupRoot: tmpBackupRoot }
      );
      assert.equal(r1.manifest, "on");
      assert.equal(r1.sideBarHost, "on");
      assert.equal(r1.apiHook, "on");
      assert.equal(r1.frameHold, "on");
      assert.equal(r1.uiStyle, "on");
      assert.deepEqual(r1.degraded, []);
      assert.equal(r1.wrote, true);

      assert.equal(
        backup.verifyBackupAgainstClean(tmpBackupRoot, version, cleanPkgRaw, {
          fileName: "extension.js",
          content: cleanExtRaw,
        }),
        true
      );

      // Idempotency check
      const r2 = engine.reconcileInstall(
        tmpInstallDir,
        version,
        { sideBar: true, apiHook: true, frameHold: true, uiStyle: true },
        { backupRoot: tmpBackupRoot }
      );
      assert.equal(r2.wrote, false);

      // Full uninstall restore -> 100% byte-for-byte SHA-256 match with clean native baseline
      const restored = engine.restoreInstallToNative(tmpInstallDir, version);
      assert.equal(restored.manifest, "off");
      assert.equal(restored.sideBarHost, "off");
      assert.equal(restored.apiHook, "off");
      assert.equal(restored.frameHold, "off");
      assert.equal(restored.uiStyle, "off");

      const restoredPkg = fs.readFileSync(path.join(tmpInstallDir, "package.json"), "utf8");
      const restoredExt = fs.readFileSync(path.join(tmpInstallDir, "extension.js"), "latin1");
      assert.equal(backup.sha256(restoredPkg, "utf8"), cleanPkgSha);
      assert.equal(backup.sha256(restoredExt, "latin1"), cleanExtSha);
    } finally {
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }

    // Double-check real disk files were never modified
    const afterPkgStat = fs.statSync(realPkgPath);
    const afterExtStat = fs.statSync(realExtPath);
    assert.equal(afterPkgStat.mtimeMs, beforePkgStat.mtimeMs);
    assert.equal(afterExtStat.mtimeMs, beforeExtStat.mtimeMs);
    assert.equal(afterExtStat.size, beforeExtStat.size);
  }
);
