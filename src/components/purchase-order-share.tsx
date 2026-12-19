"use client";

import { useState } from "react";
import { CreateDialog } from "@/components/create-dialog";
import { Field, controlClass } from "@/components/form-controls";
import { downloadPdfFile } from "@/modules/leads/quotations/download-quotation-pdf";
import {
  buildWhatsAppClickToChatUrl, buildWhatsAppNativeUrl, openWhatsAppQuotationWindow, resolveWhatsAppPhone,
} from "@/modules/leads/quotations/whatsapp-share";

type Props = {
  id: string; number: string; version: string; supplier: string;
  phone: string | null; email: string | null; message: string;
};

export function PurchaseOrderShare(props: Props) {
  return (
    <CreateDialog label="Send PO PDF" title={"Send purchase order " + props.number} closeOnSave={false}>
      <ShareForm {...props} />
    </CreateDialog>
  );
}

function ShareForm(props: Props) {
  const [email, setEmail] = useState(props.email ?? "");
  const [phone, setPhone] = useState(props.phone ?? "");
  const [message, setMessage] = useState(props.message);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState("");
  const [error, setError] = useState("");
  const url = "/api/v1/purchasing/orders/" + props.id + "/pdf?version=" + encodeURIComponent(props.version);

  async function share(channel: "email" | "whatsapp") {
    if (pending) return;
    setFeedback("");
    setError("");
    setPending(true);
    try {
      if (!message.trim()) throw new Error("Enter a message first.");
      if (channel === "email") {
        if (!email.trim()) throw new Error("Enter the supplier email.");
        const response = await fetch(url, {
          method: "POST", headers: { "content-type": "application/json" },
          body: JSON.stringify({ email, message }),
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error?.message || "Email failed.");
        setFeedback(result.data.logOnly ? "SMTP log-only mode is active. No email was sent." : "PDF emailed to " + email.trim() + ".");
      } else {
        const recipient = resolveWhatsAppPhone(phone);
        if (!recipient.ok) throw new Error(recipient.error);
        const launch = openWhatsAppQuotationWindow({
          webUrl: buildWhatsAppClickToChatUrl(recipient.e164Digits, message),
          nativeUrl: buildWhatsAppNativeUrl(recipient.e164Digits, message),
          phoneDisplay: recipient.display, quotationLabel: props.number, message,
        });
        const filename = await downloadPdfFile(url, props.number + ".pdf");
        setFeedback((launch.popupBlocked ? "Pop-up blocked. Open WhatsApp for " : "Check the WhatsApp chat for ")
          + recipient.display + ". Attach " + filename + " from Downloads and press Send.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not share this order.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <strong>{props.supplier}</strong>
        <a className="text-info underline" href={url} target="_blank" rel="noopener noreferrer">Preview PDF</a>
      </div>
      <Field label="Message" required>
        <textarea className={controlClass + " min-h-36 py-2"} maxLength={2000} value={message}
          disabled={pending} onChange={event => setMessage(event.target.value)} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="space-y-2">
          <Field label="Supplier email">
            <input type="email" className={controlClass} disabled={pending} value={email} onChange={e => setEmail(e.target.value)} />
          </Field>
          <button type="button" className="btn-primary w-full" disabled={pending} onClick={() => share("email")}>Email PDF</button>
          <p className="text-xs text-muted">The PDF is attached automatically.</p>
        </div>
        <div className="space-y-2">
          <Field label="WhatsApp number">
            <input type="tel" className={controlClass} disabled={pending} value={phone} onChange={e => setPhone(e.target.value)} />
          </Field>
          <button type="button" className="btn-ghost w-full" disabled={pending} onClick={() => share("whatsapp")}>Open WhatsApp</button>
          <p className="text-xs text-muted">Attach the downloaded PDF in the chat, then press Send.</p>
        </div>
      </div>
      {pending && <p role="status">Preparing purchase order...</p>}
      {feedback && <p role="status" className="text-sm font-medium">{feedback}</p>}
      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
    </div>
  );
}
