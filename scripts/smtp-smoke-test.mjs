import fs from "node:fs";
import nodemailer from "nodemailer";

const env = Object.fromEntries(
  fs
    .readFileSync(".env", "utf8")
    .split(/\r?\n/)
    .filter((line) => line && !line.trim().startsWith("#") && line.includes("="))
    .map((line) => {
      const i = line.indexOf("=");
      const key = line.slice(0, i).trim();
      let value = line.slice(i + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      return [key, value];
    }),
);

const user = env.SMTP_USER;
const pass = String(env.SMTP_PASSWORD || env.SMTP_PASS || "").replace(/\s+/g, "");
const host = env.SMTP_HOST;
const from = env.SMTP_FROM;
const to = process.argv[2] || "tiwarianiket605@gmail.com";

console.log({ host, user, from, passLen: pass.length, to });

const transport = nodemailer.createTransport({
  host,
  port: Number(env.SMTP_PORT || 587),
  secure: false,
  requireTLS: true,
  auth: { user, pass },
});

try {
  await transport.verify();
  const info = await transport.sendMail({
    from,
    to,
    subject: "SS Metals SMTP ok",
    text: `SMTP credentials work at ${new Date().toISOString()}`,
  });
  console.log("SEND_OK", info.messageId, info.response);
} catch (error) {
  console.error("SMTP_FAIL", error?.response || error?.message || error);
  process.exit(1);
}
