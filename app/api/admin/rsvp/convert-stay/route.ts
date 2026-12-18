import { requireAdminApi } from '@/lib/admin-auth';
import { getAdminClient } from '@/lib/supabase/admin';
import { getResponseById } from '@/lib/rsvp/store';
import { stay } from '@/lib/content';
import { mpesaNumber } from '@/lib/booking-rules';
import { liveBookingForResponse, newReference, reserveBooking, roomById, type BookingRow } from '@/lib/bookings';
import { sendPaymentLinkEmail } from '@/lib/email/booking-confirmation';
import { getSiteUrl } from '@/lib/payhero';

export const dynamic = 'force-dynamic';

/**
 * Admin: convert a legacy RSVP accommodation request into a real booking linked to that RSVP. Holds the units, leaves the
 * old request untouched, and returns the payment link (also emailed when email is configured). Never runs automatically.
 */
export async function POST(req: Request) {
  const denied = await requireAdminApi(req);
  if (denied) return denied;
  const b = (await req.json().catch(() => ({}))) as { responseId?: unknown };
  if (typeof b.responseId !== 'string') return Response.json({ error: 'Invalid request.' }, { status: 400 });

  const rsvp = await getResponseById(b.responseId).catch(() => null);
  if (!rsvp || !rsvp.stay) return Response.json({ error: 'That RSVP has no legacy accommodation request.' }, { status: 404 });
  const existing = await liveBookingForResponse(rsvp.id);
  if (existing) return Response.json({ error: `This RSVP already has booking ${existing.reference}.`, reference: existing.reference }, { status: 409 });

  const s = rsvp.stay;
  const room = roomById(s.roomType);
  const hotel = stay.hotels.find((h) => h.rooms.some((r) => r.id === s.roomType));
  if (!room || !hotel) return Response.json({ error: 'That room category no longer exists.' }, { status: 409 });
  const phone = mpesaNumber(rsvp.whatsapp);
  if (!phone) return Response.json({ error: `The guest's WhatsApp number (${rsvp.whatsapp}) is not a Kenyan M-Pesa number. Ask them for one and book it from the Stay page.` }, { status: 422 });

  const nights = Math.max(1, Math.round((Date.parse(s.checkOut) - Date.parse(s.checkIn)) / 86_400_000));
  const reference = newReference();
  const reserved = await reserveBooking(
    {
      reference,
      guest_id: '',
      response_id: rsvp.id,
      full_name: rsvp.fullName,
      email: rsvp.email,
      phone,
      hotel_id: hotel.id,
      hotel_name: hotel.name,
      room_id: room.id,
      room_name: room.name,
      check_in: s.checkIn,
      check_out: s.checkOut,
      nights,
      rooms: s.units,
      guests: s.occupantsCount,
      notes: [s.occupantNames.join(', '), s.specialRequests].filter(Boolean).join(' · ').slice(0, 600),
      currency: 'KES',
      price_per_night: room.pricePerNight,
      total: room.pricePerNight * s.units * nights,
    },
    room,
  );
  if (reserved.error) return Response.json({ error: 'Could not create the booking.' }, { status: 500 });
  if (!reserved.ok) return Response.json({ error: `Only ${reserved.left} ${room.name} unit(s) left, so ${s.units} cannot be held.` }, { status: 409 });

  const { data: row } = await getAdminClient().from('wedding_bookings').select('*').eq('reference', reference).maybeSingle<BookingRow>();
  const payUrl = `${getSiteUrl(req)}/stay/booking/${reference}`;
  let emailed = false;
  if (row) emailed = await sendPaymentLinkEmail(row, payUrl).catch(() => false);
  const text = `Hello ${rsvp.fullName.split(' ')[0]}, we have set aside ${s.units} × ${room.name} for you at Sultan Palace. Your room is confirmed once your M-Pesa payment completes. Pay here: ${payUrl}`;
  const waLink = `https://wa.me/${rsvp.whatsapp.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`;
  return Response.json({ ok: true, reference, payUrl, waLink, emailed });
}
