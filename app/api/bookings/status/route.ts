import { getAdminClient } from '@/lib/supabase/admin';
import { applyPayHeroBookingResult, isNoRoom, type BookingRow } from '@/lib/bookings';
import { payheroConfigured, verifyPayHeroTransaction } from '@/lib/payhero';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const ref = (url.searchParams.get('reference') || '').trim();
  if (!/^AB-[0-9A-F]{12}$/.test(ref)) {
    return Response.json({ error: 'Invalid booking reference' }, { status: 400 });
  }

  const db = getAdminClient();
  let { data: booking } = await db.from('wedding_bookings').select('*').eq('reference', ref).maybeSingle<BookingRow>();
  if (!booking) {
    return Response.json({ error: 'Booking not found' }, { status: 404 });
  }

  if (booking.status === 'pending' && payheroConfigured()) {
    const ph = await verifyPayHeroTransaction(ref).catch(() => null);
    if (ph && ph.success) {
      await applyPayHeroBookingResult(ref, {
        success: true,
        amount: ph.amount ?? booking.total,
        receipt: ph.receipt || ref,
      });
      const reloaded = await db.from('wedding_bookings').select('*').eq('reference', ref).maybeSingle<BookingRow>();
      if (reloaded.data) booking = reloaded.data;
    }
  }

  return Response.json({
    status: booking.status,
    reference: booking.reference,
    total: booking.total,
    hotelName: booking.hotel_name,
    roomName: booking.room_name,
    paymentNote: booking.payment_note,
    noRoom: isNoRoom(booking),
    nights: booking.nights,
    units: booking.rooms,
    configured: payheroConfigured(),
  });
}
