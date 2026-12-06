import * as vscode from "vscode";
import { ANTIGRAVITY_ID } from "../patcher/antigravity";
import { API_SLOT } from "../patcher/hostPatch";
import type { UiStyleConfig } from "../patcher/types";

const POLL_MS = 250;
const POLL_TIMEOUT_MS = 120_000;

export type ContextPayloadItem =
  | string
  | { type: "text"; text: string }
  | {
      type: "file";
      uri: string;
      range?: {
        startLineNumber: number;
        startColumn?: number;
        endLineNumber: number;
        endColumn?: number;
      };
    }
  | {
      type: "terminal";
      processId?: number | string;
      name?: string;
      selectionContent?: string;
    };

export interface AntigravityViewApi {
  addFileComment(req: {
    fileUri: string;
    commentId: string;
    comment: string;
    selection: { content: string; startLine: number; endLine: number };
  }): Promise<unknown>;
  deleteFileComment(req: { fileUri: string; commentId: string }): Promise<unknown>;
  getUrl(req: Record<string, never>): Promise<{ path?: string } | undefined>;
  onDidChangeUrl: vscode.Event<{ path?: string }>;
  onDidSendChatMessage: vscode.Event<unknown>;
  onWebviewFocused?: vscode.Event<unknown>;
  sendCommand?(req: { commandId: string }): Promise<unknown>;
}

export interface AntigravityView {
  type: string;
  visible?: boolean;
  ready: Promise<unknown>;
  view?: vscode.WebviewView;
  webview?: vscode.Webview;
  focus?(): void;
  postControlMessage?(msg: unknown): Thenable<boolean>;
  api: AntigravityViewApi;
}

export interface AntigravityExtensionApi {
  views: AntigravityView[];
  commentsStateJson: string;
  onDidRegisterView: vscode.Event<AntigravityView>;
  broadcastComments(req: { commentsStateJson: string }): Promise<unknown>;
  focusChatView?(view: AntigravityView): Promise<unknown>;
  newConversation?(workspaceUri?: string): Promise<unknown>;
}

export interface AntigravityCommentsManager {
  threads: Set<{
    uri?: vscode.Uri;
    range?: vscode.Range;
    comments?: ReadonlyArray<{ commentId?: string; body?: unknown }>;
  }>;
  api: AntigravityExtensionApi;
  addCommentToView(view: AntigravityView, thread: unknown, comment: unknown): Promise<unknown>;
}

const isFn = (x: unknown): x is (...args: never[]) => unknown => typeof x === "function";

function isExtensionApi(x: unknown): x is AntigravityExtensionApi {
  const api = x as Partial<AntigravityExtensionApi> | null;
  return (
    typeof api === "object" &&
    api !== null &&
    Array.isArray(api.views) &&
    typeof api.commentsStateJson === "string" &&
    isFn(api.onDidRegisterView) &&
    isFn(api.broadcastComments)
  );
}

function isCommentsManager(x: unknown): x is AntigravityCommentsManager {
  const m = x as Partial<AntigravityCommentsManager> | null;
  return (
    typeof m === "object" &&
    m !== null &&
    m.threads instanceof Set &&
    isFn(m.addCommentToView) &&
    isExtensionApi(m.api)
  );
}

export function isMainChatView(x: unknown): x is AntigravityView {
  const v = x as Partial<AntigravityView> | null;
  const api = v?.api as Partial<AntigravityViewApi> | undefined;
  return (
    v?.type === "main" &&
    typeof api === "object" &&
    api !== null &&
    isFn(api.addFileComment) &&
    isFn(api.deleteFileComment) &&
    isFn(api.getUrl) &&
    isFn(api.onDidChangeUrl) &&
    isFn(api.onDidSendChatMessage)
  );
}

export function readUiStyleConfig(): UiStyleConfig {
  const cfg = vscode.workspace.getConfiguration("antigravityRefined.ui");
  return {
    fontSize: cfg.get<number>("fontSize", 0),
    codeFontSize: cfg.get<number>("codeFontSize", 0),
    lineHeight: cfg.get<number>("lineHeight", 0),
    compactMode: cfg.get<boolean>("compactMode", false),
    fontFamily: cfg.get<string>("fontFamily", ""),
    codeFontFamily: cfg.get<string>("codeFontFamily", ""),
  };
}

/**
 * Bridges Antigravity Refined with Google Antigravity's in-process ExtensionApiImpl,
 * tracks live main view visibility (`antigravityRefined.viewVisible`), pushes 0ms UI
 * style updates, and registers safe internal bridge commands.
 */
export class AntigravityBridge implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private readonly viewDisposables: vscode.Disposable[] = [];
  private readonly onManagerEmitter = new vscode.EventEmitter<AntigravityCommentsManager>();
  private manager: AntigravityCommentsManager | undefined;
  private mainView: AntigravityView | undefined;
  private pollTimer: NodeJS.Timeout | undefined;
  private waiting = false;
  private unhooked = false;
  private viewVisible = false;
  private chatFocused = false;

  public readonly onDidAcquireManager = this.onManagerEmitter.event;

  constructor(private readonly onSettled: () => void) {
    this.disposables.push(
      this.onManagerEmitter,
      vscode.commands.registerCommand("_antigravityRefined.bridge.focusInput", () =>
        this.focusInput()
      ),
      vscode.commands.registerCommand("_antigravityRefined.bridge.newConversation", () =>
        this.newConversation()
      ),
      vscode.commands.registerCommand(
        "_antigravityRefined.bridge.sendContextPayload",
        (items: ContextPayloadItem[]) => this.sendContextPayload(items)
      ),
      vscode.commands.registerCommand("_antigravityRefined.bridge.updateUiStyle", () =>
        this.pushUiStyleToViews()
      ),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration("antigravityRefined.ui")) {
          this.pushUiStyleToViews();
        }
      })
    );

    void vscode.commands.executeCommand("setContext", "antigravityRefined.viewVisible", false);
    this.tryAcquireManager();
  }

  public getManager(): AntigravityCommentsManager | undefined {
    return this.manager;
  }

  public isUnhooked(): boolean {
    return this.unhooked && !this.manager;
  }

  public isViewVisible(): boolean {
    if (this.mainView && typeof this.mainView.visible === "boolean") {
      return this.mainView.visible;
    }
    return this.viewVisible;
  }

  public isChatFocused(): boolean {
    return this.chatFocused;
  }

  public tryAcquireManager(): AntigravityCommentsManager | undefined {
    if (this.manager) return this.manager;

    const g = globalThis as Record<symbol, unknown>;
    const candidate = g[Symbol.for(API_SLOT)];
    if (isCommentsManager(candidate)) {
      this.bindManager(candidate);
      return candidate;
    }

    if (!this.waiting && !this.unhooked) {
      this.awaitActivation();
    }
    return undefined;
  }

  private bindManager(manager: AntigravityCommentsManager): void {
    this.manager = manager;
    this.unhooked = false;
    this.disposables.push(
      manager.api.onDidRegisterView((view) => {
        if (isMainChatView(view)) {
          this.bindMainView(view);
        }
      })
    );
    const existingMain = manager.api.views.find(isMainChatView);
    if (existingMain) {
      this.bindMainView(existingMain);
    }
    this.onManagerEmitter.fire(manager);
  }

  private bindMainView(view: AntigravityView): void {
    for (const d of this.viewDisposables) d.dispose();
    this.viewDisposables.length = 0;

    this.mainView = view;
    this.setViewVisible(Boolean(view.visible));

    const webviewView = view.view;
    if (webviewView && isFn(webviewView.onDidChangeVisibility)) {
      this.viewDisposables.push(
        webviewView.onDidChangeVisibility(() => {
          this.setViewVisible(webviewView.visible);
          if (!webviewView.visible) {
            this.chatFocused = false;
          }
        })
      );
    }

    if (isFn(view.api.onWebviewFocused)) {
      this.viewDisposables.push(
        view.api.onWebviewFocused(() => {
          this.chatFocused = true;
        })
      );
    }

    const webview = view.webview ?? webviewView?.webview;
    if (webview && isFn(webview.onDidReceiveMessage)) {
      this.viewDisposables.push(
        webview.onDidReceiveMessage((msg: unknown) => {
          if (
            typeof msg === "object" &&
            msg !== null &&
            (msg as { type?: unknown }).type === "antigravityWebviewBlurred"
          ) {
            this.chatFocused = false;
          }
        })
      );
    }

    void Promise.resolve(view.ready)
      .then(() => {
        if (this.mainView === view) {
          this.pushUiStyleToView(view);
        }
      })
      .catch(() => undefined);
  }

  private setViewVisible(visible: boolean): void {
    this.viewVisible = visible;
    void vscode.commands.executeCommand("setContext", "antigravityRefined.viewVisible", visible);
  }

  private awaitActivation(): void {
    const ext = vscode.extensions.getExtension(ANTIGRAVITY_ID);
    if (!ext || this.waiting) return;

    this.waiting = true;
    const stopPoll = (): void => {
      if (this.pollTimer) {
        clearInterval(this.pollTimer);
        this.pollTimer = undefined;
      }
    };

    const settle = (): void => {
      if (!this.waiting) return;
      this.waiting = false;
      stopPoll();
      const g = globalThis as Record<symbol, unknown>;
      const candidate = g[Symbol.for(API_SLOT)];
      if (isCommentsManager(candidate)) {
        this.bindManager(candidate);
      } else {
        this.unhooked = true;
      }
      this.onSettled();
    };

    const started = Date.now();
    this.pollTimer = setInterval(() => {
      const g = globalThis as Record<symbol, unknown>;
      if (isCommentsManager(g[Symbol.for(API_SLOT)])) {
        settle();
      } else if (Date.now() - started > POLL_TIMEOUT_MS) {
        stopPoll();
      }
    }, POLL_MS);

    Promise.resolve(ext.activate()).then(settle, settle);
  }

  public pushUiStyleToViews(): void {
    const views = this.manager?.api.views.filter(isMainChatView) ?? [];
    for (const view of views) {
      this.pushUiStyleToView(view);
    }
  }

  private pushUiStyleToView(view: AntigravityView): void {
    const payload = {
      type: "antigravityRefined:uiConfig",
      config: readUiStyleConfig(),
    };
    try {
      if (isFn(view.postControlMessage)) {
        void view.postControlMessage(payload);
      } else if (view.webview) {
        void view.webview.postMessage(payload);
      }
    } catch {
      // View might be tearing down.
    }
  }

  public async focusInput(): Promise<boolean> {
    const manager = this.tryAcquireManager();
    const view = this.mainView ?? manager?.api.views.find(isMainChatView);
    if (manager && view) {
      try {
        if (isFn(manager.api.focusChatView)) {
          await manager.api.focusChatView(view);
          this.chatFocused = true;
          return true;
        }
        view.focus?.();
        await view.ready;
        await view.api.sendCommand?.({ commandId: "focusInput" });
        this.chatFocused = true;
        return true;
      } catch {
        // Fallback below
      }
    }

    try {
      await vscode.commands.executeCommand("antigravity.panel.focus");
      await vscode.commands.executeCommand("antigravity.toggleChatFocus", "focus");
      this.chatFocused = true;
      return true;
    } catch {
      return false;
    }
  }

  public async newConversation(): Promise<boolean> {
    try {
      await vscode.commands.executeCommand("antigravity.startNewConversation");
      this.chatFocused = true;
      return true;
    } catch {
      const view = this.mainView ?? this.manager?.api.views.find(isMainChatView);
      if (view && this.manager?.api.newConversation) {
        await this.manager.api.newConversation();
        this.chatFocused = true;
        return true;
      }
      return false;
    }
  }

  public async sendContextPayload(items: ContextPayloadItem[]): Promise<boolean> {
    if (!items || items.length === 0) return false;

    try {
      await vscode.commands.executeCommand("antigravity.addContext", items);
      await this.focusInput();
      return true;
    } catch {
      // Fallback: preserve user's clipboard while pasting text representation
      const fallbackText = items
        .map((item) => {
          if (typeof item === "string") return item;
          if (item.type === "text") return item.text;
          if (item.type === "file") {
            return item.range
              ? `${item.uri}#L${item.range.startLineNumber}-L${item.range.endLineNumber}`
              : item.uri;
          }
          return item.selectionContent ?? "";
        })
        .filter(Boolean)
        .join("\n");

      if (!fallbackText) return false;

      let previousClipboard: string | undefined;
      try {
        previousClipboard = await vscode.env.clipboard.readText();
        await vscode.env.clipboard.writeText(fallbackText);
        const focused = await this.focusInput();
        if (!focused) return false;
        await vscode.commands.executeCommand("editor.action.clipboardPasteAction");
        return true;
      } catch {
        return false;
      } finally {
        if (previousClipboard !== undefined) {
          try {
            await vscode.env.clipboard.writeText(previousClipboard);
          } catch {
            // ignore clipboard restore failure
          }
        }
      }
    }
  }

  public dispose(): void {
    this.waiting = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = undefined;
    }
    for (const d of this.viewDisposables) d.dispose();
    for (const d of this.disposables) d.dispose();
  }
}
