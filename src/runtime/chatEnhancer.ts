import * as vscode from "vscode";
import {
  AntigravityBridge,
  type AntigravityCommentsManager,
  type AntigravityView,
  isMainChatView,
} from "./bridge";

const COMMENT_PREFIX = "antigravity-refined-selection-";
const SELECTION_NOTE =
  "This is my current selection in the editor, attached automatically. It may or may not relate to this message.";

const SUPPORTED_SCHEMES = new Set(["file", "vscode-remote"]);
const CONVERSATION_ROUTE_RE = /^\/(?:c\/([^/]+))?$/;
const SELECTION_DELAY_MS = 300;
const CONTENT_DELAY_MS = 1000;
const OBSERVE_MS = 500;

export interface ChatBehaviorConfig {
  attachSelection: boolean;
  commentsFollowConversation: boolean;
}

interface AttachedEntry {
  id: string;
  fileUri: string;
  key: string;
  content: string;
  seen: boolean;
}

interface SelectionTarget {
  fileUri: string;
  content: string;
  startLine: number;
  endLine: number;
  key: string;
}

function asObject(x: unknown): Record<string, unknown> | undefined {
  return typeof x === "object" && x !== null && !Array.isArray(x)
    ? (x as Record<string, unknown>)
    : undefined;
}

function parseJson(raw: string): Record<string, unknown> | undefined {
  try {
    return asObject(JSON.parse(raw));
  } catch {
    return undefined;
  }
}

function idOf(comment: unknown): string | undefined {
  const id = asObject(comment)?.commentId;
  return typeof id === "string" ? id : undefined;
}

function isOurs(id: string): boolean {
  return id.startsWith(COMMENT_PREFIX);
}

function collectFileLists(state: Record<string, unknown> | undefined): Array<{
  scope: string;
  byFile: Record<string, unknown>;
  file: string;
  list: unknown[];
}> {
  const lists: Array<{
    scope: string;
    byFile: Record<string, unknown>;
    file: string;
    list: unknown[];
  }> = [];
  const files = asObject(state?.files);
  for (const [scope, value] of Object.entries(files ?? {})) {
    const byFile = asObject(value);
    if (!byFile) continue;
    for (const [file, list] of Object.entries(byFile)) {
      if (Array.isArray(list)) {
        lists.push({ scope, byFile, file, list });
      }
    }
  }
  return lists;
}

function locateComments(json: string): Map<string, string[]> {
  const scopes = new Map<string, string[]>();
  for (const { scope, list } of collectFileLists(parseJson(json))) {
    for (const id of list.map(idOf)) {
      if (id !== undefined) {
        const cur = scopes.get(id) ?? [];
        cur.push(scope);
        scopes.set(id, cur);
      }
    }
  }
  return scopes;
}

function withoutComments(json: string, drop: (id: string) => boolean): string | undefined {
  const state = parseJson(json);
  const files = asObject(state?.files);
  let removed = false;

  for (const { byFile, file, list } of collectFileLists(state)) {
    const kept = list.filter((c) => {
      const id = idOf(c);
      return id === undefined || !drop(id);
    });
    if (kept.length === list.length) continue;
    removed = true;
    if (kept.length > 0) byFile[file] = kept;
    else delete byFile[file];
  }

  if (!removed || !files) return undefined;
  for (const [scope, byFile] of Object.entries(files)) {
    if (Object.keys(asObject(byFile) ?? {}).length === 0) {
      delete files[scope];
    }
  }
  return JSON.stringify(state);
}

function activeSelectionTarget(): SelectionTarget | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.selection.isEmpty) return undefined;
  const { document, selection } = editor;
  if (!SUPPORTED_SCHEMES.has(document.uri.scheme)) return undefined;

  const start = selection.start.line;
  const end =
    selection.end.character === 0 && selection.end.line > start
      ? selection.end.line - 1
      : selection.end.line;
  const content = document.getText(
    new vscode.Range(start, 0, end, document.lineAt(end).text.length)
  );
  const uri =
    document.uri.scheme === "vscode-remote"
      ? document.uri.with({ scheme: "file", authority: "" })
      : document.uri;
  const fileUri = uri.toString();

  return {
    fileUri,
    content,
    startLine: start,
    endLine: end + 1,
    key: `${fileUri}#${start}-${end}`,
  };
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

class ChatRuntime {
  private readonly subscriptions: vscode.Disposable[] = [];
  private readonly viewSubscriptions: vscode.Disposable[] = [];
  private readonly attached = new Map<string, AttachedEntry>();
  private readonly known = new Set<string>();
  private view: AntigravityView | undefined;
  private route: string | undefined;
  private timer: NodeJS.Timeout | undefined;
  private observerTimer: NodeJS.Timeout | undefined;
  private running: Promise<void> | undefined;
  private again = false;
  private closed = false;
  private moving = false;
  private detaching = false;
  private lastChange = 0;
  private count = 0;

  constructor(
    private readonly manager: AntigravityCommentsManager,
    private behaviors: ChatBehaviorConfig
  ) {
    this.subscriptions.push(
      vscode.window.onDidChangeTextEditorSelection(() => this.schedule(SELECTION_DELAY_MS)),
      vscode.window.onDidChangeActiveTextEditor(() => this.schedule(SELECTION_DELAY_MS)),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document === vscode.window.activeTextEditor?.document) {
          this.schedule(CONTENT_DELAY_MS);
        }
      }),
      manager.api.onDidRegisterView((view) => {
        if (isMainChatView(view)) void this.bind(view);
      })
    );

    const main = manager.api.views.find(isMainChatView);
    if (main) void this.bind(main);
  }

  public set(next: ChatBehaviorConfig): void {
    const prev = this.behaviors;
    if (
      prev.attachSelection === next.attachSelection &&
      prev.commentsFollowConversation === next.commentsFollowConversation
    ) {
      return;
    }
    this.behaviors = next;
    if (prev.attachSelection && !next.attachSelection) this.detaching = true;
    if (!prev.commentsFollowConversation && next.commentsFollowConversation) this.moving = true;
    this.schedule(0);
  }

  private async bind(view: AntigravityView): Promise<void> {
    for (const d of this.viewSubscriptions) d.dispose();
    this.viewSubscriptions.length = 0;

    this.view = view;
    this.route = undefined;
    try {
      await view.ready;
    } catch {
      return;
    }
    if (this.closed || this.view !== view) return;

    this.viewSubscriptions.push(
      view.api.onDidChangeUrl((e) => {
        if (typeof e?.path === "string") this.route = e.path;
        this.moving = true;
        this.schedule(0);
      }),
      view.api.onDidSendChatMessage(() => this.schedule(SELECTION_DELAY_MS))
    );

    try {
      const url = await view.api.getUrl({});
      if (this.view === view && this.route === undefined) {
        this.route = typeof url?.path === "string" ? url.path : undefined;
      }
    } catch {
      // Wait for next route change
    }

    this.moving = true;
    this.schedule(0);
  }

  private schedule(delay: number): void {
    if (this.closed) return;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.run();
    }, delay);
  }

  private run(): Promise<void> {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = (async () => {
      try {
        do {
          this.again = false;
          try {
            await this.pass();
          } catch {
            // View torn down mid-call; next event triggers a fresh pass.
          }
        } while (this.again && !this.closed);
      } finally {
        this.running = undefined;
      }
    })();
    return this.running;
  }

  private async pass(): Promise<void> {
    if (this.detaching) {
      this.detaching = false;
      await this.detach();
    }
    const view = this.view;
    const route = this.route;
    if (this.closed || !view || route === undefined) return;

    const live = this.editorComments();
    if (this.moving) {
      this.moving = false;
      if (this.behaviors.commentsFollowConversation) {
        await this.follow(view, route, live);
      }
    }
    if (this.behaviors.attachSelection) {
      await this.attach(view, route);
    }
  }

  private markChanged(): void {
    this.lastChange = Date.now();
  }

  private async settled(): Promise<void> {
    const wait = this.lastChange + OBSERVE_MS - Date.now();
    if (wait > 0) await sleep(wait);
  }

  private editorComments(): Map<string, [unknown, unknown]> {
    const live = new Map<string, [unknown, unknown]>();
    for (const thread of this.manager.threads) {
      for (const comment of thread?.comments ?? []) {
        const id = idOf(comment);
        if (id === undefined) continue;
        live.set(id, [thread, comment]);
        this.known.add(id);
      }
    }
    return live;
  }

  private async follow(
    view: AntigravityView,
    route: string,
    live: Map<string, [unknown, unknown]>
  ): Promise<void> {
    const match = CONVERSATION_ROUTE_RE.exec(route);
    if (!match) return;
    const here = match[1];
    const scopes = locateComments(this.manager.api.commentsStateJson);

    const moving = [...live.keys()].filter((id) => {
      const at = scopes.get(id) ?? [];
      return at.length > 0 && (here === undefined || at.length > 1 || at[0] !== here);
    });
    const stale = [...this.known].filter((id) => !live.has(id) && scopes.has(id));
    if (moving.length === 0 && stale.length === 0) return;

    await this.settled();
    const gone = new Set([...moving, ...stale]);
    const cleaned = withoutComments(this.manager.api.commentsStateJson, (id) => gone.has(id));
    if (cleaned !== undefined) {
      await this.manager.api.broadcastComments({ commentsStateJson: cleaned });
      this.markChanged();
    }
    for (const id of moving) {
      const pair = live.get(id);
      if (!pair) continue;
      await this.manager.addCommentToView(view, pair[0], pair[1]);
      this.markChanged();
    }
  }

  private pruneAttached(): void {
    const held = locateComments(this.manager.api.commentsStateJson);
    for (const [route, entry] of this.attached) {
      if (held.has(entry.id)) entry.seen = true;
      else if (entry.seen) this.attached.delete(route);
    }
  }

  private async attach(view: AntigravityView, route: string): Promise<void> {
    this.pruneAttached();
    const want = activeSelectionTarget();
    const held = this.attached.get(route);

    if (held && want?.key === held.key && want.content === held.content) {
      return;
    }

    if (held) {
      this.attached.delete(route);
      await view.api.deleteFileComment({ fileUri: held.fileUri, commentId: held.id });
      this.markChanged();
    }

    if (!want || this.closed || this.view !== view || this.route !== route) {
      return;
    }

    const id = `${COMMENT_PREFIX}${Date.now().toString(36)}-${++this.count}`;
    await view.api.addFileComment({
      fileUri: want.fileUri,
      commentId: id,
      comment: SELECTION_NOTE,
      selection: {
        content: want.content,
        startLine: want.startLine,
        endLine: want.endLine,
      },
    });
    this.markChanged();

    this.attached.set(route, {
      id,
      fileUri: want.fileUri,
      key: want.key,
      content: want.content,
      seen: false,
    });

    if (this.observerTimer) clearTimeout(this.observerTimer);
    this.observerTimer = setTimeout(() => {
      this.observerTimer = undefined;
      if (!this.closed) void this.run();
    }, OBSERVE_MS);
  }

  private async detach(): Promise<void> {
    const view = this.view;
    const held = this.route === undefined ? undefined : this.attached.get(this.route);
    this.attached.clear();

    try {
      if (view && held) {
        await view.api.deleteFileComment({ fileUri: held.fileUri, commentId: held.id });
        this.markChanged();
      }
    } catch {
      // ignore if view is already gone
    }

    await this.settled();
    const cleaned = withoutComments(this.manager.api.commentsStateJson, isOurs);
    if (cleaned !== undefined) {
      try {
        await this.manager.api.broadcastComments({ commentsStateJson: cleaned });
      } catch {
        // ignore if view is gone
      }
    }
  }

  public async close(): Promise<void> {
    if (this.closed) return;
    const shouldDetach = this.behaviors.attachSelection;
    this.closed = true;
    if (this.timer) clearTimeout(this.timer);
    if (this.observerTimer) clearTimeout(this.observerTimer);
    for (const d of [...this.subscriptions, ...this.viewSubscriptions]) {
      d.dispose();
    }
    await this.running;
    if (shouldDetach) await this.detach();
  }
}

/** Coordinates `attachSelection` and `commentsFollowConversation` against the hooked manager. */
export class ChatEnhancer implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private runtime: ChatRuntime | undefined;
  private wanted: ChatBehaviorConfig = {
    attachSelection: false,
    commentsFollowConversation: false,
  };

  constructor(private readonly bridge: AntigravityBridge) {
    this.disposables.push(
      bridge.onDidAcquireManager((manager) => {
        if ((this.wanted.attachSelection || this.wanted.commentsFollowConversation) && !this.runtime) {
          this.runtime = new ChatRuntime(manager, this.wanted);
        }
      })
    );
  }

  public update(wanted: ChatBehaviorConfig): void {
    this.wanted = wanted;
    if (!wanted.attachSelection && !wanted.commentsFollowConversation) {
      const current = this.runtime;
      this.runtime = undefined;
      void current?.close();
      return;
    }

    if (this.runtime) {
      this.runtime.set(wanted);
      return;
    }

    const manager = this.bridge.tryAcquireManager();
    if (manager) {
      this.runtime = new ChatRuntime(manager, wanted);
    }
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
    void this.runtime?.close();
    this.runtime = undefined;
  }
}
