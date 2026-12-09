export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  password: string;
  from: string;
};

/** Gmail app passwords are often copied with spaces — strip them. */
function normalizeSmtpPassword(raw: string | undefined) {
  return (raw ?? "").replace(/\s+/g, "").trim();
}

/** Accept SMTP_PASSWORD or legacy SMTP_PASS. */
function smtpPasswordFromEnv() {
  return normalizeSmtpPassword(
    process.env.SMTP_PASSWORD || process.env.SMTP_PASS,
  );
}

export function isSmtpConfigured() {
  if (process.env.SMTP_LOG_ONLY === "1") return true;
  return Boolean(
    process.env.SMTP_HOST?.trim() &&
      process.env.SMTP_FROM?.trim() &&
      process.env.SMTP_USER?.trim() &&
      smtpPasswordFromEnv(),
  );
}

export function smtpConfig(): SmtpConfig | null {
  if (process.env.SMTP_LOG_ONLY === "1") {
    return {
      host: "localhost",
      port: 1025,
      secure: false,
      user: "",
      password: "",
      from: process.env.SMTP_FROM?.trim() || "SS Metals <dev@local>",
    };
  }

  const host = process.env.SMTP_HOST?.trim();
  const from = process.env.SMTP_FROM?.trim();
  const user = process.env.SMTP_USER?.trim() ?? "";
  const password = smtpPasswordFromEnv();
  if (!host || !from) return null;
  if (!user || !password) return null;

  const port = Number(process.env.SMTP_PORT ?? "587");
  const secure = process.env.SMTP_SECURE === "true" || port === 465;

  return {
    host,
    port: Number.isFinite(port) ? port : 587,
    secure,
    user,
    password,
    from,
  };
}

export function smtpFailureHint(error: unknown) {
  const raw =
    error && typeof error === "object" && "response" in error
      ? String((error as { response?: unknown }).response ?? "")
      : error instanceof Error
        ? error.message
        : String(error ?? "");
  const text = raw.toLowerCase();
  if (
    text.includes("badcredentials") ||
    text.includes("invalid login") ||
    text.includes("username and password not accepted") ||
    text.includes("5.7.8") ||
    text.includes("535")
  ) {
    return (
      "Gmail rejected the SMTP login. Open Google Account → Security → App passwords, " +
      "create a mail app password, then set SMTP_PASSWORD in .env (16 characters, no spaces) and restart the server."
    );
  }
  if (text.includes("enodev") || text.includes("econnrefused") || text.includes("etimedout")) {
    return "Could not reach the SMTP server. Check SMTP_HOST / SMTP_PORT and network access.";
  }
  return raw.slice(0, 300) || "Email send failed.";
}
