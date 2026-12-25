const BASE64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/**
 * Decode base64 text to bytes. Works in JavaScript without atob, so it runs
 * the same on Android and on the web.
 */
export function base64ToBytes(input: string): Uint8Array {
  const clean = input.replace(/-/g, '+').replace(/_/g, '/').replace(/[^A-Za-z0-9+/]/g, '');
  const fullGroups = Math.floor(clean.length / 4);
  const remainder = clean.length % 4;
  const byteLength = fullGroups * 3 + (remainder === 2 ? 1 : remainder === 3 ? 2 : 0);
  const bytes = new Uint8Array(byteLength);
  let byteIndex = 0;
  let charIndex = 0;
  for (let group = 0; group < fullGroups; group++) {
    const c1 = BASE64_CHARS.indexOf(clean[charIndex]);
    const c2 = BASE64_CHARS.indexOf(clean[charIndex + 1]);
    const c3 = BASE64_CHARS.indexOf(clean[charIndex + 2]);
    const c4 = BASE64_CHARS.indexOf(clean[charIndex + 3]);
    charIndex += 4;
    bytes[byteIndex++] = (c1 << 2) | (c2 >> 4);
    bytes[byteIndex++] = ((c2 & 15) << 4) | (c3 >> 2);
    bytes[byteIndex++] = ((c3 & 3) << 6) | c4;
  }
  if (remainder >= 2) {
    const c1 = BASE64_CHARS.indexOf(clean[charIndex]);
    const c2 = BASE64_CHARS.indexOf(clean[charIndex + 1]);
    bytes[byteIndex++] = (c1 << 2) | (c2 >> 4);
    if (remainder === 3) {
      const c3 = BASE64_CHARS.indexOf(clean[charIndex + 2]);
      bytes[byteIndex++] = ((c2 & 15) << 4) | (c3 >> 2);
    }
  }
  return bytes;
}

/** Encode bytes as base64 text without line breaks. Works on Android and on the web. */
export function bytesToBase64(bytes: Uint8Array): string {
  let result = '';
  const length = bytes.length;
  for (let i = 0; i < length; i += 3) {
    const b1 = bytes[i];
    const b2 = i + 1 < length ? bytes[i + 1] : 0;
    const b3 = i + 2 < length ? bytes[i + 2] : 0;
    const triple = (b1 << 16) | (b2 << 8) | b3;
    result += BASE64_CHARS[(triple >> 18) & 63];
    result += BASE64_CHARS[(triple >> 12) & 63];
    result += i + 1 < length ? BASE64_CHARS[(triple >> 6) & 63] : '=';
    result += i + 2 < length ? BASE64_CHARS[triple & 63] : '=';
  }
  return result;
}
