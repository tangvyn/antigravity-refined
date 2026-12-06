import * as fs from "fs";
import * as path from "path";
import * as vscode from "vscode";
import { ContextFeeder } from "./commands/contextFeeder";
import { PanelController } from "./commands/panelControl";
import {
  ANTIGRAVITY_ID,
  findInstalls,
  installComplete,
} from "./patcher/antigravity";
import { diskHostStates, reconcileInstall, restoreInstallToNative } from "./patcher/engine";
import { manifestState } from "./patcher/manifestPatch";
import { lightestRefresh, offerRefresh, type RefreshKind } from "./patcher/refresh";
import { deleteScannerCaches, userDataDir } from "./patcher/scannerCache";
import type { HostPatchResult, InstallInfo, PatchWanted, ReconcileResult } from "./patcher/types";
import { AntigravityBridge } from "./runtime/bridge";
import { ChatEnhancer } from "./runtime/chatEnhancer";
import { ControlCenter } from "./ui/controlCenter";
import { StatusBarEntry } from "./ui/statusBar";

const PATCH_SETTING_KEYS = [
  "antigravityRefined.patch.secondarySideBar",
  "antigravityRefined.patch.fixViewSwitchFlash",
  "antigravityRefined.patch.attachSelection",
  "antigravityRefined.patch.commentsFollowConversation",
];

const WARNED_KEY = "antigravityRefined.warned";
const SETTINGS_DELAY_MS = 100;
const INSTALL_DELAY_MS = 2000;

function supportsSecondarySideBar(version: string): boolean {
  const [major = 0, minor = 0] = version.split(".").map((n) => parseInt(n, 10) || 0);
  return major > 1 || (major === 1 && minor >= 106);
}

function inSecondary(state: string): boolean {
  return state === "on" || state === "native";
}

function extensionRoots(context: vscode.ExtensionContext): string[] {
  const roots = new Set<string>();
  const loaded = vscode.extensions.getExtension(ANTIGRAVITY_ID);
  if (loaded) roots.add(path.dirname(loaded.extensionUri.fsPath));
  roots.add(path.dirname(context.extensionUri.fsPath));
  return [...roots].filter((root) => fs.existsSync(root));
}

function watchRoot(root: string, onChange: (name: string) => void): vscode.Disposable {
  try {
    const watcher = fs.watch(root, (_event, name) => {
      const file = name?.toString();
      if (file?.startsWith(`${ANTIGRAVITY_ID}-`) || file === ".obsolete") {
        onChange(file);
      }
    });
    return { dispose: () => watcher.close() };
  } catch {
    return { dispose: () => undefined };
  }
}

class AntigravityRefinedController implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly bridge: AntigravityBridge;
  private readonly chatEnhancer: ChatEnhancer;
  private readonly panelController: PanelController;
  private readonly contextFeeder: ContextFeeder;
  private readonly statusBar: StatusBarEntry;
  private readonly controlCenter: ControlCenter;

  private readonly loadedHostStates: HostPatchResult["states"] | undefined;
  private readonly errors = new Set<string>();
  private foundDirs = new Set<string>();
  private timer: NodeJS.Timeout | undefined;
  private offeredKey: string | undefined;
  private pendingReload = false;

  constructor(private readonly context: vscode.ExtensionContext) {
    this.bridge = new AntigravityBridge(() => this.schedule(0));
    this.chatEnhancer = new ChatEnhancer(this.bridge);
    this.panelController = new PanelController(this.bridge);
    this.contextFeeder = new ContextFeeder(this.bridge);
    this.statusBar = new StatusBarEntry();
    this.controlCenter = new ControlCenter({
      newConversation: () => this.panelController.startNewConversation(),
      togglePanel: () => this.panelController.togglePanel(),
      reapplyPatches: () => this.reapplyManually(),
      restoreOriginal: () => this.restoreManually(),
      hasPendingReload: () => this.pendingReload,
    });

    const loaded = vscode.extensions.getExtension(ANTIGRAVITY_ID);
    this.loadedHostStates = loaded ? diskHostStates(loaded.extensionUri.fsPath) : undefined;

    this.disposables.push(
      this.bridge,
      this.chatEnhancer,
      this.panelController,
      this.contextFeeder,
      this.statusBar,
      this.controlCenter,
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (PATCH_SETTING_KEYS.some((key) => e.affectsConfiguration(key))) {
          this.schedule(SETTINGS_DELAY_MS);
        }
      }),
      vscode.extensions.onDidChange(() => this.schedule(INSTALL_DELAY_MS)),
      ...extensionRoots(context).map((root) =>
        watchRoot(root, (name) => this.onRootChanged(path.resolve(root, name)))
      ),
      vscode.commands.registerCommand("antigravityRefined.reapplyPatches", () =>
        this.reapplyManually()
      ),
      vscode.commands.registerCommand("antigravityRefined.restoreOriginal", () =>
        this.restoreManually()
      )
    );

    void this.reconcileAll();
  }

  private onRootChanged(dir: string): void {
    if (!this.foundDirs.has(dir) && installComplete(dir)) {
      void this.reconcileAll();
    } else {
      this.schedule(INSTALL_DELAY_MS);
    }
  }

  private schedule(delay: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.reconcileAll();
    }, delay);
  }

  private readWantedPatches(): {
    patch: PatchWanted;
    attachSelection: boolean;
    commentsFollow: boolean;
  } {
    const cfg = vscode.workspace.getConfiguration("antigravityRefined.patch");
    const wantSideBar = cfg.get<boolean>("secondarySideBar", true);
    const supported = supportsSecondarySideBar(vscode.version);
    if (wantSideBar && !supported) {
      this.warnOnce(
        `unsupported:${vscode.version}`,
        vscode.l10n.t(
          "Secondary Side Bar requires VS Code 1.106 or later (current: {0}).",
          vscode.version
        )
      );
    }

    return {
      patch: {
        sideBar: wantSideBar && supported,
        apiHook: true,
        frameHold: cfg.get<boolean>("fixViewSwitchFlash", true),
        uiStyle: true,
      },
      attachSelection: cfg.get<boolean>("attachSelection", true),
      commentsFollow: cfg.get<boolean>("commentsFollowConversation", true),
    };
  }

  private dropScannerCache(): void {
    const userData = userDataDir(this.context.globalStorageUri.fsPath);
    if (userData) deleteScannerCaches(userData);
  }

  private async reconcileAll(): Promise<ReconcileResult[]> {
    const roots = extensionRoots(this.context);
    const installs = findInstalls(roots);
    this.foundDirs = new Set(installs.map((i) => i.dir));

    if (installs.length === 0) {
      this.statusBar.setHealth("missing");
      return [];
    }

    const { patch, attachSelection, commentsFollow } = this.readWantedPatches();
    const backupRoot = path.join(this.context.globalStorageUri.fsPath, "backups");
    const results: ReconcileResult[] = [];
    const degradedItems = new Set<string>();

    for (const install of installs) {
      try {
        const res = reconcileInstall(install.dir, install.version, patch, {
          backupRoot,
          onManifestWrite: () => this.dropScannerCache(),
        });
        results.push(res);
        if (res.degraded.length > 0) {
          for (const d of res.degraded) degradedItems.add(d);
          this.warnOnce(
            `degraded:${install.version}:${res.degraded.join(",")}`,
            vscode.l10n.t(
              "Antigravity v{0} degraded sub-patches (anchor mismatch): {1}. Native behavior preserved safely.",
              install.version,
              res.degraded.join(", ")
            )
          );
        }
      } catch (err) {
        this.errorOnce(
          `v${install.version}: ${err instanceof Error ? err.message : String(err)}`
        );
      }
    }

    this.chatEnhancer.update({
      attachSelection,
      commentsFollowConversation: commentsFollow,
    });

    this.evaluateRefreshAndHealth(installs, results, [...degradedItems], roots);
    return results;
  }

  private evaluateRefreshAndHealth(
    installs: readonly InstallInfo[],
    results: readonly ReconcileResult[],
    degraded: readonly string[],
    roots: readonly string[]
  ): void {
    const loaded = vscode.extensions.getExtension(ANTIGRAVITY_ID);
    if (!loaded) {
      this.statusBar.setHealth("missing");
      return;
    }

    const loadedDir = path.resolve(loaded.extensionUri.fsPath);
    const next =
      installs.find((i) => path.resolve(i.dir) === loadedDir) ?? installs[0];
    const nextResult = results.find((r) => path.resolve(r.dir) === path.resolve(next.dir));
    if (!next || !nextResult) return;

    const needs: RefreshKind[] = [];
    const summaryParts: string[] = [];

    const nowSecondary = inSecondary(manifestState(loaded.packageJSON));
    const afterSecondary = inSecondary(nextResult.manifest);
    if (nowSecondary !== afterSecondary) {
      needs.push("window");
      summaryParts.push(afterSecondary ? "Secondary SideBar" : "Primary SideBar");
    }

    const diskStates = diskHostStates(next.dir);
    if (this.bridge.isUnhooked() && diskStates?.apiHook === "on") {
      needs.push("extensions");
      summaryParts.push("Runtime Bridge");
    }
    if (this.loadedHostStates?.frameHold === "off" && diskStates?.frameHold === "on") {
      needs.push("extensions");
      summaryParts.push("Anti-Flash");
    }
    if (this.loadedHostStates?.uiStyle === "off" && diskStates?.uiStyle === "on") {
      needs.push("extensions");
      summaryParts.push("UI Style");
    }

    this.pendingReload = needs.length > 0;

    if (degraded.length > 0) {
      this.statusBar.setHealth("degraded", degraded.join(", "));
    } else if (this.pendingReload) {
      this.statusBar.setHealth("pendingReload");
    } else {
      this.statusBar.setHealth("healthy");
    }

    if (needs.length === 0) {
      this.offeredKey = undefined;
      return;
    }

    const reachesLoaded = path.resolve(next.dir) === loadedDir;
    const decide = (): RefreshKind => lightestRefresh(needs, reachesLoaded, roots);
    const kind = decide();
    const summary = summaryParts.join(", ");
    const key = `${kind}:${summary}`;
    if (this.offeredKey === key) return;
    this.offeredKey = key;

    offerRefresh(summary, kind, decide, () => {
      this.offeredKey = undefined;
      this.schedule(0);
    });
  }

  private async reapplyManually(): Promise<void> {
    const results = await this.reconcileAll();
    void vscode.window.showInformationMessage(
      vscode.l10n.t("Patches verified and reconciled ({0} install(s)).", results.length)
    );
  }

  private async restoreManually(): Promise<void> {
    const confirmLabel = vscode.l10n.t("Restore");
    const picked = await vscode.window.showWarningMessage(
      vscode.l10n.t("Restore all Google Antigravity installs to their unmodified official state?"),
      { modal: true },
      confirmLabel
    );
    if (picked !== confirmLabel) return;

    const roots = extensionRoots(this.context);
    const installs = findInstalls(roots);
    let restored = 0;

    for (const install of installs) {
      try {
        restoreInstallToNative(install.dir, install.version, {
          onManifestWrite: () => this.dropScannerCache(),
        });
        restored++;
      } catch (err) {
        this.errorOnce(err instanceof Error ? err.message : String(err));
      }
    }

    this.statusBar.setHealth("native");
    const reloadLabel = vscode.l10n.t("Reload Window Now");
    const choice = await vscode.window.showInformationMessage(
      vscode.l10n.t(
        "Restored {0} Antigravity install(s) to original native files. Reload window to take effect.",
        restored
      ),
      reloadLabel
    );
    if (choice === reloadLabel) {
      await vscode.commands.executeCommand("workbench.action.reloadWindow");
    }
  }

  private warnOnce(key: string, text: string): void {
    const warned = this.context.globalState.get<string[]>(WARNED_KEY, []);
    if (warned.includes(key)) return;
    void this.context.globalState.update(WARNED_KEY, [...warned, key]);
    void vscode.window.showWarningMessage(`Antigravity Refined: ${text}`);
  }

  private errorOnce(text: string): void {
    if (this.errors.has(text)) return;
    this.errors.add(text);
    void vscode.window.showErrorMessage(`Antigravity Refined: ${text}`);
  }

  public dispose(): void {
    if (this.timer) clearTimeout(this.timer);
    for (const d of this.disposables) d.dispose();
  }
}

export function activate(context: vscode.ExtensionContext): void {
  context.subscriptions.push(new AntigravityRefinedController(context));
}

export function deactivate(): void {
  // Disposed via context.subscriptions
}
