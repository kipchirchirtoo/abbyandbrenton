import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import PageHero from '@/components/site/PageHero';
import PrivateAccess from '@/components/PrivateAccess';
import { getSiteAccess } from '@/lib/guest-session';
import { getAdminClient } from '@/lib/supabase/admin';
import { applyPayHeroBookingResult, isNoRoom, type BookingRow } from '@/lib/bookings';
import PaymentPanel from '@/components/booking/PaymentPanel';
import { CONFIRM_RULE } from '@/lib/booking-rules';
import { payheroConfigured, verifyPayHeroTransaction } from '@/lib/payhero';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Your booking — Abigael & Brenton', robots: { index: false, follow: false } };

const fmt = (iso: string) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

async function load(reference: string) {
  const { data } = await getAdminClient().from('wedding_bookings').select('*').eq('reference', reference).maybeSingle<BookingRow>();
  return data;
}

export default async function BookingStatus({ params }: { params: Promise<{ reference: string }> }) {
  const access = await getSiteAccess();
  if (!access.allowed) return <PrivateAccess reason={access.reason} />;

  const { reference } = await params;
  if (!/^AB-[0-9A-F]{6,12}$/.test(reference)) notFound();

  let booking = await load(reference);
  if (!booking) notFound();

  // Verify directly with PayHero in case the callback is a moment behind.
  if ((booking.status === 'pending' || booking.status === 'failed') && payheroConfigured()) {
    const ph = await verifyPayHeroTransaction(reference).catch(() => null);
    if (ph && ph.success) {
      await applyPayHeroBookingResult(reference, {
        success: true,
        amount: ph.amount ?? booking.total,
        receipt: ph.receipt || reference,
      });
      booking = (await load(reference)) ?? booking;
    }
  }

  const b = booking;
  const view =
    b.status === 'paid'
      ? { script: 'Booking confirmed', text: 'Thank you! Your M-Pesa payment was received and your room is booked.' }
      : b.status === 'review'
        ? isNoRoom(b)
          ? { script: 'Payment received', text: 'Your payment reached us after the room hold had expired and that room is now taken. We will contact you shortly to find you another room or refund you in full.' }
          : { script: 'We’re checking your payment', text: 'We received your payment and the team is confirming your booking. You will hear from us shortly.' }
        : b.status === 'pending'
          ? { script: 'Confirming your payment', text: 'We have not received M-Pesa confirmation yet. If you completed the payment, please refresh this page in a minute. ' + CONFIRM_RULE }
          : { script: 'Booking not completed', text: 'This payment did not go through, so no room is booked yet. You can retry the payment below on this same booking.' };

  return (
    <>
      <PageHero eyebrow="Room booking" title={view.script} sub={view.text} image="/photos/villa/v-76.jpg" position="center" />
      <section className="reveal section">
        <div className="receipt">
          <p className="eyebrow">Reference</p>
          <p className="ref">{b.reference}</p>
          <dl>
            <div><dt>Hotel</dt><dd>{b.hotel_name}</dd></div>
            <div><dt>Room</dt><dd>{b.room_name} × {b.rooms}</dd></div>
            <div><dt>Check-in</dt><dd>{fmt(b.check_in)}</dd></div>
            <div><dt>Check-out</dt><dd>{fmt(b.check_out)}</dd></div>
            <div><dt>Guests</dt><dd>{b.guests}</dd></div>
            <div><dt>Total</dt><dd>{b.currency} {b.total.toLocaleString('en-KE')}</dd></div>
            <div><dt>Status</dt><dd><span className={`pill ${b.status === 'paid' ? 'accepted' : b.status === 'pending' || b.status === 'review' ? 'pending' : 'declined'}`}>{b.status === 'paid' ? 'Paid' : b.status === 'review' ? (isNoRoom(b) ? 'Paid: no room' : 'Being checked') : b.status === 'pending' ? 'Awaiting payment' : 'Not completed'}</span></dd></div>
          </dl>
          {(b.status === 'failed' || b.status === 'cancelled' || b.status === 'pending') && (
            <div style={{ marginTop: 18 }}>
              <PaymentPanel reference={b.reference} total={b.total} phone={b.phone} label={`${b.room_name} × ${b.rooms}`} start={b.status === 'pending' ? 'waiting' : 'failed'} note={b.payment_note ?? undefined} paymentReady={payheroConfigured()} />
            </div>
          )}
          <div className="btn-row">
            <Link className="btn" href="/home">Back to the wedding site</Link>
          </div>
        </div>
      </section>
    </>
  );
}
