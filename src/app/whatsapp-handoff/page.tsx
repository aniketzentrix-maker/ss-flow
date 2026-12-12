"use client";

import { useCallback, useEffect, useState } from "react";
import {
  WHATSAPP_HANDOFF_CHANNEL,
  WHATSAPP_HANDOFF_STORAGE_KEY,
  WHATSAPP_WEB_WINDOW_NAME,
  type WhatsAppHandoffPayload,
} from "@/modules/leads/quotations/whatsapp-window-manager";

function readPayload(): WhatsAppHandoffPayload | null {
  try {
    const raw = sessionStorage.getItem(WHATSAPP_HANDOFF_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as WhatsAppHandoffPayload;
    if (!parsed?.webUrl || !parsed?.nativeUrl) return null;
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Same-origin helper tab owned by quotation sharing.
 * Stays on our origin so it can be reused; WhatsApp Web itself cannot after COOP.
 */
export default function WhatsAppHandoffPage() {
  const [payload, setPayload] = useState<WhatsAppHandoffPayload | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    setPayload(readPayload());
    let channel: BroadcastChannel | null = null;
    try {
      channel = new BroadcastChannel(WHATSAPP_HANDOFF_CHANNEL);
      channel.onmessage = (event: MessageEvent<WhatsAppHandoffPayload>) => {
        if (event.data?.webUrl) setPayload(event.data);
      };
    } catch {
      // BroadcastChannel unavailable
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === WHATSAPP_HANDOFF_STORAGE_KEY) setPayload(readPayload());
    };
    window.addEventListener("storage", onStorage);
    return () => {
      channel?.close();
      window.removeEventListener("storage", onStorage);
    };
  }, []);

  const openWeb = useCallback(() => {
    if (!payload?.webUrl) return;
    // Named target — best-effort reuse from this same-origin document.
    window.open(payload.webUrl, WHATSAPP_WEB_WINDOW_NAME);
  }, [payload]);

  const openNative = useCallback(() => {
    if (!payload?.nativeUrl) return;
    window.location.href = payload.nativeUrl;
  }, [payload]);

  const copyMessage = useCallback(async () => {
    if (!payload?.message) return;
    try {
      await navigator.clipboard.writeText(payload.message);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }, [payload]);

  return (
    <main
      style={{
        fontFamily: "system-ui, sans-serif",
        maxWidth: 480,
        margin: "48px auto",
        padding: "0 20px",
        color: "#0f172a",
      }}
    >
      <h1 style={{ fontSize: 20, marginBottom: 8 }}>WhatsApp quotation share</h1>
      <p style={{ color: "#475569", fontSize: 14, lineHeight: 1.5 }}>
        This helper tab is reused by SS Flow. WhatsApp Web may isolate its own tab for
        security (COOP), so use the buttons below if the chat did not update.
      </p>

      {payload ? (
        <div
          style={{
            marginTop: 20,
            padding: 16,
            borderRadius: 12,
            border: "1px solid #e2e8f0",
            background: "#f8fafc",
          }}
        >
          <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>Quotation</p>
          <p style={{ margin: "4px 0 12px", fontWeight: 600 }}>{payload.quotationLabel}</p>
          <p style={{ margin: 0, fontSize: 13, color: "#64748b" }}>Customer</p>
          <p style={{ margin: "4px 0 0", fontWeight: 600 }}>{payload.phoneDisplay}</p>
        </div>
      ) : (
        <p style={{ marginTop: 20, color: "#64748b", fontSize: 14 }}>
          Waiting for a quotation share from SS Flow…
        </p>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 10, marginTop: 20 }}>
        <button
          type="button"
          onClick={openWeb}
          disabled={!payload}
          style={{
            height: 44,
            borderRadius: 10,
            border: "none",
            background: "#25D366",
            color: "#fff",
            fontWeight: 600,
            cursor: payload ? "pointer" : "not-allowed",
            opacity: payload ? 1 : 0.6,
          }}
        >
          Open / update WhatsApp Web
        </button>
        <button
          type="button"
          onClick={openNative}
          disabled={!payload}
          style={{
            height: 44,
            borderRadius: 10,
            border: "1px solid #cbd5e1",
            background: "#fff",
            color: "#0f172a",
            fontWeight: 600,
            cursor: payload ? "pointer" : "not-allowed",
            opacity: payload ? 1 : 0.6,
          }}
        >
          Open WhatsApp desktop app
        </button>
        <button
          type="button"
          onClick={() => void copyMessage()}
          disabled={!payload}
          style={{
            height: 44,
            borderRadius: 10,
            border: "1px solid #cbd5e1",
            background: "#fff",
            color: "#0f172a",
            fontWeight: 600,
            cursor: payload ? "pointer" : "not-allowed",
            opacity: payload ? 1 : 0.6,
          }}
        >
          {copied ? "Message copied" : "Copy message text"}
        </button>
      </div>
    </main>
  );
}
