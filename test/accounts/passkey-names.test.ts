import { commonAuthenticatorNames } from "@better-auth/passkey";
import { describe, expect, it } from "vitest";
import { authenticatorName, authenticatorNames, deviceName, passkeyLabel } from "~/utils/passkeys";
import { passkeyNameSchema } from "~/utils/zodSchemas";

const ua = {
  iPhoneSafari:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  iPhoneChrome:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  iPhoneFirefox:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/132.0 Mobile/15E148 Safari/605.1.15",
  iPhoneEdge:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 EdgiOS/131.0.2903.68 Mobile/15E148 Safari/605.1.15",
  iPadOld:
    "Mozilla/5.0 (iPad; CPU OS 12_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/12.1 Mobile/15E148 Safari/604.1",
  macSafari:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  macChrome:
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  androidChrome:
    "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  androidSamsung:
    "Mozilla/5.0 (Linux; Android 14; SAMSUNG SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36",
  androidFirefox: "Mozilla/5.0 (Android 14; Mobile; rv:132.0) Gecko/132.0 Firefox/132.0",
  windowsEdge:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  windowsOpera:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36 OPR/115.0.0.0",
  windowsFirefox:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0",
  windowsChrome:
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  linuxFirefox: "Mozilla/5.0 (X11; Linux x86_64; rv:133.0) Gecko/20100101 Firefox/133.0",
  chromeOS:
    "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
};

const brands = (...names: string[]) => names.map((brand) => ({ brand, version: "131" }));

describe("default passkey name", () => {
  it.each([
    [ua.iPhoneSafari, "Safari på iPhone"],
    [ua.iPhoneChrome, "Chrome på iPhone"],
    [ua.iPhoneFirefox, "Firefox på iPhone"],
    [ua.iPhoneEdge, "Edge på iPhone"],
    [ua.iPadOld, "Safari på iPad"],
    [ua.macSafari, "Safari på Mac"],
    [ua.macChrome, "Chrome på Mac"],
    [ua.androidChrome, "Chrome på Android"],
    [ua.androidSamsung, "Samsung Internet på Android"],
    [ua.androidFirefox, "Firefox på Android"],
    [ua.windowsEdge, "Edge på Windows"],
    [ua.windowsOpera, "Opera på Windows"],
    [ua.windowsFirefox, "Firefox på Windows"],
    [ua.windowsChrome, "Chrome på Windows"],
    [ua.linuxFirefox, "Firefox på Linux"],
    [ua.chromeOS, "Chrome på ChromeOS"]
  ])("names %s", (userAgent, expected) => {
    expect(deviceName({ userAgent, maxTouchPoints: 0 })).toBe(expected);
  });

  it("counts an iPad that reports a Mac user agent as an iPad", () => {
    expect(deviceName({ userAgent: ua.macSafari, maxTouchPoints: 5 })).toBe("Safari på iPad");
  });

  it("prefers userAgentData when the browser has it", () => {
    // Chromium's reduced user agent says Chrome even in Edge.
    expect(
      deviceName({
        userAgent: ua.windowsChrome,
        userAgentData: { brands: brands("Not_A Brand", "Microsoft Edge", "Chromium"), platform: "Windows" }
      })
    ).toBe("Edge på Windows");
    expect(
      deviceName({
        userAgent: ua.macChrome,
        userAgentData: { brands: brands("Google Chrome", "Chromium"), platform: "macOS" }
      })
    ).toBe("Chrome på Mac");
    expect(
      deviceName({
        userAgent: ua.chromeOS,
        userAgentData: { brands: brands("Chromium"), platform: "Chrome OS" }
      })
    ).toBe("Chrome på ChromeOS");
  });

  it("falls back to the user agent string for what userAgentData leaves out", () => {
    expect(
      deviceName({ userAgent: ua.androidSamsung, userAgentData: { brands: [], platform: "" } })
    ).toBe("Samsung Internet på Android");
  });

  it("uses the browser alone when the device is unknown", () => {
    expect(deviceName({ userAgent: "Mozilla/5.0 (Unknown) Gecko/20100101 Firefox/133.0" })).toBe(
      "Firefox"
    );
  });

  it("says Passkey when nothing is known", () => {
    expect(deviceName({ userAgent: "curl/8.0" })).toBe("Passkey");
    expect(deviceName({ userAgent: "" })).toBe("Passkey");
    expect(deviceName(undefined)).toBe("Passkey");
  });
});

describe("passkey label", () => {
  const google = "ea9b8d66-4d01-1d21-3ce4-b6b48cb575d4";
  const windowsHello = "08987058-cadc-4b81-b6e1-30de50dcbe96";
  const createdAt = new Date("2026-12-03T12:00:00Z");

  it("shows the name, then provider, date and sync", () => {
    expect(passkeyLabel({ name: "Chrome på Android", aaguid: google, createdAt, backedUp: true })).toEqual({
      title: "Chrome på Android",
      details: "Google Password Manager · Tillagd 3 dec. 2026 · Synkas mellan enheter"
    });
  });

  it("uses the provider as the title when there is no name, without repeating it", () => {
    expect(passkeyLabel({ name: null, aaguid: windowsHello, createdAt, backedUp: false })).toEqual({
      title: "Windows Hello",
      details: "Tillagd 3 dec. 2026"
    });
    expect(passkeyLabel({ name: "", aaguid: windowsHello, createdAt: null, backedUp: false })).toEqual({
      title: "Windows Hello",
      details: ""
    });
  });

  it("says Passkey when there is no name or known provider", () => {
    expect(
      passkeyLabel({
        name: undefined,
        aaguid: "00000000-0000-0000-0000-000000000000",
        createdAt: undefined,
        backedUp: true
      })
    ).toEqual({ title: "Passkey", details: "Synkas mellan enheter" });
  });

  it("accepts the date as a string", () => {
    expect(
      passkeyLabel({ name: "Min nyckel", createdAt: "2026-12-03T12:00:00.000Z", backedUp: false }).details
    ).toBe("Tillagd 3 dec. 2026");
  });
});

describe("passkey provider", () => {
  it("matches Better Auth's list", () => {
    expect(authenticatorNames).toEqual(commonAuthenticatorNames);
  });

  it("ignores case and the all-zero AAGUID", () => {
    expect(authenticatorName(" EA9B8D66-4D01-1D21-3CE4-B6B48CB575D4 ")).toBe("Google Password Manager");
    expect(authenticatorName("00000000-0000-0000-0000-000000000000")).toBeUndefined();
    expect(authenticatorName(null)).toBeUndefined();
  });
});

describe("passkey name", () => {
  it("is trimmed and 1–50 characters", () => {
    expect(passkeyNameSchema.parse("  Min iPhone ")).toBe("Min iPhone");
    expect(passkeyNameSchema.safeParse("   ").success).toBe(false);
    expect(passkeyNameSchema.safeParse("a".repeat(50)).success).toBe(true);
    expect(passkeyNameSchema.safeParse("a".repeat(51)).success).toBe(false);
  });
});
