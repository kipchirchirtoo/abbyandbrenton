import { getSiteAccess } from '@/lib/guest-session';
import { partyBookingFor } from '@/lib/bookings';
import { rateLimit, clientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/** "Is a room already booked for the party I was listed in?" Returns only the booker's first name and the room type. */
export async function GET(req: Request) {
  if (!rateLimit(`party-check:${clientIp(req)}`, 30, 10 * 60_000)) return Response.json({ party: null }, { status: 429 });
  const access = await getSiteAccess();
  if (!access.allowed) return Response.json({ party: null }, { status: 403 });
  const email = (new URL(req.url).searchParams.get('email') || '').trim().toLowerCase();
  if (!/^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/.test(email)) return Response.json({ party: null });
  const party = await partyBookingFor(email).catch(() => null);
  return Response.json({ party: party ? { bookerFirstName: party.bookerFirstName, roomName: party.roomName } : null }, { headers: { 'Cache-Control': 'no-store' } });
}
