import type { HostPatchResult, PatchWanted, SubPatchState } from "./types";

export const API_SLOT = "antigravityRefined.commentsManager";
export const VIEW_ID = "antigravity.panel";
export const FRAME_TAG = '<iframe id="jetski-frame"';
const FRAME_END = "</iframe>";
export const COMMENTS_CLASS = ".CommentsManager=class{";
const CONSTRUCTOR_RE = /constructor\([^)]*\)\{/g;

const NAMING_RE = new RegExp(
  `(viewId:"${VIEW_ID.replace(/\./g, "\\.")}"[^{}]{0,800}?\\bviewLocation:)("sidebar")`,
  "g"
);

// Antigravity Refined markers
const AR_SSB_OPEN = "/*ar:ssb*/";
const AR_SSB_CLOSE = "/*ar:ssbEnd*/";
const AR_SSB_RE = /\/\*ar:ssb\*\/[\s\S]*?\/\*ar:ssbEnd\*\//g;

const AR_API_OPEN = "/*ar:api*/";
const AR_API_CLOSE = "/*ar:apiEnd*/";
const AR_API_RE = /\/\*ar:api\*\/[\s\S]*?\/\*ar:apiEnd\*\//g;

const AR_HOLD_OPEN = "<!--ar:hold-->";
const AR_HOLD_CLOSE = "<!--ar:holdEnd-->";
const AR_HOLD_RE = /<!--ar:hold-->[\s\S]*?<!--ar:holdEnd-->/g;

const AR_UI_OPEN = "<!--ar:ui-->";
const AR_UI_CLOSE = "<!--ar:uiEnd-->";
const AR_UI_RE = /<!--ar:ui-->[\s\S]*?<!--ar:uiEnd-->/g;

const SSB_FRAGMENT = `${AR_SSB_OPEN}"auxiliarybar"||${AR_SSB_CLOSE}`;
const API_FRAGMENT = `${AR_API_OPEN}globalThis[Symbol.for(${JSON.stringify(API_SLOT)})]=this;${AR_API_CLOSE}`;

const COLLAPSED_MEDIA =
  "(min-width:299px) and (max-width:301px) and (min-height:149px) and (max-height:151px)";

// Single-line, zero backticks, zero ${, zero backslashes, double quotes only (safe inside template literals).
const HOLD_FRAGMENT =
  `${AR_HOLD_OPEN}` +
  `<style>@media ${COLLAPSED_MEDIA}{#jetski-frame{width:var(--ar-shown-width,100%)!important;height:var(--ar-shown-height,100%)!important}}</style>` +
  `<script>(function(){var collapsed=matchMedia("${COLLAPSED_MEDIA}");new ResizeObserver(function(){var frame=document.getElementById("jetski-frame");if(!frame||collapsed.matches)return;var w=frame.offsetWidth,h=frame.offsetHeight;if(w>0&&h>0){frame.style.setProperty("--ar-shown-width",w+"px");frame.style.setProperty("--ar-shown-height",h+"px")}}).observe(document.documentElement)})()</script>` +
  `${AR_HOLD_CLOSE}`;

const NON_COLLAPSED_MEDIA =
  "(max-width:298px),(min-width:302px),(max-height:148px),(min-height:152px)";

const UI_FRAGMENT =
  `${AR_UI_OPEN}` +
  `<style id="antigravity-refined-ui"></style>` +
  `<script>(function(){` +
  `var styleEl=document.getElementById("antigravity-refined-ui");` +
  `var root=document.documentElement;` +
  `var collapsed=matchMedia("${COLLAPSED_MEDIA}");` +
  `var origFont=null,origCodeFont=null;` +
  `function apply(cfg){` +
  `if(!cfg||!styleEl)return;` +
  `var compact=!!cfg.compactMode;` +
  `var fs=Number(cfg.fontSize)||0;` +
  `var cfs=Number(cfg.codeFontSize)||0;` +
  `var lh=Number(cfg.lineHeight)||0;` +
  `var scale=1;` +
  `if(compact||fs>0){` +
  `scale=fs>0?fs/13:1;` +
  `if(compact)scale=fs>0?scale*0.94:0.9;` +
  `scale=Math.max(0.85,Math.min(1.15,Math.round(scale*1000)/1000));` +
  `}` +
  `var css="";` +
  `var vars="";` +
  `if(fs>0)vars+="--ar-font-size:"+fs+"px;";` +
  `if(cfs>0)vars+="--ar-code-font-size:"+cfs+"px;";` +
  `if(lh>0)vars+="--ar-line-height:"+lh+";";` +
  `if(vars)css+=":root{"+vars+"}";` +
  `if(Math.abs(scale-1)>=0.001){` +
  `css+="#jetski-frame{transform:scale("+scale+");transform-origin:0 0;}";` +
  `css+="@media ${NON_COLLAPSED_MEDIA}{#jetski-frame{width:calc(100% / "+scale+")!important;height:calc(100% / "+scale+")!important;}}";` +
  `}` +
  `styleEl.textContent=css;` +
  `if(typeof cfg.fontFamily==="string"){` +
  `var ff=cfg.fontFamily.trim();` +
  `if(origFont===null)origFont=root.style.getPropertyValue("--vscode-font-family");` +
  `if(ff)root.style.setProperty("--vscode-font-family",ff);` +
  `else if(origFont)root.style.setProperty("--vscode-font-family",origFont);` +
  `else root.style.removeProperty("--vscode-font-family");` +
  `}` +
  `if(typeof cfg.codeFontFamily==="string"){` +
  `var cff=cfg.codeFontFamily.trim();` +
  `if(origCodeFont===null)origCodeFont=root.style.getPropertyValue("--vscode-editor-font-family");` +
  `if(cff)root.style.setProperty("--vscode-editor-font-family",cff);` +
  `else if(origCodeFont)root.style.setProperty("--vscode-editor-font-family",origCodeFont);` +
  `else root.style.removeProperty("--vscode-editor-font-family");` +
  `}` +
  `requestAnimationFrame(function(){` +
  `var frame=document.getElementById("jetski-frame");` +
  `if(!frame||collapsed.matches)return;` +
  `var w=frame.offsetWidth,h=frame.offsetHeight;` +
  `if(w>0&&h>0){frame.style.setProperty("--ar-shown-width",w+"px");frame.style.setProperty("--ar-shown-height",h+"px");}` +
  `});` +
  `}` +
  `window.addEventListener("message",function(e){` +
  `var d=e&&e.data;` +
  `if(d&&d.type==="antigravityRefined:uiConfig")apply(d.config);` +
  `});` +
  `})()</script>` +
  `${AR_UI_CLOSE}`;

function countNamingSites(js: string): number {
  return js.match(NAMING_RE)?.length ?? 0;
}

function findConstructorSite(js: string): number | undefined {
  const at = js.indexOf(COMMENTS_CLASS);
  if (at < 0 || js.indexOf(COMMENTS_CLASS, at + 1) >= 0) return undefined;
  CONSTRUCTOR_RE.lastIndex = at + COMMENTS_CLASS.length;
  const m = CONSTRUCTOR_RE.exec(js);
  if (!m || /\bclass\b/.test(js.slice(at + COMMENTS_CLASS.length, m.index))) {
    return undefined;
  }
  return m.index + m[0].length;
}

function findFrameEndSite(js: string): number | undefined {
  const at = js.indexOf(FRAME_TAG);
  if (at < 0 || js.indexOf(FRAME_TAG, at + 1) >= 0) return undefined;
  const end = js.indexOf(FRAME_END, at);
  if (end < 0 || /[<`]/.test(js.slice(at + 1, end))) return undefined;
  return end + FRAME_END.length;
}

export function hasAnyHostPatchMarkers(js: string): boolean {
  return (
    js.includes(AR_SSB_OPEN) ||
    js.includes(AR_API_OPEN) ||
    js.includes(AR_HOLD_OPEN) ||
    js.includes(AR_UI_OPEN)
  );
}

/** Strips all Antigravity Refined patch markers to recover clean native bytes. */
export function stripHostToNative(js: string): string {
  return js
    .replace(AR_SSB_RE, "")
    .replace(AR_API_RE, "")
    .replace(AR_HOLD_RE, "")
    .replace(AR_UI_RE, "");
}

/** Reads current host patch states without modifying the string. */
export function inspectHostStates(js: string): HostPatchResult["states"] {
  const native = stripHostToNative(js);

  const sideBarHost: SubPatchState = js.includes(AR_SSB_OPEN)
    ? "on"
    : countNamingSites(native) === 1
      ? "off"
      : "incompatible";

  const apiHook: SubPatchState = js.includes(AR_API_OPEN)
    ? "on"
    : findConstructorSite(native) !== undefined
      ? "off"
      : "incompatible";

  const frameHold: SubPatchState = js.includes(AR_HOLD_OPEN)
    ? "on"
    : findFrameEndSite(native) !== undefined
      ? "off"
      : "incompatible";

  const uiStyle: SubPatchState = js.includes(AR_UI_OPEN)
    ? "on"
    : findFrameEndSite(native) !== undefined
      ? "off"
      : "incompatible";

  return { sideBarHost, apiHook, frameHold, uiStyle };
}

/**
 * Applies requested patches independently on top of a clean native baseline.
 * If an anchor is missing or changed in a future Antigravity update, only that
 * sub-patch degrades cleanly to `"incompatible"` while native code remains intact.
 */
export function applyHostPatches(js: string, wanted: PatchWanted): HostPatchResult {
  let code = stripHostToNative(js);
  const degraded: string[] = [];

  // 1. Secondary sidebar host seed
  let sideBarHost: SubPatchState = "off";
  if (wanted.sideBar) {
    if (countNamingSites(code) === 1) {
      code = code.replace(NAMING_RE, (_m, head: string, val: string) => `${head}${SSB_FRAGMENT}${val}`);
      sideBarHost = "on";
    } else {
      sideBarHost = "incompatible";
      degraded.push("sideBarHost");
    }
  } else if (countNamingSites(code) !== 1) {
    sideBarHost = "incompatible";
  }

  // 2. CommentsManager API hook
  let apiHook: SubPatchState = "off";
  if (wanted.apiHook) {
    const at = findConstructorSite(code);
    if (at !== undefined) {
      code = code.slice(0, at) + API_FRAGMENT + code.slice(at);
      apiHook = "on";
    } else {
      apiHook = "incompatible";
      degraded.push("apiHook");
    }
  } else if (findConstructorSite(code) === undefined) {
    apiHook = "incompatible";
  }

  // 3 & 4. Frame hold + UI style injection (order: </iframe><!--ar:hold-->...<!--ar:ui-->...)
  let frameHold: SubPatchState = "off";
  let uiStyle: SubPatchState = "off";
  const frameSite = findFrameEndSite(code);

  if (wanted.frameHold || wanted.uiStyle) {
    if (frameSite === undefined) {
      if (wanted.frameHold) {
        frameHold = "incompatible";
        degraded.push("frameHold");
      }
      if (wanted.uiStyle) {
        uiStyle = "incompatible";
        degraded.push("uiStyle");
      }
    } else {
      let injection = "";
      if (wanted.frameHold) {
        injection += HOLD_FRAGMENT;
        frameHold = "on";
      }
      if (wanted.uiStyle) {
        injection += UI_FRAGMENT;
        uiStyle = "on";
      }
      code = code.slice(0, frameSite) + injection + code.slice(frameSite);
    }
  } else if (frameSite === undefined) {
    frameHold = "incompatible";
    uiStyle = "incompatible";
  }

  return {
    code,
    states: { sideBarHost, apiHook, frameHold, uiStyle },
    degraded,
  };
}
