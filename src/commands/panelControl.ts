import * as vscode from "vscode";
import { ANTIGRAVITY_ID } from "../patcher/antigravity";
import { manifestState } from "../patcher/manifestPatch";
import type { AntigravityBridge } from "../runtime/bridge";

interface EditorCursorSnapshot {
  uri: vscode.Uri;
  selection: vscode.Selection;
  viewColumn: vscode.ViewColumn | undefined;
}

function isInSecondarySidebar(): boolean {
  const loaded = vscode.extensions.getExtension(ANTIGRAVITY_ID);
  if (!loaded) return true;
  const state = manifestState(loaded.packageJSON);
  return state === "on" || state === "native";
}

function isTrackableEditor(editor: vscode.TextEditor | undefined): editor is vscode.TextEditor {
  if (!editor) return false;
  const scheme = editor.document.uri.scheme;
  return scheme !== "output" && scheme !== "debug";
}

/**
 * Registers smart 3-state panel toggle, Alt+Click action, and bidirectional
 * Code <-> Chat focus ping-pong (`Ctrl+;`).
 */
export class PanelController implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private lastEditor: EditorCursorSnapshot | undefined;

  constructor(private readonly bridge: AntigravityBridge) {
    this.captureEditor(vscode.window.activeTextEditor);

    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((ed) => this.captureEditor(ed)),
      vscode.window.onDidChangeTextEditorSelection((e) => this.captureEditor(e.textEditor)),
      vscode.commands.registerCommand("antigravityRefined.togglePanel", () => this.togglePanel()),
      vscode.commands.registerCommand("antigravityRefined.togglePanel.mono", () =>
        this.togglePanel()
      ),
      vscode.commands.registerCommand("antigravityRefined.togglePanel.color", () =>
        this.togglePanel()
      ),
      vscode.commands.registerCommand("antigravityRefined.altAction", () => this.handleAltAction()),
      vscode.commands.registerCommand("antigravityRefined.newConversation", () =>
        this.startNewConversation()
      ),
      vscode.commands.registerCommand("antigravityRefined.pingPongFocus", (dir?: unknown) =>
        this.pingPongFocus(dir)
      ),
      vscode.commands.registerCommand("antigravityRefined.toggleIconStyle", () =>
        this.toggleIconStyle()
      ),
      vscode.commands.registerCommand("antigravityRefined.toggleCompactMode", () =>
        this.toggleCompactMode()
      )
    );
  }

  private captureEditor(editor: vscode.TextEditor | undefined): void {
    if (!isTrackableEditor(editor)) return;
    this.lastEditor = {
      uri: editor.document.uri,
      selection: editor.selection,
      viewColumn: editor.viewColumn,
    };
  }

  /**
   * 3-state smart toggle:
   * 1) Bar closed -> open bar, show Antigravity, focus chat input.
   * 2) Bar open on another panel -> switch to Antigravity & focus chat input (do NOT close bar).
   * 3) Antigravity already visible -> close its bar & return focus to active editor.
   */
  public async togglePanel(): Promise<void> {
    if (this.bridge.isViewVisible()) {
      const closeCmd = isInSecondarySidebar()
        ? "workbench.action.closeAuxiliaryBar"
        : "workbench.action.closeSidebar";
      await vscode.commands.executeCommand(closeCmd);
      if (vscode.window.activeTextEditor) {
        await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
      }
      return;
    }

    await this.openAndFocusChat();
  }

  public async openAndFocusChat(): Promise<void> {
    try {
      await vscode.commands.executeCommand("antigravity.panel.focus");
    } catch {
      // ignore if native focus command unavailable
    }
    const ok = await this.bridge.focusInput();
    if (!ok) {
      void vscode.window.showWarningMessage(
        vscode.l10n.t(
          "Unable to reach Antigravity chat input. Please ensure Google Antigravity is installed and enabled."
        )
      );
    }
  }

  private async handleAltAction(): Promise<void> {
    const behavior = vscode.workspace
      .getConfiguration("antigravityRefined.icon")
      .get<string>("altClickBehavior", "controlCenter");
    if (behavior === "newConversation") {
      await this.startNewConversation();
    } else {
      await vscode.commands.executeCommand("antigravityRefined.openControlCenter");
    }
  }

  public async startNewConversation(): Promise<void> {
    await this.openAndFocusChat();
    await this.bridge.newConversation();
  }

  /** Bidirectional focus ping-pong keeping the Antigravity panel open. */
  public async pingPongFocus(dir?: unknown): Promise<void> {
    const target: "toChat" | "toEditor" =
      dir === "toChat" || dir === "toEditor"
        ? dir
        : vscode.window.activeTextEditor && !this.bridge.isChatFocused()
          ? "toChat"
          : "toEditor";

    if (target === "toChat") {
      this.captureEditor(vscode.window.activeTextEditor);
      await this.openAndFocusChat();
      return;
    }

    if (this.lastEditor) {
      try {
        const doc = await vscode.workspace.openTextDocument(this.lastEditor.uri);
        await vscode.window.showTextDocument(doc, {
          viewColumn: this.lastEditor.viewColumn,
          selection: this.lastEditor.selection,
          preserveFocus: false,
        });
        return;
      } catch {
        // Fallback if file was closed/deleted
      }
    }
    await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
  }

  private async toggleIconStyle(): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("antigravityRefined.icon");
    const current = cfg.get<string>("style", "monochrome");
    const next = current === "monochrome" ? "colorful" : "monochrome";
    await cfg.update("style", next, vscode.ConfigurationTarget.Global);
  }

  private async toggleCompactMode(): Promise<void> {
    const cfg = vscode.workspace.getConfiguration("antigravityRefined.ui");
    const current = cfg.get<boolean>("compactMode", false);
    await cfg.update("compactMode", !current, vscode.ConfigurationTarget.Global);
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
