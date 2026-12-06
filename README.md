# Antigravity Refined

English | [简体中文](README.zh-CN.md)

> **All-in-one VS Code enhancement & reversible patch suite for Google Antigravity** (`antigravity-refined`): top-right editor toggle icon with 0ms monochrome/colorful switching, smart 3-state visibility toggling, secondary sidebar migration, anti-flash protection, bidirectional code-to-chat focus ping-pong, and smart diagnostics/context feeding.

> [!NOTE]
> **Disclaimer**: Antigravity Refined is an independent, unofficial community enhancement extension for Google Antigravity (`google.google-antigravity`). It is not affiliated with, maintained by, or endorsed by Google.

---

## Installation

- **VS Code Marketplace**: Install directly from the [Antigravity Refined Marketplace page](https://marketplace.visualstudio.com/items?itemName=tangvyn.antigravity-refined)
- **Quick Open (`Ctrl+P` / `Cmd+P`)**:
  ```text
  ext install tangvyn.antigravity-refined
  ```
- **Manual `.vsix`**: Download the latest release package from [GitHub Releases](https://github.com/tangvyn/antigravity-refined/releases) and run:
  ```powershell
  code --install-extension antigravity-refined-0.1.0.vsix
  ```

---

## Features

### 1. Native-Style Top-Right Editor Title Icon
- Uses VS Code's official `menus["editor/title"]` API positioned right next to **Split Editor Right** — **zero edits to VS Code core workbench files**, so VS Code never shows "Your installation appears to be corrupt".
- **0ms Zero-Reload Icon Switcher**:
  - **Monochrome (`monochrome`, default)**: Minimalist `16x16` stroke icon adapting to dark (`#C5C5C5`) and light (`#424242`) themes.
  - **Colorful (`colorful`)**: Four-color gradient brand icon.
  - Switching between styles applies instantaneously without reloading the window.
- **Smart 3-State Left Click**:
  1. Secondary side bar closed → opens the bar, activates Antigravity, and focuses the chat input.
  2. Secondary side bar open on another view (e.g., Outline / Codex) → switches directly to Antigravity and focuses the chat input without closing the bar.
  3. Antigravity currently visible → collapses the sidebar and returns focus to the active editor.
- **`Alt + Click` Quick Action**: Opens the grouped **Control Center** by default (or starts a new conversation when configured).
- **Empty-Window Status Bar Entry**: Stays accessible in the bottom-right status bar even when all editor tabs are closed, displaying live patch health status.

### 2. Four Out-of-the-Box Reversible Patches & Auto-Heal
- `antigravityRefined.patch.secondarySideBar` (default `true`): Moves Antigravity to VS Code's Secondary Side Bar (VS Code 1.106+) and cleans up the primary Activity Bar.
- `antigravityRefined.patch.fixViewSwitchFlash` (default `true`): Eliminates the `300x150` shrunken frame flash when switching back to the Antigravity webview.
- `antigravityRefined.patch.attachSelection` (default `true`): Automatically attaches active editor selection lines to the next chat message.
- `antigravityRefined.patch.commentsFollowConversation` (default `true`): Moves editor review comments along with the currently active chat conversation.
- **Safety & Auto-Heal**:
  - Verifies and stores a clean SHA-256 baseline backup before patching.
  - Watches for `google.google-antigravity` updates and automatically re-applies enabled patches.
  - Graceful per-anchor degradation if an upstream update changes a target anchor.
  - Automatic byte-identical restoration on uninstall via `vscode:uninstall`.

### 3. Productivity & UI Enhancements
- **Code ⇄ Chat Focus Ping-Pong (`Ctrl+;` / `Cmd+;`)**: Jumps from code to the Antigravity input while saving your exact document URI, selection, and `viewColumn`; pressing `Ctrl+;` again returns cleanly to the editor while keeping the sidebar open.
- **Minimal Context Menu & Smart Diagnostics Feeding**:
  - Keeps only one smart top-level item (`Send to Antigravity`) in `editor/context`, visible when text is selected or the cursor line has Error/Warning diagnostics.
  - Groups `Fix Diagnostics`, `Explain Selected Code`, `Refactor / Optimize Selected Code`, and `Reference Current File & Lines Only` inside a neat `Antigravity Refined` submenu.
- **Explorer & Terminal Integration**: Multi-select files/folders in Explorer or send selected terminal output directly to chat without clobbering your clipboard.
- **Narrow-Sidebar UI Tuning**: Real-time `compactMode` scaling (clamped safely to `0.85x–1.15x`; 0% transform and pixel-sharp native rendering when off) plus native font family forwarding via `bridge.js` `setTheme`.

---

## Keyboard Shortcuts

| Action | Windows / Linux | macOS |
| :--- | :--- | :--- |
| Toggle Antigravity Panel | `Ctrl+Alt+A` | `Cmd+Alt+A` |
| Switch Focus Between Code & Chat | `Ctrl+;` | `Cmd+;` |

---

## Key Settings (`antigravityRefined.*`)

| Setting | Default | Description |
| :--- | :--- | :--- |
| `antigravityRefined.icon.style` | `"monochrome"` | Top-right icon style (`monochrome` / `colorful`, 0ms switch) |
| `antigravityRefined.icon.altClickBehavior` | `"controlCenter"` | `Alt + Click` action (`controlCenter` / `newConversation`) |
| `antigravityRefined.statusBar.clickBehavior` | `"controlCenter"` | Status bar click action (`controlCenter` / `togglePanel`) |
| `antigravityRefined.patch.secondarySideBar` | `true` | Move Antigravity to the Secondary Side Bar |
| `antigravityRefined.patch.fixViewSwitchFlash` | `true` | Prevent `300x150` webview flash on view switch |
| `antigravityRefined.patch.attachSelection` | `true` | Automatically attach selected lines to chat |
| `antigravityRefined.patch.commentsFollowConversation` | `true` | Keep editor comments synced with active conversation |
| `antigravityRefined.ui.compactMode` | `false` | Narrow-sidebar compact viewport scaling (off = native 100%) |
| `antigravityRefined.ui.fontSize` | `0` | Scale baseline relative to `13px` (`0` = native, clamped `0.85x–1.15x`) |
| `antigravityRefined.ui.fontFamily` / `codeFontFamily` | `""` | Forwarded natively through `bridge.js` `setTheme` |

> **Cross-origin `<iframe>` note**: Google Antigravity renders its chat UI inside a cross-origin `<iframe>` served by the local `agy` backend. Because outer webview CSS cannot pierce cross-origin iframe DOM nodes directly, chat typography density uses safe outer-frame scaling and native `setTheme` font forwarding.

---

## Patch Safety & Restoration

- All modifications to `google.google-antigravity` use self-contained `/*ar:...*/` / `<!--ar:...-->` markers and an `antigravityRefined` manifest record.
- Run **Antigravity Refined: Restore Official Original Files** from the Control Center or Command Palette at any time to revert byte-for-byte.
- Uninstalling **Antigravity Refined** triggers the standalone `vscode:uninstall` hook (`dist/uninstall.js`, zero `vscode` dependency) to restore native files automatically.

---

## Build, Test & Package

```powershell
npm install
npm run typecheck
npm test
npm run package
```

Install the generated `.vsix` package:

```powershell
code --install-extension antigravity-refined-0.1.0.vsix
```

---

## License

MIT (see [LICENSE](LICENSE))
