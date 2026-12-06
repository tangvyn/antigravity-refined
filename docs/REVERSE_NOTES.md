# Google Antigravity Architecture & Patch Anchors

> Technical reference notes extracted from `google.google-antigravity` (`1.14.0`) for **Antigravity Refined**.

---

## 1. Extension Metadata

| Item | Value |
| :--- | :--- |
| Target Extension ID | `google.google-antigravity` |
| ViewContainer ID | `antigravity-sidebar` |
| View ID | `antigravity.panel` |
| Native Container Location | `activitybar` (index `0`) |
| Native Icon Asset | `img/logo.svg` (`viewBox="0 0 113 113"`) |
| Built-in Commands | `antigravity.panel.focus`, `antigravity.startNewConversation`, `antigravity.toggleChatFocus` (`"focus"` / `"close"`), `antigravity.addContext`, `antigravity.insertSnippet`, `antigravity.addFileToChat`, `antigravity.insertTerminalSnippet`, `antigravity.explainAndFixProblem`, `antigravity.openConversation` |
| Built-in Context Keys | `antigravity.chatFocused`, `antigravity.agentRunning`, `antigravity.hasActiveDiff`, `antigravity.sideBySideReviewPending` |

---

## 2. Reversible Patch Anchors

All modifications to `google.google-antigravity` are strictly reversible and self-contained:

1. **Manifest (`package.json`)**:
   - Moves `antigravity-sidebar` from `contributes.viewsContainers.activitybar` to `contributes.viewsContainers.secondarySidebar` while recording `{ "movedFrom": ..., "index": ... }` under the `antigravityRefined` property.
   - Restoring removes the `antigravityRefined` record, places the container back at its original index, and deletes `secondarySidebar` when empty.
2. **Host Code (`extension.js`, read/written in `latin1` to preserve every non-ASCII byte)**:
   - **SideBar Host Seed (`/*ar:ssb*/.../*ar:ssbEnd*/`)**: Anchored on `viewId:"antigravity.panel"` inside the naming object literal before `viewLocation:"sidebar"`.
   - **Runtime API Hook (`/*ar:api*/.../*ar:apiEnd*/`)**: Anchored inside the unique `.CommentsManager=class{constructor(...){` declaration to expose the in-process `CommentsManager` & `ExtensionApiImpl` via `globalThis[Symbol.for("antigravityRefined.commentsManager")]`.
   - **Frame Hold (`<!--ar:hold-->...<!--ar:holdEnd-->`)**: Anchored immediately after `<iframe id="jetski-frame"...></iframe>` to prevent the `300x150` shrunken flash when switching away and back to the webview container.
   - **UI Style Injection (`<!--ar:ui-->...<!--ar:uiEnd-->`)**: Anchored immediately after `</iframe>` to listen for `antigravityRefined:uiConfig` control messages and apply live narrow-sidebar viewport scaling and CSS variables.

---

## 3. Webview HTML, CSP & Cross-Origin `<iframe>` Protocol

### 3.1 Outer Webview CSP
```text
Content-Security-Policy:
default-src 'none';
frame-src ${b} https: http:;
script-src ${a.cspSource} 'unsafe-inline';
style-src ${a.cspSource} 'unsafe-inline';
connect-src ${h};
```
- Because both `style-src` and `script-src` permit `'unsafe-inline'`, `<style id="antigravity-refined-ui">` and lightweight inline scripts work cleanly without extra nonce injection.
- Injected fragments sit inside a JS template literal in `extension.js` and therefore must not contain backticks, `${`, backslashes, or unescaped breaking quotes.

### 3.2 `bridge.js` Theme & Font Channel
- `#jetski-frame` hosts a cross-origin page served by the local `agy` backend (`http://127.0.0.1:<port>/...`).
- Browser same-origin isolation prevents outer webview CSS from styling internal iframe DOM elements directly.
- `bridge.js` observes `document.body` (`class`, `style`, `data-vscode-theme-kind`, `data-vscode-theme-name`) and `document.documentElement` (`style`) via `MutationObserver`, forwarding `--vscode-*` colors and `--vscode-font-family` / `--vscode-editor-font-family` into `#jetski-frame` via `kp.setTheme(...)`.
- Accordingly, `ui.compactMode` / `ui.fontSize` control outer container viewport scaling (`[0.85, 1.15]`, zero transform by default), while `ui.fontFamily` / `ui.codeFontFamily` propagate natively through `--vscode-font-family` / `--vscode-editor-font-family`.

### 3.3 In-Process Host Chain
Through `CommentsManager`, the runtime bridge accesses:
- `manager.api.views` (`JetskiInstance[]`), where `type === "main"` provides `visible`, `view.onDidChangeVisibility`, `postControlMessage(...)`, and RPC methods (`sendCommand`, `addFileComment`, `deleteFileComment`, `getUrl`, `onDidChangeUrl`, `onDidSendChatMessage`, `onWebviewFocused`).
- `antigravity.addContext` handles strings, `{ type: "text" }`, `{ type: "file", uri, range }`, and `{ type: "terminal", processId, name, selectionContent }` directly without touching the system clipboard.

### 3.4 VS Code Manifest Cache
VS Code caches installed extension manifests at `<userData>/CachedProfilesData/<profile>/extensions.user[.<lang>].cache`. Clearing those cache files before and after rewriting `package.json` ensures layout changes apply in a single window reload.
