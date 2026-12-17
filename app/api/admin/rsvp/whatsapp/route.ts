import { requireAdminApi } from '@/lib/admin-auth';
import { getResponseById, rotateViewToken } from '@/lib/rsvp/store';
import { siteOrigin } from '@/lib/rsvp/qr';
import { sendInvitationWhatsApp, whatsappConfigured } from '@/lib/whatsapp';

export const dynamic = 'force-dynamic';

/** Admin: send a guest their private invitation link directly through the WhatsApp Business API. */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  if (!whatsappConfigured()) {
    return Response.json({ error: 'The WhatsApp API is not connected yet (add WHATSAPP_TOKEN and WHATSAPP_PHONE_NUMBER_ID in Vercel). Use “Send on WhatsApp” to send it from your own phone meanwhile.' }, { status: 503 });
  }
  const b = (await req.json().catch(() => ({}))) as { responseId?: unknown };
  if (typeof b.responseId !== 'string') return Response.json({ error: 'Invalid request.' }, { status: 400 });
  const record = await getResponseById(b.responseId).catch(() => null);
  if (!record || !record.attending) return Response.json({ error: 'No invitation for this guest.' }, { status: 404 });

  const { token, rollback } = await rotateViewToken(record.id);
  const out = await sendInvitationWhatsApp(record.whatsapp, `${siteOrigin(req)}/invitation/${token}`, siteOrigin(req));
  if (!out.ok) {
    await rollback(); // keep the previously shared link working when nothing was delivered
    return Response.json({ error: out.message }, { status: out.reason === 'not_configured' ? 503 : 502 });
  }
  return Response.json({ ok: true, to: record.whatsapp, id: out.id });
}
