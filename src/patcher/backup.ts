import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { hasAnyHostPatchMarkers, stripHostToNative } from "./hostPatch";
import { MARK, serializeManifest, stripManifestToNative } from "./manifestPatch";
import type { BackupManifest } from "./types";

export function sha256(content: Buffer | string, encoding: BufferEncoding = "utf8"): string {
  const buf = typeof content === "string" ? Buffer.from(content, encoding) : content;
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function readBackupManifest(backupDir: string): BackupManifest | undefined {
  try {
    const raw = fs.readFileSync(path.join(backupDir, "backup-manifest.json"), "utf8");
    const parsed = JSON.parse(raw) as BackupManifest;
    if (parsed && typeof parsed.version === "string" && parsed.files) {
      return parsed;
    }
    return undefined;
  } catch {
    return undefined;
  }
}

function verifyBackupDir(backupDir: string): boolean {
  const manifest = readBackupManifest(backupDir);
  if (!manifest) return false;

  for (const [name, rec] of Object.entries(manifest.files)) {
    const filePath = path.join(backupDir, name);
    if (!fs.existsSync(filePath)) return false;
    const buf = fs.readFileSync(filePath);
    if (buf.length !== rec.size || sha256(buf) !== rec.sha256) {
      return false;
    }
  }
  return true;
}

/**
 * Ensures a clean, marker-free baseline backup exists for `version`.
 * Even if the install currently on disk already carries `ar:` patches,
 * all markers are stripped in memory before writing the backup so patched bytes
 * are never stored as "original".
 */
export function ensureCleanBackup(
  backupRoot: string,
  installDir: string,
  version: string
): BackupManifest {
  const versionDir = path.join(backupRoot, version);
  if (verifyBackupDir(versionDir)) {
    return readBackupManifest(versionDir)!;
  }

  fs.mkdirSync(versionDir, { recursive: true });

  const pkgPath = path.join(installDir, "package.json");
  const rawPkg = fs.readFileSync(pkgPath, "utf8");
  const parsedPkg = JSON.parse(rawPkg) as { main?: string };

  let cleanPkg = rawPkg;
  if (rawPkg.includes(MARK)) {
    const cloned = JSON.parse(rawPkg) as unknown;
    if (stripManifestToNative(cloned)) {
      cleanPkg = serializeManifest(cloned, rawPkg);
    }
  }

  const hostRel = typeof parsedPkg.main === "string" ? parsedPkg.main : "extension.js";
  const hostPath = path.join(installDir, hostRel);
  const files: BackupManifest["files"] = {};

  const pkgBuf = Buffer.from(cleanPkg, "utf8");
  fs.writeFileSync(path.join(versionDir, "package.json"), pkgBuf);
  files["package.json"] = { sha256: sha256(pkgBuf), size: pkgBuf.length };

  if (fs.existsSync(hostPath)) {
    const rawHost = fs.readFileSync(hostPath, "latin1");
    const cleanHost = hasAnyHostPatchMarkers(rawHost) ? stripHostToNative(rawHost) : rawHost;
    const hostBuf = Buffer.from(cleanHost, "latin1");
    const hostBackupName = path.basename(hostRel);
    fs.writeFileSync(path.join(versionDir, hostBackupName), hostBuf);
    files[hostBackupName] = { sha256: sha256(hostBuf), size: hostBuf.length };
  }

  const backupManifest: BackupManifest = {
    version,
    createdAt: new Date().toISOString(),
    files,
  };
  fs.writeFileSync(
    path.join(versionDir, "backup-manifest.json"),
    JSON.stringify(backupManifest, null, 2),
    "utf8"
  );
  return backupManifest;
}

/** Verifies whether `backupRoot/<version>` exists, is intact, and matches expected SHA-256 hashes. */
export function verifyBackupAgainstClean(
  backupRoot: string,
  version: string,
  cleanPkg: string,
  cleanHost?: { fileName: string; content: string }
): boolean {
  const versionDir = path.join(backupRoot, version);
  if (!verifyBackupDir(versionDir)) return false;
  const manifest = readBackupManifest(versionDir);
  if (!manifest) return false;

  const pkgRec = manifest.files["package.json"];
  if (!pkgRec || pkgRec.sha256 !== sha256(cleanPkg, "utf8")) return false;

  if (cleanHost) {
    const hostRec = manifest.files[cleanHost.fileName];
    if (!hostRec || hostRec.sha256 !== sha256(cleanHost.content, "latin1")) return false;
  }
  return true;
}
