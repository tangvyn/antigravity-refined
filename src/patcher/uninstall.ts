import * as path from "path";
import { findInstalls } from "./antigravity";
import { restoreInstallToNative } from "./engine";

// Runs in plain Node via VS Code's `vscode:uninstall` lifecycle hook.
// Must remain 100% free of `vscode` imports.
const extensionsRoot = path.dirname(path.dirname(__dirname));

for (const install of findInstalls([extensionsRoot])) {
  try {
    restoreInstallToNative(install.dir, install.version);
  } catch {
    // Best-effort restore on uninstall.
  }
}
