export type SubPatchState = "on" | "off" | "native" | "incompatible" | "missing";

export interface PatchWanted {
  sideBar: boolean;
  apiHook: boolean;
  frameHold: boolean;
  uiStyle: boolean;
}

export interface UiStyleConfig {
  fontSize: number;
  codeFontSize: number;
  lineHeight: number;
  compactMode: boolean;
  fontFamily: string;
  codeFontFamily: string;
}

export interface InstallInfo {
  dir: string;
  version: string;
}

export interface HostPatchResult {
  code: string;
  states: {
    sideBarHost: SubPatchState;
    apiHook: SubPatchState;
    frameHold: SubPatchState;
    uiStyle: SubPatchState;
  };
  degraded: string[];
}

export interface ReconcileResult {
  version: string;
  dir: string;
  manifest: SubPatchState;
  sideBarHost: SubPatchState;
  apiHook: SubPatchState;
  frameHold: SubPatchState;
  uiStyle: SubPatchState;
  wrote: boolean;
  degraded: string[];
}

export interface BackupFileRecord {
  sha256: string;
  size: number;
}

export interface BackupManifest {
  version: string;
  createdAt: string;
  files: Record<string, BackupFileRecord>;
}
