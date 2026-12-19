import { quotationDocumentUrl } from "@/modules/leads/quotations/document-url";

function filenameFromDisposition(header: string | null, fallback: string) {
  if (!header) return fallback;
  const utf = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (utf?.[1]) {
    try {
      return decodeURIComponent(utf[1].trim());
    } catch {
      // fall through
    }
  }
  const plain = /filename="([^"]+)"/i.exec(header) ?? /filename=([^;]+)/i.exec(header);
  return plain?.[1]?.trim().replace(/^"|"$/g, "") || fallback;
}

/**
 * Fetch the quotation as a real PDF blob and save it locally.
 * Avoids the browser naming failed JSON responses as `pdf.json`.
 */
export async function downloadQuotationPdfFile(quotationId: string): Promise<string> {
  return downloadPdfFile(quotationDocumentUrl(quotationId, true), `quotation-${quotationId}.pdf`);
}

export async function downloadPdfFile(url: string, fallback: string): Promise<string> {
  const response = await fetch(url, {
    method: "GET",
    credentials: "same-origin",
    headers: { Accept: "application/pdf" },
  });

  const contentType = response.headers.get("content-type") ?? "";
  if (!response.ok || !contentType.includes("application/pdf")) {
    let message = "Could not download PDF.";
    try {
      const json = (await response.json()) as { error?: { message?: string } };
      if (json?.error?.message) message = json.error.message;
    } catch {
      // ignore parse errors
    }
    throw new Error(message);
  }

  const blob = await response.blob();
  if (!blob.size) {
    throw new Error("Downloaded PDF was empty. Please try again.");
  }

  const filename = filenameFromDisposition(
    response.headers.get("content-disposition"),
    fallback,
  );

  const objectUrl = URL.createObjectURL(blob);
  try {
    const anchor = document.createElement("a");
    anchor.href = objectUrl;
    anchor.download = filename;
    anchor.rel = "noopener";
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
  } finally {
    URL.revokeObjectURL(objectUrl);
  }

  return filename;
}
