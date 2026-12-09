import { accessSync, constants } from "node:fs";
import puppeteer from "puppeteer-core";

const WINDOWS_BROWSER_CANDIDATES = [
  process.env.PUPPETEER_EXECUTABLE_PATH,
  process.env.CHROME_PATH,
  "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "/usr/bin/google-chrome",
  "/usr/bin/google-chrome-stable",
  "/usr/bin/chromium",
  "/usr/bin/chromium-browser",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
].filter((value): value is string => Boolean(value?.trim()));

function resolveBrowserExecutable(): string {
  for (const candidate of WINDOWS_BROWSER_CANDIDATES) {
    try {
      accessSync(candidate, constants.X_OK);
      return candidate;
    } catch {
      try {
        accessSync(candidate, constants.F_OK);
        return candidate;
      } catch {
        // try next candidate
      }
    }
  }
  throw new Error(
    "No Chrome/Edge browser found for PDF generation. Install Chrome/Edge or set PUPPETEER_EXECUTABLE_PATH.",
  );
}

/** Render quotation HTML to a real PDF buffer via local Chrome/Edge. */
export async function renderHtmlToPdf(html: string): Promise<Buffer> {
  const executablePath = resolveBrowserExecutable();
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    args: ["--no-sandbox", "--disable-setuid-sandbox", "--font-render-hinting=none"],
  });

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load" });
    const pdf = await page.pdf({
      format: "A4",
      printBackground: true,
      preferCSSPageSize: false,
      margin: {
        top: "8mm",
        right: "8mm",
        bottom: "10mm",
        left: "8mm",
      },
    });
    return Buffer.from(pdf);
  } finally {
    await browser.close();
  }
}
