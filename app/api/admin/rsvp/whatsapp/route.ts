import { requireAdminApi } from '@/lib/admin-auth';
import { getResponseById, rotateViewToken, markEmailSent } from '@/lib/rsvp/store';
import { siteOrigin } from '@/lib/rsvp/qr';
import { readPdfBase64 } from '@/lib/rsvp/pdf-upload';
import { paidBookingForResponse } from '@/lib/bookings';
import { pickTemplate, sendWhatsAppTemplate, templateParams, whatsappConfigured } from '@/lib/whatsapp';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Admin: send a guest their invitation on WhatsApp through the API. The template is chosen automatically:
 * not RSVP'd (added by admin) -> wedding_invitation, RSVP'd without a room -> rsvp_confirmed, with a paid room -> rsvp_booking_confirmed.
 * The guest's personalised PDF is built in the admin's browser (identical to "Download PDF") and posted here.
 */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  if (!whatsappConfigured()) {
    return Response.json({ error: 'The WhatsApp API is not connected yet (add WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Vercel). Use “Send on WhatsApp” to send it from your own phone meanwhile.' }, { status: 503 });
  }
  const b = (await req.json().catch(() => ({}))) as { responseId?: unknown; pdf?: unknown };
  const pdf = readPdfBase64(b.pdf);
  if (typeof b.responseId !== 'string') return Response.json({ error: 'Invalid request.' }, { status: 400 });
  if (!pdf) return Response.json({ error: 'The invitation PDF was not attached. Open the guest’s invitation and press the button there.' }, { status: 400 });
  const record = await getResponseById(b.responseId).catch(() => null);
  if (!record) return Response.json({ error: 'RSVP not found.' }, { status: 404 });
  const booking = await paidBookingForResponse(record.id).catch(() => null);
  const template = pickTemplate(record, booking);
  if (!template) return Response.json({ error: 'This guest declined, so there is no invitation to send.' }, { status: 400 });

  const { token, rollback } = await rotateViewToken(record.id);
  const site = siteOrigin(req);
  const link = `${site}/invitation/${token}`;
  const out = await sendWhatsAppTemplate({ to: record.whatsapp, template, params: templateParams(template, record, link, booking), pdfBase64: pdf });
  if (!out.ok) {
    await rollback(); // keep the previously shared link working when nothing was delivered
    return Response.json({ error: out.message, template }, { status: out.reason === 'not_configured' ? 503 : 502 });
  }
  await markEmailSent(record.id, 'link').catch(() => {});
  return Response.json({ ok: true, to: record.whatsapp, id: out.id, template });
}
