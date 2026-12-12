/**
 * Centralized WhatsApp launcher for quotation sharing.
 *
 * Root cause of multiple tabs:
 * WhatsApp Web sends Cross-Origin-Opener-Policy (COOP). After the first
 * `window.open(web.whatsapp.com, name)`, the popup leaves the opener's browsing
 * context group. The WindowProxy then reports `closed === true` while the tab is
 * still visible, so the next `window.open(url, sameName)` creates another tab.
 *
 * This manager:
 * - Uses one stable Web window name (never `_blank`, never unique names).
 * - Stores state on `globalThis` so HMR / duplicate module instances share it.
 * - Locks launches briefly so double-clicks / overlapping handlers cannot open twice.
 * - Reuses a live WindowProxy when navigation is still allowed.
 * - After COOP detachment, uses `whatsapp://` (no extra browser tab) instead of
 *   opening another `web.whatsapp.com` tab.
 *
 * Limitation: a WhatsApp tab opened manually (or by another site) cannot be claimed.
 */

export const WHATSAPP_WEB_WINDOW_NAME = "ss_flow_whatsapp_web";
export const WHATSAPP_HANDOFF_WINDOW_NAME = "ss_flow_whatsapp_handoff";
export const WHATSAPP_HANDOFF_STORAGE_KEY = "ss_flow_whatsapp_handoff_payload";
export const WHATSAPP_HANDOFF_CHANNEL = "ss_flow_whatsapp_handoff";

const GLOBAL_STATE_KEY = "__ss_flow_whatsapp_window_manager__";
const LAUNCH_LOCK_MS = 1500;

export type WhatsAppHandoffPayload = {
  webUrl: string;
  nativeUrl: string;
  phoneDisplay: string;
  quotationLabel: string;
  message: string;
  updatedAt: number;
};

export type OpenWhatsAppQuotationWindowResult = {
  window: Window | null;
  popupBlocked: boolean;
  reused: boolean;
  mode: "web-reuse" | "web-create" | "native" | "handoff" | "blocked" | "deduped";
};

type ManagerState = {
  web: Window | null;
  handoff: Window | null;
  /** True after we successfully opened a web.whatsapp.com browsing context once. */
  webOpened: boolean;
  lockUntil: number;
};

function logDev(...args: unknown[]) {
  if (process.env.NODE_ENV !== "development") return;
  console.info("[whatsapp-share]", ...args);
}

function getState(): ManagerState {
  const globalTarget = globalThis as typeof globalThis & {
    [GLOBAL_STATE_KEY]?: ManagerState;
  };
  if (!globalTarget[GLOBAL_STATE_KEY]) {
    globalTarget[GLOBAL_STATE_KEY] = {
      web: null,
      handoff: null,
      webOpened: false,
      lockUntil: 0,
    };
  }
  return globalTarget[GLOBAL_STATE_KEY]!;
}

/** Test helper — resets singleton state. */
export function resetWhatsAppWindowManagerForTests() {
  const globalTarget = globalThis as typeof globalThis & {
    [GLOBAL_STATE_KEY]?: ManagerState;
  };
  delete globalTarget[GLOBAL_STATE_KEY];
}

export function buildWhatsAppNativeUrl(e164Digits: string, message: string): string {
  const phone = e164Digits.replace(/\D/g, "");
  const text = encodeURIComponent(message);
  return `whatsapp://send?phone=${phone}&text=${text}`;
}

function isUsableWindow(win: Window | null | undefined): win is Window {
  if (!win) return false;
  try {
    return !win.closed;
  } catch {
    return false;
  }
}

function tryNavigate(win: Window, url: string): boolean {
  try {
    if (win.closed) return false;
    win.location.href = url;
    try {
      win.focus();
    } catch {
      // ignore
    }
    return true;
  } catch {
    return false;
  }
}

function tryFocus(win: Window | null | undefined) {
  if (!win) return;
  try {
    win.focus();
  } catch {
    // ignore
  }
}

function publishPayload(payload: WhatsAppHandoffPayload) {
  try {
    sessionStorage.setItem(WHATSAPP_HANDOFF_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
  try {
    const channel = new BroadcastChannel(WHATSAPP_HANDOFF_CHANNEL);
    channel.postMessage(payload);
    channel.close();
  } catch {
    // ignore
  }
}

function invokeNativeProtocol(nativeUrl: string) {
  // Avoid window.open for protocol URLs — that often leaves an extra blank tab.
  try {
    const anchor = document.createElement("a");
    anchor.href = nativeUrl;
    anchor.style.display = "none";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    return;
  } catch {
    // fall through
  }
  try {
    const iframe = document.createElement("iframe");
    iframe.style.display = "none";
    iframe.src = nativeUrl;
    document.body.appendChild(iframe);
    window.setTimeout(() => iframe.remove(), 2000);
  } catch {
    // ignore
  }
}

function openHandoff(): { win: Window | null; blocked: boolean; reused: boolean } {
  const state = getState();
  if (isUsableWindow(state.handoff)) {
    tryNavigate(state.handoff, `${window.location.origin}/whatsapp-handoff`);
    tryFocus(state.handoff);
    return { win: state.handoff, blocked: false, reused: true };
  }
  const opened = window.open(
    `${window.location.origin}/whatsapp-handoff`,
    WHATSAPP_HANDOFF_WINDOW_NAME,
  );
  if (!opened) return { win: null, blocked: true, reused: false };
  state.handoff = opened;
  tryFocus(opened);
  return { win: opened, blocked: false, reused: false };
}

/**
 * Open or update WhatsApp for a quotation share.
 * Call synchronously inside the user click handler (before awaits).
 */
export function openWhatsAppQuotationWindow(input: {
  webUrl: string;
  nativeUrl: string;
  phoneDisplay: string;
  quotationLabel: string;
  message: string;
}): OpenWhatsAppQuotationWindowResult {
  if (typeof window === "undefined") {
    return { window: null, popupBlocked: true, reused: false, mode: "blocked" };
  }

  const state = getState();
  const now = Date.now();

  const payload: WhatsAppHandoffPayload = {
    webUrl: input.webUrl,
    nativeUrl: input.nativeUrl,
    phoneDisplay: input.phoneDisplay,
    quotationLabel: input.quotationLabel,
    message: input.message,
    updatedAt: now,
  };
  publishPayload(payload);

  if (state.lockUntil > now) {
    logDev("deduped launch", { msLeft: state.lockUntil - now });
    tryFocus(isUsableWindow(state.web) ? state.web : state.handoff);
    return {
      window: state.web ?? state.handoff,
      popupBlocked: false,
      reused: true,
      mode: "deduped",
    };
  }
  state.lockUntil = now + LAUNCH_LOCK_MS;

  logDev("launch", {
    quotation: input.quotationLabel,
    phone: input.phoneDisplay,
    webOpened: state.webOpened,
    hasLiveWeb: isUsableWindow(state.web),
  });

  // 1) Live proxy still navigable (no COOP detach yet).
  if (isUsableWindow(state.web) && tryNavigate(state.web, input.webUrl)) {
    logDev("mode=web-reuse via location.href");
    return { window: state.web, popupBlocked: false, reused: true, mode: "web-reuse" };
  }

  // 2) Already opened Web once → COOP almost certainly detached it.
  //    Do NOT call window.open(web.whatsapp.com) again (that spawns another tab).
  if (state.webOpened) {
    logDev("mode=native (skip new web.whatsapp.com tab after COOP)");
    invokeNativeProtocol(input.nativeUrl);
    // Keep a same-origin handoff tab with copy/open instructions for Web-only users.
    const handoff = openHandoff();
    return {
      window: state.web ?? handoff.win,
      popupBlocked: false,
      reused: true,
      mode: "native",
    };
  }

  // 3) First Web open — single named browsing context.
  const web = window.open(input.webUrl, WHATSAPP_WEB_WINDOW_NAME);
  if (!web) {
    logDev("web popup blocked");
    invokeNativeProtocol(input.nativeUrl);
    const handoff = openHandoff();
    if (handoff.blocked) {
      return { window: null, popupBlocked: true, reused: false, mode: "blocked" };
    }
    return {
      window: handoff.win,
      popupBlocked: false,
      reused: handoff.reused,
      mode: "handoff",
    };
  }

  state.web = web;
  state.webOpened = true;
  tryFocus(web);
  logDev("mode=web-create", { name: WHATSAPP_WEB_WINDOW_NAME });
  return { window: web, popupBlocked: false, reused: false, mode: "web-create" };
}
