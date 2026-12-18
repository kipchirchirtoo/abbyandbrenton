import RsvpCountdown from '@/components/rsvp/RsvpCountdown';
import RsvpForm from '@/components/rsvp/RsvpForm';
import RsvpClosed from '@/components/rsvp/RsvpClosed';
import { getRsvpStatus } from '@/lib/rsvp/state';
import type { GuestInfo } from '@/lib/types';
import { bookableHotels, roomsLeft } from '@/lib/bookings';
import { payheroConfigured } from '@/lib/payhero';
import type { RoomOption } from '@/components/booking/BookingFields';

type Props = { guest?: GuestInfo | null };

/**
 * The RSVP area: countdown plus the form while RSVPs are open, or the closure screen once the deadline has
 * passed (or the couple have closed it). The server also refuses submissions after the deadline.
 */
export default async function RsvpSection({ guest }: Props) {
  const status = await getRsvpStatus();
  // Same rooms, prices and availability as /stay.
  const left = status.open ? await roomsLeft().catch(() => ({} as Record<string, number>)) : {};
  const stayRooms: RoomOption[] = bookableHotels().flatMap((h) =>
    h.rooms.map((r) => ({ hotelId: h.id, hotelName: h.name, roomId: r.id, name: r.name, pricePerNight: r.pricePerNight, left: left[r.id], capacity: r.capacity, summary: r.description })),
  );
  return (
    <section className="reveal section" id="rsvp">
      {status.open ? (
        <>
          <RsvpCountdown closesAt={status.closesAt} serverNow={status.serverNow} mode={status.mode} />
          <div className="divider" />
          <h2>RSVP</h2>
          <RsvpForm guest={guest ?? null} stayRooms={stayRooms} paymentReady={payheroConfigured()} />
        </>
      ) : (
        <RsvpClosed />
      )}
    </section>
  );
}
