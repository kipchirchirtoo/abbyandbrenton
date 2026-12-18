import { getAdminClient } from '@/lib/supabase/admin';
import { getSessionToken, getSiteAccess } from '@/lib/guest-session';
import { getInvitation } from '@/lib/invitations/validation';
import { getResponseByViewToken } from '@/lib/rsvp/store';
import { isWellFormedToken } from '@/lib/invitations/tokens';
import { newReference, parseBooking, reserveBooking, liveBookingForResponse, partyBookingFor, startPayment, roomsLeft, type BookingRow } from '@/lib/bookings';
import { payheroConfigured } from '@/lib/payhero';
import { rateLimit, clientIp } from '@/lib/rate-limit';

export const dynamic = 'force-dynamic';

/**
 * Creates a booking and holds its units in ONE atomic database step (so two guests can never take the last unit),
 * then sends the in-site PayHero M-Pesa STK push. Used by /stay and by the RSVP form (which passes the RSVP's private
 * view token so the booking is linked to that RSVP). Nothing is confirmed until M-Pesa confirms the payment.
 */
export async function POST(req: Request) {
  const origin = req.headers.get('origin');
  const host = req.headers.get('host');
  if (origin && host) {
    try {
      const oHost = new URL(origin).host;
      if (oHost !== host && !oHost.endsWith('vercel.app')) return Response.json({ error: 'Forbidden' }, { status: 403 });
    } catch {}
  }

  if (!payheroConfigured()) {
    return Response.json({ error: 'Payments are unavailable right now.', code: 'payments_unavailable' }, { status: 503 });
  }
  // Loose limit on every request (so form typos don't lock a guest out); strict limit below applies only to real bookings.
  if (!rateLimit(`book-any:${clientIp(req)}`, 60, 10 * 60_000)) {
    return Response.json({ error: 'Too many attempts. Please wait a few minutes and try again.' }, { status: 429 });
  }
  const access = await getSiteAccess();
  if (!access.allowed) return Response.json({ error: 'Forbidden' }, { status: 403 });

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Invalid request.' }, { status: 400 });
  }
  const parsed = parseBooking(body);
  if ('error' in parsed) return Response.json({ error: parsed.error }, { status: 400 });
  const { input, hotel, room, nights, total } = parsed;
  if (!rateLimit(`book-create:${clientIp(req)}`, 8, 10 * 60_000)) {
    return Response.json({ error: 'Too many bookings from this connection. Please wait a few minutes.' }, { status: 429 });
  }

  const raw = body as { viewToken?: unknown; separate?: unknown };
  let responseId: string | null = null;
  if (typeof raw.viewToken === 'string' && isWellFormedToken(raw.viewToken)) {
    const rsvp = await getResponseByViewToken(raw.viewToken).catch(() => null);
    if (rsvp) responseId = rsvp.id;
  }

  // One booking per RSVP: if this RSVP already holds a room, send the guest to it instead of creating a duplicate.
  if (responseId) {
    const existing = await liveBookingForResponse(responseId);
    if (existing) {
      return Response.json(
        { error: 'This RSVP already has a room booking.', code: 'already_booked', reference: existing.reference, status: existing.status },
        { status: 409 },
      );
    }
  }
  // Party rule: the main guest books for the whole party. A companion sees who already booked, and may book separately.
  if (!raw.separate) {
    const party = await partyBookingFor(input.email).catch(() => null);
    if (party) {
      return Response.json(
        { error: `A room is already booked for your party by ${party.bookerFirstName}.`, code: 'party_booked', booker: party.bookerFirstName, roomName: party.roomName },
        { status: 409 },
      );
    }
  }

  let guestId: string | null = null;
  const token = await getSessionToken();
  if (token) {
    const inv = await getInvitation(token).catch(() => null);
    if (inv && inv.status === 'valid') guestId = inv.guest.id;
  }

  const reference = newReference();
  const reserved = await reserveBooking(
    {
      reference,
      guest_id: guestId ?? '',
      response_id: responseId ?? '',
      full_name: input.fullName,
      email: input.email,
      phone: input.phone,
      hotel_id: hotel.id,
      hotel_name: hotel.name,
      room_id: room.id,
      room_name: room.name,
      check_in: input.checkIn,
      check_out: input.checkOut,
      nights,
      rooms: input.rooms,
      guests: input.guests,
      notes: input.notes,
      currency: 'KES',
      price_per_night: room.pricePerNight,
      total,
    },
    room,
  );
  if (reserved.error) return Response.json({ error: 'We could not save your booking. Please try again.' }, { status: 500 });
  if (!reserved.ok) {
    const left = reserved.left;
    return Response.json(
      {
        error: left === 0 ? `Sorry, ${room.name} is fully booked.` : `Only ${left} ${room.name} unit${left === 1 ? ' is' : 's are'} left. Please choose fewer units.`,
        code: 'sold_out',
        left,
      },
      { status: 409 },
    );
  }

  const { data: row } = await getAdminClient().from('wedding_bookings').select('*').eq('reference', reference).maybeSingle<BookingRow>();
  if (!row) return Response.json({ error: 'We could not save your booking. Please try again.' }, { status: 500 });

  const pay = await startPayment(row, req);
  if (!pay.ok) {
    // The booking exists (held briefly, marked failed) so the guest can retry on the SAME reference.
    return Response.json({ error: pay.message, code: pay.code ?? 'stk_failed', reference, total, retry: true }, { status: 502 });
  }
  await roomsLeft(room.id, { fresh: true }).catch(() => {}); // refresh the cached availability
  return Response.json({ ok: true, reference, total, phone: input.phone, status: 'pending', message: pay.message });
}
