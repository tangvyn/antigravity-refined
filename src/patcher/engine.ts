import * as fs from "fs";
import * as path from "path";
import { ensureCleanBackup } from "./backup";
import { applyHostPatches, inspectHostStates } from "./hostPatch";
import { manifestState, serializeManifest, setManifest } from "./manifestPatch";
import type { HostPatchResult, PatchWanted, ReconcileResult } from "./types";

export const NATIVE_WANTED: PatchWanted = {
  sideBar: false,
  apiHook: false,
  frameHold: false,
  uiStyle: false,
};

export interface ReconcileOptions {
  backupRoot?: string;
  onManifestWrite?: () => void;
}

function writeAtomic(file: string, content: string, encoding: BufferEncoding): void {
  const tmp = `${file}.${process.pid}.ar-tmp`;
  try {
    fs.writeFileSync(tmp, content, encoding);
    fs.renameSync(tmp, file);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // ignore cleanup error
    }
    throw err;
  }
}

export function hostFilePath(dir: string, manifest: unknown): string {
  const main =
    typeof manifest === "object" && manifest !== null
      ? (manifest as { main?: unknown }).main
      : undefined;
  return path.join(dir, typeof main === "string" ? main : "extension.js");
}

export function readDiskHost(dir: string): string | undefined {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as unknown;
    return fs.readFileSync(hostFilePath(dir, manifest), "latin1");
  } catch {
    return undefined;
  }
}

export function diskHostStates(dir: string): HostPatchResult["states"] | undefined {
  const js = readDiskHost(dir);
  return js === undefined ? undefined : inspectHostStates(js);
}

/**
 * Brings one `google.google-antigravity` install in line with `wanted`.
 * Ensures a clean baseline backup first, writes host code (`latin1`) before
 * `package.json`, and clears VS Code scanner cache around manifest rewrites.
 */
export function reconcileInstall(
  dir: string,
  version: string,
  wanted: PatchWanted,
  options: ReconcileOptions = {}
): ReconcileResult {
  if (options.backupRoot) {
    ensureCleanBackup(options.backupRoot, dir, version);
  }

  const manifestPath = path.join(dir, "package.json");
  const rawManifest = fs.readFileSync(manifestPath, "utf8");
  const manifestObj = JSON.parse(rawManifest) as unknown;

  const manifestChanged = setManifest(manifestObj, wanted.sideBar);
  const manifest = manifestState(manifestObj);

  const hostPath = hostFilePath(dir, manifestObj);
  let sideBarHost = "missing" as ReconcileResult["sideBarHost"];
  let apiHook = "missing" as ReconcileResult["apiHook"];
  let frameHold = "missing" as ReconcileResult["frameHold"];
  let uiStyle = "missing" as ReconcileResult["uiStyle"];
  let hostWrote = false;
  let degraded: string[] = [];

  if (fs.existsSync(hostPath)) {
    const rawHost = fs.readFileSync(hostPath, "latin1");
    const hostWanted: PatchWanted = {
      ...wanted,
      sideBar: manifest === "on",
    };
    const res = applyHostPatches(rawHost, hostWanted);
    if (res.code !== rawHost) {
      writeAtomic(hostPath, res.code, "latin1");
      hostWrote = true;
    }
    sideBarHost = res.states.sideBarHost;
    apiHook = res.states.apiHook;
    frameHold = res.states.frameHold;
    uiStyle = res.states.uiStyle;
    degraded = res.degraded;
  }

  if (manifestChanged) {
    options.onManifestWrite?.();
    writeAtomic(manifestPath, serializeManifest(manifestObj, rawManifest), "utf8");
    options.onManifestWrite?.();
  }

  return {
    version,
    dir,
    manifest,
    sideBarHost,
    apiHook,
    frameHold,
    uiStyle,
    wrote: manifestChanged || hostWrote,
    degraded,
  };
}

/** Restores an install completely to its clean native state. */
export function restoreInstallToNative(
  dir: string,
  version: string,
  options: ReconcileOptions = {}
): ReconcileResult {
  return reconcileInstall(dir, version, NATIVE_WANTED, options);
}
