import 'server-only';
import QRCode from 'qrcode';

/**
 * What a QR code contains: a URL carrying a random 128-bit verification id. NO personal data is ever encoded.
 * Opening the URL in a normal phone camera shows a neutral page; only a signed-in administrator is taken to
 * the check-in screen, where the server looks the guest up.
 */
export const isWellFormedQr = (code: unknown): code is string => typeof code === 'string' && /^[A-Za-z0-9_-]{22}$/.test(code);

const isLocal = (u: string) => /^https?:\/\/(localhost|127\.|0\.0\.0\.0|\[::1\])/i.test(u);

/**
 * The public address that QR codes and links point to. In production it is never localhost: a localhost value
 * in NEXT_PUBLIC_SITE_URL is ignored and the live address (the request's own, or Vercel's) is used instead.
 */
export function siteOrigin(req?: Request): string {
  const production = process.env.NODE_ENV === 'production';
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim().replace(/\/$/, '');
  if (configured && !(production && isLocal(configured))) return configured;
  if (req) {
    const origin = new URL(req.url).origin;
    if (!(production && isLocal(origin))) return origin;
  }
  const vercel = process.env.VERCEL_PROJECT_PRODUCTION_URL || process.env.VERCEL_URL;
  if (production && vercel) return `https://${vercel}`;
  return configured || '';
}

export const qrTargetUrl = (origin: string, qrToken: string) => `${origin}/v/${qrToken}`;

const OPTIONS = { errorCorrectionLevel: 'M' as const, margin: 2, width: 560, color: { dark: '#3a0d18', light: '#ffffff' } };

export const qrDataUrl = (url: string) => QRCode.toDataURL(url, OPTIONS);
export const qrPng = (url: string) => QRCode.toBuffer(url, { ...OPTIONS, type: 'png' });
