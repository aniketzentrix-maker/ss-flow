import assert from "node:assert/strict";
import test from "node:test";
import {
  buildQuotationWhatsAppMessage,
  buildWhatsAppClickToChatUrl,
  indianMobileDigitsFromRaw,
  resolveWhatsAppPhone,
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
