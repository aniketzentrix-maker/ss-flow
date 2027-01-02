import nodemailer from "nodemailer";
import { isSmtpConfigured, smtpConfig, smtpFailureHint } from "@/lib/mail/smtp-config";

export type EmailAttachment = {
  filename: string;
  content: string | Buffer;
  contentType?: string;
};

export async function sendEmail(input: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachments?: EmailAttachment[];
  calendar?: { method: "REQUEST" | "CANCEL"; content: string };
}) {
  const to = input.to.trim();
  if (!to) throw new Error("Missing recipient email.");

  if (process.env.SMTP_LOG_ONLY === "1") {
    console.info("[smtp:log-only]", {
      to,
      subject: input.subject,
      text: input.text,
      attachments: input.attachments?.map((row) => row.filename) ?? [],
    });
    return { messageId: "log-only" };
  }

  const config = smtpConfig();
  if (!config) {
    throw new Error(
      "SMTP is not configured. Set SMTP_HOST, SMTP_FROM, SMTP_USER, and SMTP_PASSWORD (Gmail App Password).",
    );
  }

  const transport = nodemailer.createTransport({
    host: config.host,
    port: config.port,
    secure: config.secure,
    requireTLS: !config.secure && config.port === 587,
    auth: { user: config.user, pass: config.password },
    ...(input.calendar ? { connectionTimeout: 10_000, greetingTimeout: 10_000, socketTimeout: 20_000 } : {}),
  });

  try {
    const info = await transport.sendMail({
      from: config.from,
      to,
      subject: input.subject,
      text: input.text,
      html: input.html ?? textToHtml(input.text),
      icalEvent: input.calendar,
      attachments: input.attachments?.map((row) => ({
        filename: row.filename,
        content: row.content,
        contentType: row.contentType,
      })),
    });
    return { messageId: String(info.messageId ?? "") };
  } catch (error) {
    throw new Error(smtpFailureHint(error));
  }
}

function textToHtml(text: string) {
  const escaped = text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<div style="font-family:sans-serif;line-height:1.5;white-space:pre-wrap">${escaped}</div>`;
}

export { isSmtpConfigured };
