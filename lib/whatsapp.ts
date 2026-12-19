import 'server-only';
import { getAdminClient } from '@/lib/supabase/admin';
import type { ResponseRecord } from '@/lib/rsvp/store';
import type { BookingRow } from '@/lib/bookings';

/**
 * WhatsApp Business Cloud API: the three approved templates, each with the guest's own invitation PDF as its header.
 * Template names and the language are fixed here on purpose (a stale env value once caused error #132001).
 */
export type WhatsAppTemplate = 'wedding_invitation' | 'rsvp_confirmed' | 'rsvp_booking_confirmed';
export type WhatsAppOutcome =
  | { ok: true; id: string | null; template: WhatsAppTemplate }
  | { ok: false; reason: 'not_configured' | 'failed'; message: string; template?: WhatsAppTemplate };

export const TEMPLATE_LANGUAGE = 'en';
export const PDF_FILENAME = 'Abigael and Brenton Wedding Invitation.pdf';
const GRAPH = () => `https://graph.facebook.com/${process.env.WHATSAPP_API_VERSION || 'v27.0'}`;

/** True when every credential needed to send through the WhatsApp Business Cloud API is present. */
export function whatsappConfigured(): boolean {
  return Boolean(process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID);
}

/** Automatic confirmations can be switched off in Vercel with WHATSAPP_AUTO_SEND=off (admin buttons keep working). */
export const autoSendEnabled = () => whatsappConfigured() && (process.env.WHATSAPP_AUTO_SEND || 'on').toLowerCase() !== 'off';

/** E.164 digits without "+": 07xx / 01xx become 2547xx / 2541xx. Returns '' when it cannot be a real number. */
export function waNumber(input: string): string {
  let s = input.replace(/[\s().\-]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  else if (s.startsWith('00')) s = s.slice(2);
  else if (/^0[17]\d{8}$/.test(s)) s = '254' + s.slice(1);
  else if (/^[17]\d{8}$/.test(s)) s = '254' + s;
  return /^[1-9]\d{7,14}$/.test(s) ? s : '';
}

/** Body parameters must never be empty, contain newlines/tabs, or have more than 4 consecutive spaces. */
export const bodyParam = (v: unknown): string => {
  const s = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {5,}/g, '    ').trim();
  return s || '-';
};

/** Which template a guest gets: not RSVP'd (added by admin) -> 1, RSVP'd without a booking -> 2, with a booking -> 3. */
export function pickTemplate(r: Pick<ResponseRecord, 'attending' | 'idempotencyKey'>, booking: BookingRow | null): WhatsAppTemplate | null {
  if (!r.attending) return null; // nothing to send to someone who declined
  if (isAdminCreated(r.idempotencyKey)) return 'wedding_invitation';
  return booking ? 'rsvp_booking_confirmed' : 'rsvp_confirmed';
}

/** Guests added by an admin ("New invitation") have a generated key; real RSVPs carry the browser's UUID. */
export const isAdminCreated = (key: string | null | undefined) => !!key && (key.startsWith('admin-') || /^[0-9a-f]{24}$/.test(key));

const fmtDay = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

/** The body variables for each template, in order. */
export function templateParams(t: WhatsAppTemplate, r: ResponseRecord, link: string, booking: BookingRow | null): string[] {
  const guests = r.guests.length || r.adults + r.children || 1;
  if (t === 'wedding_invitation') return [r.fullName, link];
  if (t === 'rsvp_confirmed') return [r.fullName, r.reference, String(guests), link];
  const b = booking!;
  const year = new Date(b.check_out + 'T00:00:00Z').getUTCFullYear();
  return [
    r.fullName,
    r.reference,
    String(guests),
    `${b.room_name} x ${b.rooms}`,
    `${fmtDay(b.check_in)} - ${fmtDay(b.check_out)} ${year}`,
    b.status === 'paid' ? `${b.currency} ${b.total.toLocaleString('en-KE')} paid` : `${b.currency} ${b.total.toLocaleString('en-KE')} received, being confirmed`,
    link,
  ];
}

/** Uploads the guest's PDF to Meta and returns the media id (preferred over a public link: nothing is exposed). */
async function uploadPdf(pdfBase64: string): Promise<{ id: string } | { error: string }> {
  const form = new FormData();
  form.append('messaging_product', 'whatsapp');
  form.append('type', 'application/pdf');
  form.append('file', new Blob([Buffer.from(pdfBase64, 'base64')], { type: 'application/pdf' }), PDF_FILENAME);
  const res = await fetch(`${GRAPH()}/${encodeURIComponent(process.env.WHATSAPP_PHONE_NUMBER_ID!)}/media`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}` },
    body: form,
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as { id?: string; error?: { message?: string } };
  if (!res.ok || !data.id) return { error: data.error?.message ? `WhatsApp media upload: ${data.error.message}` : 'WhatsApp rejected the PDF upload.' };
  return { id: data.id };
}

/**
 * The one send function. Uploads the PDF, builds the payload (document header + body variables), calls Meta.
 * On failure the exact JSON payload (never the token) is logged to the server log.
 */
export async function sendWhatsAppTemplate(opts: { to: string; template: WhatsAppTemplate; params: string[]; pdfBase64: string }): Promise<WhatsAppOutcome> {
  const { template } = opts;
  const phoneId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  if (!whatsappConfigured() || !phoneId) {
    return { ok: false, reason: 'not_configured', template, message: 'WhatsApp API is not configured (set WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID).' };
  }
  const to = waNumber(opts.to);
  if (!to) return { ok: false, reason: 'failed', template, message: 'This guest has no valid WhatsApp number.' };

  let payload: Record<string, unknown> | null = null;
  try {
    const media = await uploadPdf(opts.pdfBase64);
    if ('error' in media) {
      console.error('[whatsapp] media upload failed', { template, to, error: media.error });
      return { ok: false, reason: 'failed', template, message: media.error };
    }
    payload = {
      messaging_product: 'whatsapp',
      to,
      type: 'template',
      template: {
        name: template,
        language: { code: TEMPLATE_LANGUAGE },
        components: [
          { type: 'header', parameters: [{ type: 'document', document: { id: media.id, filename: PDF_FILENAME } }] },
          { type: 'body', parameters: opts.params.map((p) => ({ type: 'text', text: bodyParam(p) })) },
        ],
      },
    };
    const res = await fetch(`${GRAPH()}/${encodeURIComponent(phoneId)}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${process.env.WHATSAPP_TOKEN}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as { messages?: { id?: string }[]; error?: { message?: string; code?: number } };
    if (!res.ok) {
      console.error('[whatsapp] send failed', JSON.stringify({ status: res.status, error: data.error, payload }));
      return { ok: false, reason: 'failed', template, message: data.error?.message ? `WhatsApp (#${data.error.code ?? res.status}): ${data.error.message}` : 'WhatsApp rejected the message.' };
    }
    return { ok: true, id: data.messages?.[0]?.id ?? null, template };
  } catch (e) {
    console.error('[whatsapp] send threw', JSON.stringify({ error: String(e), payload }));
    return { ok: false, reason: 'failed', template, message: 'Could not reach WhatsApp. Please try again.' };
  }
}

/* ---------- automatic, once-only confirmations ---------- */

type Claim = 'wa_confirmed_at' | 'wa_booking_confirmed_at';

/** Atomically marks "sent" before sending; returns false if it was already claimed (or the column does not exist yet). */
async function claim(responseId: string, col: Claim): Promise<boolean> {
  const { data, error } = await getAdminClient().from('wedding_responses').update({ [col]: new Date().toISOString() }).eq('id', responseId).is(col, null).select('id');
  return !error && !!data?.length;
}
const unclaim = (responseId: string, col: Claim) => getAdminClient().from('wedding_responses').update({ [col]: null }).eq('id', responseId).then(() => {}, () => {});

/**
 * Right after an RSVP (or its paid room booking): sends template 2 or 3 automatically, exactly once per RSVP.
 * Never throws. A failed send releases the claim so the admin button (or a later attempt) can still deliver it.
 */
export async function autoSendConfirmation(r: ResponseRecord, link: string, pdfBase64: string, booking: BookingRow | null): Promise<WhatsAppOutcome | { ok: false; reason: 'skipped'; message: string }> {
  if (!autoSendEnabled()) return { ok: false, reason: 'skipped', message: 'Automatic WhatsApp is off.' };
  const template = pickTemplate(r, booking);
  if (!template || template === 'wedding_invitation') return { ok: false, reason: 'skipped', message: 'No automatic template for this guest.' };
  const col: Claim = template === 'rsvp_booking_confirmed' ? 'wa_booking_confirmed_at' : 'wa_confirmed_at';
  if (!(await claim(r.id, col))) return { ok: false, reason: 'skipped', message: 'Already sent.' };
  const out = await sendWhatsAppTemplate({ to: r.whatsapp, template, params: templateParams(template, r, link, booking), pdfBase64 });
  if (!out.ok) await unclaim(r.id, col);
  return out;
}
