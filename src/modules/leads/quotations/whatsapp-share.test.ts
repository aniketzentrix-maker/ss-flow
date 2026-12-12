import assert from "node:assert/strict";
import test from "node:test";
import {
  buildQuotationWhatsAppMessage,
  buildWhatsAppClickToChatUrl,
  buildWhatsAppNativeUrl,
  indianMobileDigitsFromRaw,
  openWhatsAppQuotationWindow,
  resetWhatsAppQuotationWindowForTests,
  resolveWhatsAppPhone,
  WHATSAPP_QUOTATION_WINDOW_NAME,
} from "@/modules/leads/quotations/whatsapp-share";

type OpenCall = { url: string; target: string };

function installBrowserStubs(options?: {
  openImpl?: (url: string, target?: string) => object | null;
  openCalls?: OpenCall[];
}) {
  const openCalls = options?.openCalls ?? [];
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const root = globalThis as any;
  const previous = {
    window: root.window,
    document: root.document,
    sessionStorage: root.sessionStorage,
  };

  const defaultOpen = (url: string, target?: string) => {
    openCalls.push({ url: String(url), target: target ?? "" });
    return {
      closed: false,
      focus() {},
      location: { href: "" },
    };
  };

  root.window = {
    location: { origin: "http://localhost:3000" },
    open: options?.openImpl ?? defaultOpen,
    setTimeout,
  };
  root.document = {
    createElement() {
      return {
        style: {},
        click() {},
        remove() {},
        set href(_value: string) {},
      };
    },
    body: {
      appendChild(node: unknown) {
        return node;
      },
      removeChild(node: unknown) {
        return node;
      },
    },
  };
  root.sessionStorage = {
    setItem() {},
    getItem() {
      return null;
    },
  };

  return {
    openCalls,
    restore() {
      root.window = previous.window;
      root.document = previous.document;
      root.sessionStorage = previous.sessionStorage;
    },
  };
}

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

test("buildWhatsAppNativeUrl uses whatsapp:// protocol", () => {
  const url = buildWhatsAppNativeUrl("919410480440", "Hello");
  assert.equal(url.startsWith("whatsapp://send?phone=919410480440&text="), true);
});

test("openWhatsAppQuotationWindow uses one stable Web name and dedupes rapid launches", () => {
  resetWhatsAppQuotationWindowForTests();

  const fakeWeb = {
    closed: false,
    focus() {},
    location: { href: "" },
  };
  const openCalls: OpenCall[] = [];
  const stubs = installBrowserStubs({
    openCalls,
    openImpl(url, target) {
      openCalls.push({ url: String(url), target: target ?? "" });
      if (String(url).startsWith("https://web.whatsapp.com")) return fakeWeb;
      return { closed: false, focus() {}, location: { href: "" } };
    },
  });

  try {
    const first = openWhatsAppQuotationWindow({
      webUrl: "https://web.whatsapp.com/send?phone=919410480440&text=A",
      nativeUrl: "whatsapp://send?phone=919410480440&text=A",
      phoneDisplay: "+91 9410480440",
      quotationLabel: "QT-1",
      message: "A",
    });
    assert.equal(first.popupBlocked, false);
    assert.equal(first.mode, "web-create");
    assert.equal(openCalls[0]?.target, WHATSAPP_QUOTATION_WINDOW_NAME);

    const second = openWhatsAppQuotationWindow({
      webUrl: "https://web.whatsapp.com/send?phone=919876543210&text=B",
      nativeUrl: "whatsapp://send?phone=919876543210&text=B",
      phoneDisplay: "+91 9876543210",
      quotationLabel: "QT-2",
      message: "B",
    });
    assert.equal(second.mode, "deduped");
    assert.equal(
      openCalls.filter((call) => call.url.startsWith("https://web.whatsapp.com")).length,
      1,
    );
  } finally {
    stubs.restore();
    resetWhatsAppQuotationWindowForTests();
  }
});

test("after COOP-style detach, subsequent share does not open another web.whatsapp.com tab", () => {
  resetWhatsAppQuotationWindowForTests();

  const fakeWeb = {
    closed: false,
    focus() {},
    location: { href: "" },
  };
  const openCalls: OpenCall[] = [];
  const stubs = installBrowserStubs({
    openCalls,
    openImpl(url, target) {
      openCalls.push({ url: String(url), target: target ?? "" });
      if (String(url).startsWith("https://web.whatsapp.com")) return fakeWeb;
      return { closed: false, focus() {}, location: { href: "" } };
    },
  });

  try {
    openWhatsAppQuotationWindow({
      webUrl: "https://web.whatsapp.com/send?phone=919410480440&text=A",
      nativeUrl: "whatsapp://send?phone=919410480440&text=A",
      phoneDisplay: "+91 9410480440",
      quotationLabel: "QT-1",
      message: "A",
    });

    fakeWeb.closed = true;
    const stateKey = "__ss_flow_whatsapp_window_manager__";
    const state = (globalThis as Record<string, { lockUntil: number } | undefined>)[stateKey];
    if (state) state.lockUntil = 0;

    const second = openWhatsAppQuotationWindow({
      webUrl: "https://web.whatsapp.com/send?phone=919876543210&text=B",
      nativeUrl: "whatsapp://send?phone=919876543210&text=B",
      phoneDisplay: "+91 9876543210",
      quotationLabel: "QT-2",
      message: "B",
    });

    assert.equal(second.mode, "native");
    assert.equal(
      openCalls.filter((call) => call.url.startsWith("https://web.whatsapp.com")).length,
      1,
      "must not open a second web.whatsapp.com tab after COOP detach",
    );
  } finally {
    stubs.restore();
    resetWhatsAppQuotationWindowForTests();
  }
});

test("openWhatsAppQuotationWindow reports popupBlocked when window.open returns null", () => {
  resetWhatsAppQuotationWindowForTests();
  const stubs = installBrowserStubs({
    openImpl() {
      return null;
    },
  });

  try {
    const result = openWhatsAppQuotationWindow({
      webUrl: "https://web.whatsapp.com/send?phone=91&text=x",
      nativeUrl: "whatsapp://send?phone=91&text=x",
      phoneDisplay: "+91",
      quotationLabel: "QT",
      message: "x",
    });
    assert.equal(result.popupBlocked, true);
    assert.equal(result.mode, "blocked");
  } finally {
    stubs.restore();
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
