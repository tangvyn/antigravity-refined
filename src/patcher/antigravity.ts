import * as fs from "fs";
import * as path from "path";
import type { InstallInfo } from "./types";

export const ANTIGRAVITY_ID = "google.google-antigravity";

const FOLDER_RE = /^google\.google-antigravity-(\d+(?:\.\d+)*)(?:-|$)/;

/** Reads VS Code's `.obsolete` marker map for folders pending deletion. */
export function readObsolete(root: string): Set<string> {
  try {
    const raw = JSON.parse(fs.readFileSync(path.join(root, ".obsolete"), "utf8")) as Record<string, unknown>;
    return new Set(Object.keys(raw).filter((k) => raw[k] === true));
  } catch {
    return new Set();
  }
}

/** Reads `__metadata.installedTimestamp` written by VS Code once an install finishes extracting. */
export function installStamp(dir: string): number | undefined {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, "package.json"), "utf8")) as {
      __metadata?: { installedTimestamp?: unknown };
    };
    const stamp = manifest?.__metadata?.installedTimestamp;
    return typeof stamp === "number" ? stamp : undefined;
  } catch {
    return undefined;
  }
}

/** True when `dir` is a completed Antigravity extension folder. */
export function installComplete(dir: string): boolean {
  return FOLDER_RE.test(path.basename(dir)) && installStamp(dir) !== undefined;
}

/** Numeric component-wise semver comparison (`a - b`). */
export function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map((x) => parseInt(x, 10) || 0);
  const pb = b.split(".").map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

function scanInstallsByRegex(roots: readonly string[], regex: RegExp): InstallInfo[] {
  const seen = new Set<string>();
  const out: InstallInfo[] = [];

  for (const root of roots) {
    let names: string[];
    try {
      names = fs.readdirSync(root);
    } catch {
      continue;
    }
    const obsolete = readObsolete(root);
    for (const name of names) {
      const m = regex.exec(name);
      if (!m || obsolete.has(name)) continue;
      const dir = path.resolve(root, name);
      if (seen.has(dir)) continue;
      if (!fs.existsSync(path.join(dir, "package.json"))) continue;
      seen.add(dir);
      out.push({ dir, version: m[1] });
    }
  }

  return out.sort((a, b) => compareVersions(b.version, a.version));
}

/** Lists all active `google.google-antigravity-*` installs across roots, newest first. */
export function findInstalls(roots: readonly string[]): InstallInfo[] {
  return scanInstallsByRegex(roots, FOLDER_RE);
}
