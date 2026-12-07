import {
  isAllowedWhatsAppUrl,
  PROTOCOL_SCHEME,
  WHATSAPP_WEB_URL,
} from "../shared/constants";

const PHONE_PATTERN = /^\+?\d{1,20}$/;
const INVITE_CODE_PATTERN = /^[A-Za-z0-9_-]{4,64}$/;

/**
 * Extracts the first `whatsapp://` URI argument from process argv.
 */
export function extractProtocolUrlFromArgv(
  argv: readonly string[]
): string | null {
  const prefix = `${PROTOCOL_SCHEME}://`;
  for (const arg of argv) {
    if (typeof arg === "string" && arg.toLowerCase().startsWith(prefix)) {
      return arg;
    }
  }
  return null;
}

/**
 * Safely converts a `whatsapp://send` or `whatsapp://chat` deep link into an
 * allowlisted `https://web.whatsapp.com/...` URL without permitting arbitrary
 * paths or host injection.
 */
export function parseWhatsAppProtocolUrl(rawUrl: string): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== `${PROTOCOL_SCHEME}:`) {
    return null;
  }

  // Reject userinfo or non-empty ports inside whatsapp:// URIs
  if (parsed.username || parsed.password || parsed.port) {
    return null;
  }

  const action = parsed.hostname.toLowerCase();
  const normalizedPath = parsed.pathname.replace(/\/+$/, "");
  if (normalizedPath !== "" && normalizedPath !== "/") {
    return null;
  }

  if (action === "send") {
    const target = new URL("send", WHATSAPP_WEB_URL);
    const rawPhone = parsed.searchParams.get("phone");
    const rawText = parsed.searchParams.get("text");

    if (rawPhone !== null) {
      const compactPhone = rawPhone.replace(/[\s()-]/g, "");
      if (!PHONE_PATTERN.test(compactPhone)) {
        return null;
      }
      target.searchParams.set("phone", compactPhone.replace(/^\+/, ""));
    }

    if (rawText !== null) {
      if (rawText.length > 4096) {
        return null;
      }
      target.searchParams.set("text", rawText);
    }

    if (
      !target.searchParams.has("phone") &&
      !target.searchParams.has("text")
    ) {
      return null;
    }

    const result = target.toString();
    return isAllowedWhatsAppUrl(result) ? result : null;
  }

  if (action === "chat") {
    const code = parsed.searchParams.get("code");
    if (!code || !INVITE_CODE_PATTERN.test(code)) {
      return null;
    }

    const target = new URL("accept", WHATSAPP_WEB_URL);
    target.searchParams.set("code", code);

    const result = target.toString();
    return isAllowedWhatsAppUrl(result) ? result : null;
  }

  return null;
}
