import { getAdminClient } from '@/lib/supabase/admin';
import { getSiteAccess } from '@/lib/guest-session';
import { getResponseByViewToken } from '@/lib/rsvp/store';
import { isWellFormedToken } from '@/lib/invitations/tokens';
import { rateLimit, clientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * After a guest pays for a room on the RSVP form and the RSVP is saved, attach the booking to that RSVP.
 * Needs the RSVP's private view token AND a booking made with the same email that is not linked yet.
 */
export async function POST(req: Request) {
  if (!rateLimit(`book-link:${clientIp(req)}`, 20, 10 * 60_000)) return Response.json({ error: 'Too many attempts.' }, { status: 429 });
  const access = await getSiteAccess();
  if (!access.allowed) return Response.json({ error: 'Forbidden' }, { status: 403 });
  const b = (await req.json().catch(() => ({}))) as { reference?: unknown; viewToken?: unknown };
  if (typeof b.reference !== 'string' || typeof b.viewToken !== 'string' || !isWellFormedToken(b.viewToken)) return Response.json({ error: 'Invalid request.' }, { status: 400 });
  const rsvp = await getResponseByViewToken(b.viewToken).catch(() => null);
  if (!rsvp) return Response.json({ error: 'RSVP not found.' }, { status: 404 });
  const { data, error } = await getAdminClient()
    .from('wedding_bookings')
    .update({ response_id: rsvp.id })
    .eq('reference', b.reference)
    .is('response_id', null)
    .eq('email', rsvp.email.toLowerCase())
    .select('reference');
  if (error || !data?.length) return Response.json({ error: 'Could not link the booking.' }, { status: 409 });
  return Response.json({ ok: true });
}
