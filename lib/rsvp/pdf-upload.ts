import 'server-only';

/** Accepts a base64 PDF made in the browser: must be a real PDF and no larger than about 3 MB. Returns the base64, or null. */
export function readPdfBase64(value: unknown): string | null {
  if (typeof value !== 'string' || value.length < 100 || value.length > 4_000_000) return null;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const head = Buffer.from(value.slice(0, 16), 'base64').toString('latin1');
  return head.startsWith('%PDF') ? value : null;
}
