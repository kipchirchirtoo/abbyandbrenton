import { requireAdminApi } from '@/lib/admin-auth';
import { getResponseById, rotateViewToken } from '@/lib/rsvp/store';
import { siteOrigin } from '@/lib/rsvp/qr';

export const dynamic = 'force-dynamic';

/** Admin: a fresh private invitation link for one guest (to share by WhatsApp or copy). The previous link stops working. */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as { responseId?: unknown };
  if (typeof b.responseId !== 'string') return Response.json({ error: 'Invalid request.' }, { status: 400 });
  const record = await getResponseById(b.responseId).catch(() => null);
  if (!record || !record.attending) return Response.json({ error: 'No invitation for this guest.' }, { status: 404 });
  const { token } = await rotateViewToken(record.id);
  return Response.json({ viewUrl: `${siteOrigin(req)}/invitation/${token}`, whatsapp: record.whatsapp, name: record.fullName }, { headers: { 'Cache-Control': 'no-store' } });
}
