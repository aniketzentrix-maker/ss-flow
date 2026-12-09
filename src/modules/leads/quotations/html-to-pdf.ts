import { accessSync, constants } from "node:fs";
import puppeteer from "puppeteer";
import { AppError } from "@/lib/errors";

const SYSTEM_BROWSER_CANDIDATES = [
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
  "/snap/bin/chromium",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
].filter((value): value is string => Boolean(value?.trim()));

const LAUNCH_ARGS = [
  "--no-sandbox",
  "--disable-setuid-sandbox",
  "--disable-dev-shm-usage",
  "--disable-gpu",
  "--font-render-hinting=none",
  "--hide-scrollbars",
];

function fileExists(candidate: string) {
  try {
    accessSync(candidate, constants.F_OK);
    return true;
  } catch {
    return false;
  }
}

/** Prefer system Chrome/Edge when present. */
function resolveSystemBrowser(): string | undefined {
  for (const candidate of SYSTEM_BROWSER_CANDIDATES) {
    if (fileExists(candidate)) return candidate;
  }
  return undefined;
}

/** Render quotation HTML to a real PDF buffer via Chrome/Edge/bundled Chromium. */
export async function renderHtmlToPdf(html: string): Promise<Buffer> {
  const systemPath = resolveSystemBrowser();

  let browser;
  try {
    // No executablePath → Puppeteer uses its bundled Chromium (needed on production).
    browser = await puppeteer.launch({
      ...(systemPath ? { executablePath: systemPath } : {}),
      headless: true,
      args: LAUNCH_ARGS,
    });
  } catch (error) {
    console.error("[html-to-pdf] launch failed", systemPath ?? "bundled-chromium", error);
    throw new AppError(
      503,
      "PDF_BROWSER_LAUNCH",
      "Could not start the PDF browser on this server. Ensure Chromium/Chrome is available for Puppeteer.",
    );
  }

  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: "load", timeout: 30_000 });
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
  } catch (error) {
    console.error("[html-to-pdf] render failed", error);
    throw new AppError(500, "PDF_RENDER_FAILED", "Could not render the quotation PDF. Please try again.");
  } finally {
    await browser.close().catch(() => undefined);
  }
}
