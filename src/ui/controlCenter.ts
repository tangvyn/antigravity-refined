import * as vscode from "vscode";

interface ControlItem extends vscode.QuickPickItem {
  action?: () => Thenable<unknown> | void;
}

export interface ControlCenterCallbacks {
  newConversation: () => Promise<void>;
  togglePanel: () => Promise<void>;
  reapplyPatches: () => Promise<void>;
  restoreOriginal: () => Promise<void>;
  hasPendingReload: () => boolean;
}

function stateBadge(on: boolean, pendingReload = false): string {
  const label = on ? `✓ ${vscode.l10n.t("Enabled")}` : `○ ${vscode.l10n.t("Disabled")}`;
  return pendingReload ? `${label} · ${vscode.l10n.t("Requires Reload")}` : label;
}

export class ControlCenter implements vscode.Disposable {
  private readonly disposable: vscode.Disposable;

  constructor(private readonly callbacks: ControlCenterCallbacks) {
    this.disposable = vscode.commands.registerCommand(
      "antigravityRefined.openControlCenter",
      () => this.show()
    );
  }

  public async show(): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("antigravityRefined");
    const iconStyle = cfg.get<string>("icon.style", "monochrome");
    const compactMode = cfg.get<boolean>("ui.compactMode", false);
    const secondarySideBar = cfg.get<boolean>("patch.secondarySideBar", true);
    const attachSelection = cfg.get<boolean>("patch.attachSelection", true);
    const commentsFollow = cfg.get<boolean>("patch.commentsFollowConversation", true);
    const fixFlash = cfg.get<boolean>("patch.fixViewSwitchFlash", true);
    const pendingReload = this.callbacks.hasPendingReload();

    const items: ControlItem[] = [
      { label: vscode.l10n.t("Quick Actions"), kind: vscode.QuickPickItemKind.Separator },
      {
        label: `$(add) ${vscode.l10n.t("New Conversation")}`,
        description: vscode.l10n.t("Start a fresh Antigravity conversation"),
        action: () => this.callbacks.newConversation(),
      },
      {
        label: `$(layout-sidebar-right) ${vscode.l10n.t("Toggle Antigravity Panel")}`,
        description: "Ctrl+Alt+A",
        detail: vscode.l10n.t("Open or collapse the Antigravity sidebar"),
        action: () => this.callbacks.togglePanel(),
      },
      {
        label: vscode.l10n.t("Appearance & Patches"),
        kind: vscode.QuickPickItemKind.Separator,
      },
      {
        label: `$(symbol-color) ${vscode.l10n.t("Top-Right Icon Style")}`,
        description:
          iconStyle === "monochrome"
            ? `${vscode.l10n.t("Monochrome")} ⇄ ${vscode.l10n.t("Colorful")}`
            : `${vscode.l10n.t("Colorful")} ⇄ ${vscode.l10n.t("Monochrome")}`,
        detail: vscode.l10n.t("Instant 0ms switch"),
        action: async () => {
          const next = iconStyle === "monochrome" ? "colorful" : "monochrome";
          await cfg.update("icon.style", next, vscode.ConfigurationTarget.Global);
        },
      },
      {
        label: `$(whitespace) ${vscode.l10n.t("Narrow-Sidebar Compact Mode")}`,
        description: stateBadge(compactMode),
        action: async () => {
          await cfg.update("ui.compactMode", !compactMode, vscode.ConfigurationTarget.Global);
        },
      },
      {
        label: `$(layout-sidebar-right-off) ${vscode.l10n.t("Secondary Side Bar Mode")}`,
        description: stateBadge(secondarySideBar, pendingReload),
        action: async () => {
          await cfg.update(
            "patch.secondarySideBar",
            !secondarySideBar,
            vscode.ConfigurationTarget.Global
          );
        },
      },
      {
        label: `$(selection) ${vscode.l10n.t("Auto-Attach Editor Selection")}`,
        description: stateBadge(attachSelection),
        action: async () => {
          await cfg.update(
            "patch.attachSelection",
            !attachSelection,
            vscode.ConfigurationTarget.Global
          );
        },
      },
      {
        label: `$(comment-discussion) ${vscode.l10n.t("Comments Follow Conversation")}`,
        description: stateBadge(commentsFollow),
        action: async () => {
          await cfg.update(
            "patch.commentsFollowConversation",
            !commentsFollow,
            vscode.ConfigurationTarget.Global
          );
        },
      },
      {
        label: `$(zap) ${vscode.l10n.t("Fix View Switch Flash")}`,
        description: stateBadge(fixFlash),
        action: async () => {
          await cfg.update(
            "patch.fixViewSwitchFlash",
            !fixFlash,
            vscode.ConfigurationTarget.Global
          );
        },
      },
      {
        label: vscode.l10n.t("Maintenance & Recovery"),
        kind: vscode.QuickPickItemKind.Separator,
      },
      {
        label: `$(verified) ${vscode.l10n.t("Re-verify & Apply Patches")}`,
        description: vscode.l10n.t("Verify clean baseline backup and reapply patches"),
        action: () => this.callbacks.reapplyPatches(),
      },
      {
        label: `$(history) ${vscode.l10n.t("Restore Official Original Files")}`,
        description: vscode.l10n.t("Revert Google Antigravity back to unmodified native bytes"),
        action: () => this.callbacks.restoreOriginal(),
      },
      {
        label: `$(gear) ${vscode.l10n.t("Open Antigravity Refined Settings")}`,
        description: vscode.l10n.t("Configure fonts, shortcuts, and patch options"),
        action: () =>
          vscode.commands.executeCommand("workbench.action.openSettings", "antigravityRefined"),
      },
      {
        label: `$(refresh) ${vscode.l10n.t("Reload Window")}`,
        description: pendingReload
          ? vscode.l10n.t("Requires Reload")
          : vscode.l10n.t("Apply pending layout or host changes"),
        action: () => vscode.commands.executeCommand("workbench.action.reloadWindow"),
      },
    ];

    const picked = await vscode.window.showQuickPick(items, {
      title: vscode.l10n.t("Antigravity Refined"),
      placeHolder: vscode.l10n.t("Antigravity Refined: Select an action or toggle a feature"),
      matchOnDescription: true,
    });

    if (picked?.action) {
      await picked.action();
    }
  }

  public dispose(): void {
    this.disposable.dispose();
  }
}
