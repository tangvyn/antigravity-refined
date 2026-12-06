import * as fs from "fs";
import * as path from "path";

/**
 * Resolves the VS Code User Data root from `context.globalStorageUri.fsPath`.
 * Covers both default (`.../User/globalStorage/<id>`) and named profiles (`.../User/profiles/<name>/globalStorage/<id>`).
 */
export function userDataDir(globalStoragePath: string): string | undefined {
  const parts = globalStoragePath.split(path.sep);
  const at = parts.lastIndexOf("globalStorage");
  const user = at < 0 ? -1 : parts.lastIndexOf("User", at);
  return user < 1 ? undefined : parts.slice(0, user).join(path.sep);
}

function isUserCache(name: string): boolean {
  return name.startsWith("extensions.user.") && name.endsWith(".cache");
}

/**
 * Deletes VS Code's cached user extension manifests so modified `viewsContainers`
 * take effect on a single window reload rather than requiring two reloads.
 */
export function deleteScannerCaches(userData: string): void {
  const root = path.join(userData, "CachedProfilesData");
  let profiles: string[];
  try {
    profiles = fs.readdirSync(root);
  } catch {
    return;
  }
  for (const profile of profiles) {
    const profileDir = path.join(root, profile);
    let names: string[];
    try {
      names = fs.readdirSync(profileDir);
    } catch {
      continue;
    }
    for (const name of names.filter(isUserCache)) {
      try {
        fs.rmSync(path.join(profileDir, name), { force: true });
      } catch {
        // Non-fatal: VS Code will rebuild on reload.
      }
    }
  }
}
