import type { SubPatchState } from "./types";

export const VIEW_ID = "antigravity.panel";
export const SECONDARY = "secondarySidebar";
export const MARK = "antigravityRefined";

type JsonObject = Record<string, unknown>;

interface MovedRecord {
  movedFrom: string;
  index: number;
}

interface ContainerSite {
  containers: JsonObject;
  location: string;
  list: unknown[];
  index: number;
  entry: JsonObject;
}

function asObject(x: unknown): JsonObject | undefined {
  return typeof x === "object" && x !== null && !Array.isArray(x) ? (x as JsonObject) : undefined;
}

function findSite(manifest: unknown): ContainerSite | undefined {
  const contributes = asObject(asObject(manifest)?.contributes);
  const views = asObject(contributes?.views);
  const containers = asObject(contributes?.viewsContainers);
  if (!views || !containers) return undefined;

  const containerId = Object.keys(views).find((key) => {
    const list = views[key];
    return Array.isArray(list) && list.some((v) => asObject(v)?.id === VIEW_ID);
  });
  if (containerId === undefined) return undefined;

  for (const location of Object.keys(containers)) {
    const list = containers[location];
    if (!Array.isArray(list)) continue;
    const index = list.findIndex((e) => asObject(e)?.id === containerId);
    const entry = asObject(list[index]);
    if (entry) return { containers, location, list, index, entry };
  }
  return undefined;
}

function readMovedRecord(entry: JsonObject): MovedRecord | undefined {
  const mark = asObject(entry[MARK]);
  if (mark && typeof mark.movedFrom === "string" && typeof mark.index === "number") {
    return { movedFrom: mark.movedFrom, index: mark.index };
  }
  return undefined;
}

function ensureListAt(containers: JsonObject, location: string): unknown[] {
  const list = containers[location];
  if (Array.isArray(list)) return list;
  const created: unknown[] = [];
  containers[location] = created;
  return created;
}

/** Inspects whether the container holding `antigravity.panel` is native, moved, or missing. */
export function manifestState(manifest: unknown): SubPatchState {
  const site = findSite(manifest);
  if (!site) return "missing";
  if (site.location !== SECONDARY) return "off";
  return readMovedRecord(site.entry) ? "on" : "native";
}

/** Strips the `antigravityRefined` movement mark back to native position. */
export function stripManifestToNative(manifest: unknown): boolean {
  const site = findSite(manifest);
  if (!site) return false;
  const moved = readMovedRecord(site.entry);
  if (!moved) return false;

  const entry = { ...site.entry };
  delete entry[MARK];

  if (site.location !== SECONDARY) {
    site.list[site.index] = entry;
    return true;
  }

  site.list.splice(site.index, 1);
  if (site.list.length === 0) {
    delete site.containers[SECONDARY];
  }
  const home = ensureListAt(site.containers, moved.movedFrom);
  home.splice(Math.min(moved.index, home.length), 0, entry);
  return true;
}

/**
 * Moves the Antigravity view container to `secondarySidebar` (`on = true`)
 * or restores it to its original location (`on = false`).
 */
export function setManifest(manifest: unknown, on: boolean): boolean {
  const site = findSite(manifest);
  if (!site) return false;

  if (on) {
    if (site.location === SECONDARY) {
      return false;
    }
    site.list.splice(site.index, 1);
    ensureListAt(site.containers, SECONDARY).push({
      ...site.entry,
      [MARK]: { movedFrom: site.location, index: site.index },
    });
    return true;
  }

  return stripManifestToNative(manifest);
}

/** Serializes `manifest` while preserving original indentation and trailing newline. */
export function serializeManifest(manifest: unknown, rawTemplate: string): string {
  const indent = /\n([ \t]+)"/.exec(rawTemplate)?.[1] ?? "\t";
  return JSON.stringify(manifest, null, indent) + (rawTemplate.endsWith("\n") ? "\n" : "");
}
