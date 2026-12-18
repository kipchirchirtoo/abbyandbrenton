import { requireAdminPage } from '@/lib/admin-auth';
import { getAdminClient } from '@/lib/supabase/admin';
import Link from 'next/link';
import { isNoRoom, roomsLeft, type BookingRow } from '@/lib/bookings';
import { stay } from '@/lib/content';
import { getAllResponses } from '@/lib/rsvp/store';
import BookingsTable from './BookingsTable';

export const dynamic = 'force-dynamic';

export default async function BookingsPage() {
  await requireAdminPage();
  const { data, error } = await getAdminClient()
    .from('wedding_bookings')
    .select('*')
    .order('created_at', { ascending: false })
    .limit(1000);
  if (error) throw new Error('Could not load bookings.');
  const bookings = (data ?? []) as BookingRow[];

  // Rooms asked for through the RSVP form (they also hold units once confirmed).
  const requests = (await getAllResponses().catch(() => [])).filter((r) => r.stay).map((r) => ({ r, s: r.stay! }));
  const left = await roomsLeft(undefined, { fresh: true }).catch(() => ({} as Record<string, number>));
  const categories = stay.hotels.flatMap((h) => h.rooms);
  const fmt = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });

  const paid = bookings.filter((b) => b.status === 'paid');
  const revenue = paid.reduce((n, b) => n + b.total, 0);
  const roomNights = paid.reduce((n, b) => n + b.nights * b.rooms, 0);
  const review = bookings.filter((b) => b.status === 'review' && !isNoRoom(b)).length;
  const noRoom = bookings.filter(isNoRoom);
  const pending = bookings.filter((b) => b.status === 'pending').length;

  return (
    <>
      <h1>Room bookings</h1>
      <div className="stats">
        <div><b>KES {revenue.toLocaleString('en-KE')}</b><span>Paid via PayHero M-Pesa (Paybill 862862)</span></div>
        <div><b>{paid.length}</b><span>Paid bookings · {roomNights} room-nights</span></div>
        <div><b>{pending}</b><span>Awaiting payment</span></div>
        <div><b>{review}</b><span>Need review</span></div>
        <div><b>{noRoom.length}</b><span>Paid — no room (refund or reassign)</span></div>
      </div>

      <div className="admin-card table-wrap">
        <div className="table-head"><h2>Units available</h2></div>
        <table>
          <thead><tr><th>Category</th><th>Total</th><th>Reserved offline</th><th>Booked on the site / confirmed</th><th>Still available</th></tr></thead>
          <tbody>
            {categories.map((c) => {
              const total = c.units ?? 0;
              const off = c.reserved ?? 0;
              const free = left[c.id];
              return (
                <tr key={c.id}>
                  <td>{c.name}</td><td>{total}</td><td>{off}</td>
                  <td>{free === undefined ? '—' : Math.max(0, total - off - free)}</td>
                  <td><b>{free ?? '—'}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="admin-card table-wrap">
        <div className="table-head">
          <h2>Legacy requests from the old RSVP form ({requests.length})</h2>
          <Link className="btn" href="/admin/rsvp">Confirm or decline on the RSVP page</Link>
        </div>
        <table>
          <thead><tr><th>Reference</th><th>Guest</th><th>Contact</th><th>Category</th><th>Dates</th><th>Staying</th><th>Estimate</th><th>Status</th></tr></thead>
          <tbody>
            {requests.length === 0 && <tr><td colSpan={8} className="hint">No RSVP room requests yet.</td></tr>}
            {requests.map(({ r, s }) => (
              <tr key={r.id}>
                <td><b>{r.reference}</b></td>
                <td>{r.fullName}</td>
                <td><a href={`mailto:${r.email}`}>{r.email}</a><br /><small>{r.whatsapp}</small></td>
                <td>{s.roomName} × {s.units}</td>
                <td>{fmt(s.checkIn)} → {fmt(s.checkOut)}</td>
                <td>{s.occupantNames.join(', ')}</td>
                <td>KES {s.estimatedAmount.toLocaleString('en-KE')}</td>
                <td><span className={`pill ${s.status === 'confirmed' ? 'accepted' : s.status === 'pending' ? 'pending' : s.status === 'declined' ? 'declined' : 'revoked'}`}>{s.status}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <BookingsTable bookings={bookings} rsvps={Object.fromEntries((await getAllResponses().catch(() => [])).map((r) => [r.id, { reference: r.reference, name: r.fullName }]))} />
    </>
  );
}
