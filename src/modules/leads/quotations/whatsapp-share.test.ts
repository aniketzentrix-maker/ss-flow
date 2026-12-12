import assert from "node:assert/strict";
import test from "node:test";
import {
  buildQuotationWhatsAppMessage,
  buildWhatsAppClickToChatUrl,
  indianMobileDigitsFromRaw,
  openWhatsAppQuotationWindow,
  resetWhatsAppQuotationWindowForTests,
  resolveWhatsAppPhone,
  WHATSAPP_QUOTATION_WINDOW_NAME,
} from "@/modules/leads/quotations/whatsapp-share";

test("indianMobileDigitsFromRaw prefills WhatsApp input from lead phone formats", () => {
  assert.equal(indianMobileDigitsFromRaw("7307939550"), "7307939550");
  assert.equal(indianMobileDigitsFromRaw("+91 7307-939-550"), "7307939550");
  assert.equal(indianMobileDigitsFromRaw("917307939550"), "7307939550");
  assert.equal(indianMobileDigitsFromRaw("07307939550"), "7307939550");
  assert.equal(indianMobileDigitsFromRaw(""), "");
  assert.equal(indianMobileDigitsFromRaw("5123456789"), "");
});

test("resolveWhatsAppPhone accepts Indian 10-digit and +91 forms", () => {
  assert.deepEqual(resolveWhatsAppPhone("9410480440"), {
    ok: true,
    e164Digits: "919410480440",
    display: "+91 9410480440",
  });
  assert.equal(resolveWhatsAppPhone("+91 9410-480-440").ok, true);
  assert.equal(resolveWhatsAppPhone("0919410480440").ok, true);
  assert.equal(resolveWhatsAppPhone("919410480440").ok, true);
});

test("resolveWhatsAppPhone rejects missing / invalid / ambiguous international", () => {
  assert.equal(resolveWhatsAppPhone("").ok, false);
  assert.equal(resolveWhatsAppPhone("12345").ok, false);
  assert.equal(resolveWhatsAppPhone("5123456789").ok, false); // not 6-9 start
  const ambiguous = resolveWhatsAppPhone("971501234567");
  assert.equal(ambiguous.ok, false);
  assert.equal(resolveWhatsAppPhone("+971501234567").ok, true);
});

test("buildWhatsAppClickToChatUrl encodes message for WhatsApp Web", () => {
  const url = buildWhatsAppClickToChatUrl("919410480440", "Hello Rahul\nQuote: QT-1");
  assert.ok(url.startsWith("https://web.whatsapp.com/send?phone=919410480440&text="));
  assert.ok(url.includes(encodeURIComponent("Hello Rahul\nQuote: QT-1")));
});

test("openWhatsAppQuotationWindow reuses a stable named browsing context", () => {
  resetWhatsAppQuotationWindowForTests();

  const calls: Array<{ url: string; target: string }> = [];
  const fakeWindow = {
    closed: false,
    focus() {},
  };

  const previousWindow = globalThis.window;
  // @ts-expect-error test stub
  globalThis.window = {
    open(url: string, target?: string) {
      calls.push({ url, target: target ?? "" });
      return fakeWindow;
    },
  };

  try {
    const first = openWhatsAppQuotationWindow(
      "https://web.whatsapp.com/send?phone=919410480440&text=A",
    );
    assert.equal(first.popupBlocked, false);
    assert.equal(first.reused, false);
    assert.equal(calls[0]?.target, WHATSAPP_QUOTATION_WINDOW_NAME);

    const second = openWhatsAppQuotationWindow(
      "https://web.whatsapp.com/send?phone=919876543210&text=B",
    );
    assert.equal(second.popupBlocked, false);
    assert.equal(second.reused, true);
    assert.equal(calls.length, 2);
    assert.equal(calls[1]?.target, WHATSAPP_QUOTATION_WINDOW_NAME);
    assert.equal(calls[1]?.url.includes("919876543210"), true);

    fakeWindow.closed = true;
    const afterClose = openWhatsAppQuotationWindow(
      "https://web.whatsapp.com/send?phone=919111111111&text=C",
    );
    assert.equal(afterClose.reused, false);
    assert.equal(calls[2]?.target, WHATSAPP_QUOTATION_WINDOW_NAME);
  } finally {
    // @ts-expect-error restore
    globalThis.window = previousWindow;
    resetWhatsAppQuotationWindowForTests();
  }
});

test("openWhatsAppQuotationWindow reports popupBlocked when window.open returns null", () => {
  resetWhatsAppQuotationWindowForTests();
  const previousWindow = globalThis.window;
  // @ts-expect-error test stub
  globalThis.window = {
    open() {
      return null;
    },
  };
  try {
    const result = openWhatsAppQuotationWindow("https://web.whatsapp.com/send?phone=91&text=x");
    assert.equal(result.popupBlocked, true);
    assert.equal(result.window, null);
  } finally {
    // @ts-expect-error restore
    globalThis.window = previousWindow;
    resetWhatsAppQuotationWindowForTests();
  }
});

test("buildQuotationWhatsAppMessage includes live fields and no fake attach claim", () => {
  const message = buildQuotationWhatsAppMessage({
    customerName: "Rahul",
    companyName: "Acme Pvt Ltd",
    quotationNumber: "QT-2026-00072",
    quotationDate: "2026-12-09T10:00:00.000Z",
    totalAmount: "79930.37",
    validUntil: "2026-12-15T18:30:00.000Z",
  });
  assert.match(message, /Hello Rahul/);
  assert.match(message, /QT-2026-00072/);
  assert.match(message, /₹/);
  assert.match(message, /SS METALS/i);
  assert.doesNotMatch(message, /^Company:/m);
  assert.doesNotMatch(message, /Acme Pvt Ltd/);
  assert.doesNotMatch(message, /PDF is attached/i);
  assert.doesNotMatch(message, /https?:\/\/localhost/);
});
