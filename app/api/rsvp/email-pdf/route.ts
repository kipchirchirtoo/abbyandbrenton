import { rateLimit, clientIp } from '@/lib/rate-limit';
import { getResponseByViewToken, markEmailSent } from '@/lib/rsvp/store';
import { siteOrigin } from '@/lib/rsvp/qr';
import { readPdfBase64 } from '@/lib/rsvp/pdf-upload';
import { sendRsvpEmail } from '@/lib/email/rsvp-invitation';
import { autoSendConfirmation } from '@/lib/whatsapp';
import { paidBookingForResponse } from '@/lib/bookings';

export const dynamic = 'force-dynamic';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/**
 * After a successful RSVP the browser builds the guest's invitation PDF and posts it here with their secret link token.
 * The server only ever emails it to the address on that RSVP, and only a real PDF is accepted.
 */
export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  if (origin && host && new URL(origin).host !== host) return json({ error: 'Forbidden' }, 403);
  if (!rateLimit(`rsvp-pdf-ip:${clientIp(req)}`, 10, 60 * 60_000)) return json({ error: 'Too many requests.' }, 429);

  const b = (await req.json().catch(() => ({}))) as { token?: unknown; pdf?: unknown };
  const token = typeof b.token === 'string' ? b.token : '';
  const pdf = readPdfBase64(b.pdf);
  if (!/^[A-Za-z0-9_-]{43}$/.test(token) || !pdf) return json({ error: 'Invalid request.' }, 400);
  if (!rateLimit(`rsvp-pdf-token:${token}`, 3, 60 * 60_000)) return json({ error: 'Too many requests.' }, 429);

  const record = await getResponseByViewToken(token).catch(() => null);
  if (!record || !record.attending) return json({ error: 'Not found.' }, 404);

  const site = siteOrigin(req);
  const status = await sendRsvpEmail(record, { viewUrl: `${site}/invitation/${token}`, qrImageUrl: `${site}/api/qr/${record.qrToken}`, kind: 'pdf', pdfBase64: pdf });
  if (status === 'sent') await markEmailSent(record.id, 'link').catch(() => {});

  // Automatic WhatsApp confirmation with this same PDF: only for an RSVP made in the last 15 minutes (so opening an old
  // link can never message anyone), and at most once per RSVP (claimed in the database).
  let whatsapp: string = 'skipped';
  if (Date.now() - Date.parse(record.submittedAt) < 15 * 60_000) {
    const booking = await paidBookingForResponse(record.id).catch(() => null);
    const out = await autoSendConfirmation(record, `${site}/invitation/${token}`, pdf, booking).catch(() => null);
    whatsapp = out ? (out.ok ? 'sent' : out.reason) : 'failed';
  }
  return json({ status, whatsapp });
}
