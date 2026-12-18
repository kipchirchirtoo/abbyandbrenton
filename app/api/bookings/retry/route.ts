import { getAdminClient } from '@/lib/supabase/admin';
import { getSiteAccess } from '@/lib/guest-session';
import { renewBooking, roomById, startPayment, type BookingRow } from '@/lib/bookings';
import { payheroConfigured } from '@/lib/payhero';
import { mpesaNumber } from '@/lib/booking-rules';
import { rateLimit, clientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * Retry payment on the SAME booking (same reference, no duplicate): renews the 30-minute hold if the units are still
 * free, then sends a fresh M-Pesa prompt. Allowed for failed / cancelled / timed-out bookings only.
 */
export async function POST(req: Request) {
  if (!payheroConfigured()) return Response.json({ error: 'Payments are unavailable right now.', code: 'payments_unavailable' }, { status: 503 });
  if (!rateLimit(`book-retry:${clientIp(req)}`, 10, 10 * 60_000)) return Response.json({ error: 'Too many attempts. Please wait a few minutes.' }, { status: 429 });
  const access = await getSiteAccess();
  if (!access.allowed) return Response.json({ error: 'Forbidden' }, { status: 403 });

  const body = (await req.json().catch(() => null)) as { reference?: string; phone?: string } | null;
  const reference = String(body?.reference ?? '').trim();
  if (!/^AB-[0-9A-F]{6,12}$/.test(reference)) return Response.json({ error: 'Invalid booking reference.' }, { status: 400 });
  let phone: string | undefined;
  if (body?.phone) {
    phone = mpesaNumber(String(body.phone));
    if (!phone) return Response.json({ error: 'Please enter a valid Kenyan M-Pesa number (07… or 01…).' }, { status: 400 });
  }

  const db = getAdminClient();
  const { data: b } = await db.from('wedding_bookings').select('*').eq('reference', reference).maybeSingle<BookingRow>();
  if (!b) return Response.json({ error: 'Booking not found.' }, { status: 404 });
  if (b.status === 'paid' || b.status === 'review') return Response.json({ error: 'This booking has already been paid.', code: 'already_paid', status: b.status }, { status: 409 });
  const room = roomById(b.room_id);
  if (!room) return Response.json({ error: 'That room is no longer available.' }, { status: 409 });

  const renewed = await renewBooking(reference, room);
  if (!renewed.ok) {
    if (renewed.reason === 'sold_out') {
      return Response.json({ error: `Sorry, ${room.name} has since been booked by someone else, so this room can no longer be held.`, code: 'sold_out', left: renewed.left ?? 0 }, { status: 409 });
    }
    if (renewed.reason === 'cancelled') return Response.json({ error: 'This booking was cancelled. Please make a new booking.', code: 'sold_out' }, { status: 409 });
    return Response.json({ error: 'We could not renew your booking. Please try again.' }, { status: 500 });
  }
  if (phone && phone !== b.phone) await db.from('wedding_bookings').update({ phone }).eq('reference', reference);

  const fresh = { ...b, phone: phone ?? b.phone, status: 'pending' as const };
  const pay = await startPayment(fresh, req, phone);
  if (!pay.ok) return Response.json({ error: pay.message, code: pay.code ?? 'stk_failed', reference, retry: true }, { status: 502 });
  return Response.json({ ok: true, reference, total: b.total, phone: phone ?? b.phone, status: 'pending', message: pay.message });
}
