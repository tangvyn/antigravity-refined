# Changelog

All notable changes to **Antigravity Refined** will be documented in this file.

## [0.1.0] - 2026-12-06

### Added
- **Top-Right Editor Title Icon**: Official `menus["editor/title"]` entry next to Split Editor Right with **0ms zero-reload** switching between monochrome (`#C5C5C5` / `#424242`) and colorful styles, smart 3-state visibility toggling, and `Alt + Click` Control Center.
- **Empty-Window Status Bar Entry**: Right-aligned status bar item showing live patch health and instant access to the Control Center when all editor tabs are closed.
- **Reversible Core Patches**:
  - `antigravityRefined.patch.secondarySideBar` (default `true`): Move Antigravity to VS Code's Secondary Side Bar (VS Code 1.106+).
  - `antigravityRefined.patch.fixViewSwitchFlash` (default `true`): Prevent `300x150` shrunken frame flash when switching back to the Antigravity webview.
  - `antigravityRefined.patch.attachSelection` (default `true`): Automatically attach active editor selection lines to chat messages.
  - `antigravityRefined.patch.commentsFollowConversation` (default `true`): Keep editor comments synced with the active conversation.
- **Auto-Heal & Safe Restoration**: Clean SHA-256 baseline backups, per-anchor graceful degradation, automatic re-patching on upstream updates, and byte-identical restoration on uninstall via `vscode:uninstall`.
- **Keyboard & Context Feeding**:
  - `Ctrl+Alt+A` (`Cmd+Alt+A`) to toggle the Antigravity panel.
  - `Ctrl+;` (`Cmd+;`) for bidirectional Code ⇄ Chat focus ping-pong.
  - Smart right-click `Send to Antigravity` (with `antigravityRefined.lineHasDiagnostics` tracking), submenu actions (`Fix Diagnostics`, `Explain`, `Refactor`, `Reference File & Lines`), Explorer multi-select references, and Terminal selection feeding.
- **Narrow-Sidebar UI Tuning**: Real-time `compactMode` scaling (`0.85x–1.15x`, 0% transform when off) and native font forwarding via `bridge.js` `setTheme`.
- **Bilingual Support**: English and Simplified Chinese (`package.nls.*.json`, `l10n/bundle.l10n.*.json`).
