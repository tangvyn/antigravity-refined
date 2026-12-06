import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { compareVersions, installStamp, readObsolete } from "./antigravity";

export type RefreshKind = "extensions" | "window";

const VERSION_FOLDER_RE = /^(.+?)-(\d+(?:\.\d+)+)(?:-[a-z][\w-]*)?$/i;

function webviewTabOpen(): boolean {
  return vscode.window.tabGroups.all.some((group) =>
    group.tabs.some(
      (tab) => tab.input instanceof vscode.TabInputCustom || tab.input instanceof vscode.TabInputWebview
    )
  );
}

function installedAt(dir: string): number {
  const stamp = installStamp(dir);
  if (stamp !== undefined) return stamp;
  try {
    return fs.statSync(path.join(dir, "package.json")).mtimeMs;
  } catch {
    return 0;
  }
}

/** True when any extension has a newer version waiting on disk than what this host loaded. */
export function updateWaits(roots: readonly string[]): boolean {
  const running = new Map<string, string>();
  for (const ext of vscode.extensions.all) {
    running.set(ext.id.toLowerCase(), path.resolve(ext.extensionUri.fsPath));
  }
  const hostStart = Date.now() - process.uptime() * 1000;

  for (const root of roots.map((r) => path.resolve(r))) {
    let names: string[];
    try {
      names = fs.readdirSync(root);
    } catch {
      continue;
    }
    const byId = new Map<string, Array<{ name: string; version: string }>>();
    for (const name of names) {
      const m = VERSION_FOLDER_RE.exec(name);
      if (!m) continue;
      const id = m[1].toLowerCase();
      const list = byId.get(id) ?? [];
      list.push({ name, version: m[2] });
      byId.set(id, list);
    }
    let pendingRemoval: Set<string> | undefined;
    for (const [id, folders] of byId) {
      if (folders.length < 2) continue;
      pendingRemoval ??= readObsolete(root);
      const newest = folders
        .filter(
          (f) =>
            !pendingRemoval!.has(f.name) &&
            fs.existsSync(path.join(root, f.name, "package.json"))
        )
        .sort((a, b) => compareVersions(b.version, a.version))[0];
      if (!newest) continue;
      const dir = path.join(root, newest.name);
      const loaded = running.get(id);
      if (loaded !== undefined && path.dirname(loaded) === root) {
        if (loaded !== dir) return true;
      } else if (installedAt(dir) > hostStart) {
        return true;
      }
    }
  }
  return false;
}

/** Picks the lightest refresh (`restartExtensionHost` vs `reloadWindow`) safe right now. */
export function lightestRefresh(
  needs: readonly RefreshKind[],
  restartReaches: boolean,
  roots: readonly string[]
): RefreshKind {
  return needs.every((n) => n === "extensions") &&
    restartReaches &&
    !webviewTabOpen() &&
    !updateWaits(roots)
    ? "extensions"
    : "window";
}

/** Displays a localized refresh prompt offering the chosen refresh command. */
export function offerRefresh(
  summaryText: string,
  kind: RefreshKind,
  decide: () => RefreshKind,
  reoffer: () => void
): void {
  const label =
    kind === "extensions"
      ? vscode.l10n.t("Restart Extensions")
      : vscode.l10n.t("Reload Window Now");
  const hint =
    kind === "extensions"
      ? vscode.l10n.t("Restart extensions (or reload window) to activate host hooks.")
      : vscode.l10n.t("Reload window to apply layout changes.");
  const command =
    kind === "extensions"
      ? "workbench.action.restartExtensionHost"
      : "workbench.action.reloadWindow";

  const msg = vscode.l10n.t(
    "Antigravity Refined: Official Antigravity updated or patched ({0}). {1}",
    summaryText,
    hint
  );
  void vscode.window.showInformationMessage(msg, label).then((choice) => {
    if (choice !== label) return;
    if (kind === "extensions" && decide() !== "extensions") {
      reoffer();
    } else {
      void vscode.commands.executeCommand(command);
    }
  });
}
