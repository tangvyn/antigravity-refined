import * as vscode from "vscode";

export type HealthKind = "healthy" | "pendingReload" | "degraded" | "native" | "missing";

export class StatusBarEntry implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private readonly disposable: vscode.Disposable;

  constructor() {
    this.item = vscode.window.createStatusBarItem(
      "antigravityRefined.statusBar",
      vscode.StatusBarAlignment.Right,
      100
    );
    this.item.name = "Antigravity Refined";
    this.updateCommand();
    this.setHealth("healthy");
    this.item.show();

    this.disposable = vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration("antigravityRefined.statusBar.clickBehavior")) {
        this.updateCommand();
      }
    });
  }

  private updateCommand(): void {
    const behavior = vscode.workspace
      .getConfiguration("antigravityRefined.statusBar")
      .get<string>("clickBehavior", "controlCenter");
    this.item.command =
      behavior === "togglePanel"
        ? "antigravityRefined.togglePanel"
        : "antigravityRefined.openControlCenter";
  }

  public setHealth(kind: HealthKind, detail?: string): void {
    let icon = "$(sparkle)";
    let statusLine = vscode.l10n.t("Patch Status: Healthy");
    this.item.backgroundColor = undefined;

    switch (kind) {
      case "healthy":
        icon = "$(sparkle)";
        statusLine = vscode.l10n.t("Patch Status: Healthy");
        break;
      case "pendingReload":
        icon = "$(sync)";
        statusLine = vscode.l10n.t("Patch Status: Pending Reload");
        this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
        break;
      case "degraded":
        icon = "$(warning)";
        statusLine = vscode.l10n.t("Patch Status: Degraded ({0})", detail ?? "anchor");
        this.item.backgroundColor = new vscode.ThemeColor("statusBarItem.warningBackground");
        break;
      case "native":
        icon = "$(circle-outline)";
        statusLine = vscode.l10n.t("Patch Status: Restored / Native");
        break;
      case "missing":
        icon = "$(error)";
        statusLine = vscode.l10n.t("Antigravity not found");
        break;
    }

    this.item.text = `${icon} Antigravity`;
    const md = new vscode.MarkdownString(
      `**${vscode.l10n.t("Antigravity Refined")}**\n\n- ${statusLine}\n- ${vscode.l10n.t(
        "Antigravity Refined — Click to open Control Center"
      )}`
    );
    this.item.tooltip = md;
  }

  public dispose(): void {
    this.disposable.dispose();
    this.item.dispose();
  }
}
