import * as path from "path";
import * as vscode from "vscode";
import type { AntigravityBridge, ContextPayloadItem } from "../runtime/bridge";

const DIAGNOSTICS_DEBOUNCE_MS = 120;

function isRelevantDiagnostic(d: vscode.Diagnostic): boolean {
  return (
    d.severity === vscode.DiagnosticSeverity.Error ||
    d.severity === vscode.DiagnosticSeverity.Warning
  );
}

function severityLabel(severity: vscode.DiagnosticSeverity): string {
  switch (severity) {
    case vscode.DiagnosticSeverity.Error:
      return "Error";
    case vscode.DiagnosticSeverity.Warning:
      return "Warning";
    case vscode.DiagnosticSeverity.Information:
      return "Info";
    case vscode.DiagnosticSeverity.Hint:
      return "Hint";
  }
}

function formatCode(code: vscode.Diagnostic["code"]): string {
  if (code === undefined) return "";
  if (typeof code === "object" && code !== null && "value" in code) {
    return ` [${String(code.value)}]`;
  }
  return ` [${String(code)}]`;
}

function normalizedLineSpan(selection: vscode.Selection): { startLine: number; endLine: number } {
  const startLine = selection.start.line;
  const endLine =
    !selection.isEmpty && selection.end.character === 0 && selection.end.line > startLine
      ? selection.end.line - 1
      : selection.end.line;
  return { startLine, endLine };
}

function toWorkspaceRelative(uri: vscode.Uri): string {
  const folder = vscode.workspace.getWorkspaceFolder(uri);
  if (folder) {
    return path.relative(folder.uri.fsPath, uri.fsPath).replace(/\\/g, "/");
  }
  return vscode.workspace.asRelativePath(uri, false).replace(/\\/g, "/");
}

function formatDiagnosticList(
  document: vscode.TextDocument,
  diagnostics: readonly vscode.Diagnostic[]
): string {
  const rel = toWorkspaceRelative(document.uri);
  return diagnostics
    .map((d, idx) => {
      const line = d.range.start.line + 1;
      const col = d.range.start.character + 1;
      const src = d.source ? ` (${d.source})` : "";
      const code = formatCode(d.code);
      const snippet = document
        .lineAt(Math.min(d.range.start.line, document.lineCount - 1))
        .text.trim();
      return `${idx + 1}. [${severityLabel(d.severity)}${code}${src}] ${rel}:${line}:${col} — ${d.message}\n   > ${snippet}`;
    })
    .join("\n");
}

/**
 * Maintains `antigravityRefined.lineHasDiagnostics` and implements smart
 * selection / diagnostics / Explorer / terminal context feeding into Antigravity.
 */
export class ContextFeeder implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private diagTimer: NodeJS.Timeout | undefined;

  constructor(private readonly bridge: AntigravityBridge) {
    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor(() => this.scheduleDiagContext()),
      vscode.window.onDidChangeTextEditorSelection(() => this.scheduleDiagContext()),
      vscode.languages.onDidChangeDiagnostics(() => this.scheduleDiagContext()),
      vscode.commands.registerCommand("antigravityRefined.sendToChat", () => this.sendToChat()),
      vscode.commands.registerCommand("antigravityRefined.fixDiagnostics", () =>
        this.fixDiagnostics()
      ),
      vscode.commands.registerCommand("antigravityRefined.explainSelection", () =>
        this.promptForSelection("explain")
      ),
      vscode.commands.registerCommand("antigravityRefined.refactorSelection", () =>
        this.promptForSelection("refactor")
      ),
      vscode.commands.registerCommand("antigravityRefined.referenceFileAndLines", () =>
        this.referenceFileAndLines()
      ),
      vscode.commands.registerCommand(
        "antigravityRefined.referenceExplorerItems",
        (uri?: vscode.Uri, uris?: vscode.Uri[]) => this.referenceExplorerItems(uri, uris)
      ),
      vscode.commands.registerCommand(
        "antigravityRefined.sendTerminalSelection",
        (terminalArg?: vscode.Terminal) => this.sendTerminalSelection(terminalArg)
      )
    );

    this.updateLineDiagnosticsContext();
  }

  private scheduleDiagContext(): void {
    if (this.diagTimer) clearTimeout(this.diagTimer);
    this.diagTimer = setTimeout(() => {
      this.diagTimer = undefined;
      this.updateLineDiagnosticsContext();
    }, DIAGNOSTICS_DEBOUNCE_MS);
  }

  private diagnosticsAtActiveSpan(editor: vscode.TextEditor): vscode.Diagnostic[] {
    const { startLine, endLine } = normalizedLineSpan(editor.selection);
    const all = vscode.languages
      .getDiagnostics(editor.document.uri)
      .filter(isRelevantDiagnostic);
    return all.filter((d) => d.range.end.line >= startLine && d.range.start.line <= endLine);
  }

  private updateLineDiagnosticsContext(): void {
    const editor = vscode.window.activeTextEditor;
    const has = editor ? this.diagnosticsAtActiveSpan(editor).length > 0 : false;
    void vscode.commands.executeCommand(
      "setContext",
      "antigravityRefined.lineHasDiagnostics",
      has
    );
  }

  private fileRangeItem(editor: vscode.TextEditor): ContextPayloadItem {
    const { startLine, endLine } = normalizedLineSpan(editor.selection);
    return {
      type: "file",
      uri: editor.document.uri.toString(),
      range: {
        startLineNumber: startLine + 1,
        endLineNumber: endLine + 1,
      },
    };
  }

  private async dispatch(items: ContextPayloadItem[]): Promise<void> {
    const ok = await this.bridge.sendContextPayload(items);
    if (!ok) {
      void vscode.window.showWarningMessage(
        vscode.l10n.t(
          "Unable to reach Antigravity chat input. Please ensure Google Antigravity is installed and enabled."
        )
      );
    }
  }

  public async sendToChat(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showInformationMessage(
        vscode.l10n.t("No active editor or selection found.")
      );
      return;
    }

    const lineDiags = this.diagnosticsAtActiveSpan(editor);
    const items: ContextPayloadItem[] = [this.fileRangeItem(editor)];

    if (lineDiags.length > 0) {
      const diagText = formatDiagnosticList(editor.document, lineDiags);
      items.push(`\nDiagnostics on selected lines:\n${diagText}\n`);
    }

    await this.dispatch(items);
  }

  public async fixDiagnostics(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showInformationMessage(
        vscode.l10n.t("No active editor or selection found.")
      );
      return;
    }

    const lineDiags = this.diagnosticsAtActiveSpan(editor);
    const allDiags = vscode.languages
      .getDiagnostics(editor.document.uri)
      .filter(isRelevantDiagnostic);
    const targetDiags = lineDiags.length > 0 ? lineDiags : allDiags;

    if (targetDiags.length === 0) {
      void vscode.window.showInformationMessage(
        vscode.l10n.t("No diagnostics found in the current file.")
      );
      return;
    }

    const firstLine = targetDiags[0].range.start.line;
    const lastLine = targetDiags[targetDiags.length - 1].range.end.line;
    const ctxStart = Math.max(0, firstLine - 3);
    const ctxEnd = Math.min(editor.document.lineCount - 1, lastLine + 3);

    const formatted = formatDiagnosticList(editor.document, targetDiags);
    const prompt =
      `Please diagnose and fix the following ${targetDiags.length} problem(s):\n` +
      `${formatted}\n`;

    await this.dispatch([
      prompt,
      {
        type: "file",
        uri: editor.document.uri.toString(),
        range: {
          startLineNumber: ctxStart + 1,
          endLineNumber: ctxEnd + 1,
        },
      },
    ]);
  }

  private async promptForSelection(mode: "explain" | "refactor"): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.selection.isEmpty) {
      void vscode.window.showInformationMessage(
        vscode.l10n.t("No active editor or selection found.")
      );
      return;
    }

    const prompt =
      mode === "explain"
        ? "Please explain what this code does, its key logic, edge cases, and dependencies: "
        : "Please refactor and optimize this code for readability, correctness, and maintainability: ";

    await this.dispatch([prompt, this.fileRangeItem(editor)]);
  }

  public async referenceFileAndLines(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor) {
      void vscode.window.showInformationMessage(
        vscode.l10n.t("No active editor or selection found.")
      );
      return;
    }

    const rel = toWorkspaceRelative(editor.document.uri);
    const { startLine, endLine } = normalizedLineSpan(editor.selection);
    const suffix =
      editor.selection.isEmpty || startLine === endLine
        ? `#L${startLine + 1}`
        : `#L${startLine + 1}-L${endLine + 1}`;

    await this.dispatch([`@${rel}${suffix} `]);
  }

  public async referenceExplorerItems(
    uri?: vscode.Uri,
    uris?: vscode.Uri[]
  ): Promise<void> {
    const picked = uris && uris.length > 0 ? uris : uri ? [uri] : [];
    const unique = new Map<string, vscode.Uri>();
    for (const item of picked) {
      unique.set(item.toString(), item);
    }
    if (unique.size === 0 && vscode.window.activeTextEditor) {
      const activeUri = vscode.window.activeTextEditor.document.uri;
      unique.set(activeUri.toString(), activeUri);
    }
    if (unique.size === 0) return;

    const items: ContextPayloadItem[] = [];
    for (const u of unique.values()) {
      items.push({ type: "file", uri: u.toString() });
    }
    await this.dispatch(items);
  }

  public async sendTerminalSelection(terminalArg?: vscode.Terminal): Promise<void> {
    const terminal = terminalArg ?? vscode.window.activeTerminal;
    if (!terminal) {
      void vscode.window.showInformationMessage(vscode.l10n.t("No terminal selection found."));
      return;
    }

    // 1. Prefer VS Code terminal selection API + native antigravity.addContext
    const directSelection = (terminal as { selection?: string }).selection;
    if (typeof directSelection === "string" && directSelection.trim().length > 0) {
      const pid = await terminal.processId;
      await this.dispatch([
        {
          type: "terminal",
          processId: pid,
          name: terminal.name,
          selectionContent: directSelection,
        },
      ]);
      return;
    }

    // 2. Prefer official Antigravity native terminal snippet command
    try {
      const allCommands = await vscode.commands.getCommands(true);
      if (allCommands.includes("antigravity.insertTerminalSnippet")) {
        await vscode.commands.executeCommand("antigravity.insertTerminalSnippet", terminal);
        return;
      }
    } catch {
      // Fall through to safe clipboard backup-and-restore fallback
    }

    // 3. Safe fallback: backup clipboard -> copySelection -> restore clipboard -> sendContextPayload
    let backupClipboard: string | undefined;
    let copied = "";
    try {
      backupClipboard = await vscode.env.clipboard.readText();
      await vscode.env.clipboard.writeText("");
      await vscode.commands.executeCommand("workbench.action.terminal.copySelection");
      copied = await vscode.env.clipboard.readText();
    } catch {
      copied = "";
    } finally {
      if (backupClipboard !== undefined) {
        try {
          await vscode.env.clipboard.writeText(backupClipboard);
        } catch {
          // ignore clipboard restore failure
        }
      }
    }

    if (!copied.trim()) {
      void vscode.window.showInformationMessage(vscode.l10n.t("No terminal selection found."));
      return;
    }

    const pid = await terminal.processId;
    await this.dispatch([
      {
        type: "terminal",
        processId: pid,
        name: terminal.name,
        selectionContent: copied,
      },
    ]);
  }

  public dispose(): void {
    if (this.diagTimer) clearTimeout(this.diagTimer);
    for (const d of this.disposables) d.dispose();
  }
}
