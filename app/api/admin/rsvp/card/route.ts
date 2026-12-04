import { requireAdminApi } from '@/lib/admin-auth';
import { getResponseById } from '@/lib/rsvp/store';
import { buildCard } from '@/lib/rsvp/card';
import { siteOrigin } from '@/lib/rsvp/qr';

export const dynamic = 'force-dynamic';

/** Admin: the data needed to draw one guest's invitation (name, party, QR code) in the browser. */
export async function GET(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const id = new URL(req.url).searchParams.get('id') ?? '';
  const record = id ? await getResponseById(id).catch(() => null) : null;
  if (!record) return Response.json({ error: 'RSVP not found.' }, { status: 404 });
  if (!record.attending) return Response.json({ error: 'This guest declined, so there is no invitation.' }, { status: 400 });
  const card = await buildCard(record, siteOrigin(req));
  return Response.json({ card, fullName: record.fullName, email: record.email, whatsapp: record.whatsapp }, { headers: { 'Cache-Control': 'no-store' } });
}
