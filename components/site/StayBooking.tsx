'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';
import { type Hotel } from '@/lib/content';
import { CONFIRM_RULE, PARTY_RULE, kes } from '@/lib/booking-rules';
import Lightbox from './Lightbox';
import BookingFields, { useBookingForm, type RoomOption } from '@/components/booking/BookingFields';
import PaymentPanel from '@/components/booking/PaymentPanel';

type Props = {
  hotels: Hotel[];
  paymentReady: boolean;
  preview: boolean;
  defaultName?: string;
};

export default function StayBooking(p: Props) {
  const options = useMemo<RoomOption[]>(
    () => p.hotels.flatMap((h) => h.rooms.map((r) => ({ hotelId: h.id, hotelName: h.name, roomId: r.id, name: r.name, pricePerNight: r.pricePerNight, left: r.left, capacity: r.capacity }))),
    [p.hotels],
  );
  const formRef = useRef<HTMLDivElement>(null);
  const f = useBookingForm({ rooms: options, name: p.defaultName });

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [viewer, setViewer] = useState<{ title: string; images: string[]; index: number } | null>(null);
  const [paying, setPaying] = useState<{ reference: string; total: number; phone: string; start: 'waiting' | 'failed'; note?: string; ready?: boolean } | null>(null);

  if (options.length === 0) {
    return (
      <div className="thanks-box">
        <p className="script">Booking opens soon</p>
        <p className="lead">Our hotel and room details are being finalised. Please check back shortly.</p>
      </div>
    );
  }

  const chosen = f.chosen;
  function choose(hid: string, rid: string) {
    f.setSel(`${hid}|${rid}`);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    const bad = f.problem({ needIdentity: true });
    if (bad) {
      setError(bad);
      return;
    }
    setBusy(true);
    try {
      const res = await fetch('/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(f.payload()) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && data.reference) {
        setPaying({ reference: data.reference, total: Number(data.total || f.total), phone: f.mpesa, start: 'waiting' });
        formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (data.code === 'already_booked' && data.reference) {
        window.location.href = `/stay/booking/${data.reference}`;
        return;
      }
      if (data.retry && data.reference) {
        // The booking exists but the prompt could not be sent: offer a retry on the same booking.
        setPaying({ reference: data.reference, total: Number(data.total || f.total), phone: f.mpesa, start: 'failed', note: data.error, ready: data.code !== 'payments_unavailable' });
        return;
      }
      setError(data.error || 'Could not start the booking. Please try again.');
    } catch {
      setError('Connection problem. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  const sel = chosen ? `${chosen.hotelId}|${chosen.roomId}` : '';
  return (
    <>
      {p.preview && <p className="preview-banner">Preview mode: these are SAMPLE rooms and prices, hidden from guests until you publish real ones.</p>}

      {p.hotels.map((h) => (
        <div key={h.id} className="hotel">
          {!h.gallery?.length && (
          <div className="hotel-head">
            {h.image && /* eslint-disable-next-line @next/next/no-img-element */ <img src={h.image} alt={h.name} />}
            <div>
              <p className="eyebrow">{h.area}</p>
              <h3>{h.name}</h3>
              <p className="hint left">{h.description}</p>
            </div>
          </div>
          )}
          <div className="room-grid">
            {h.rooms.map((r) => (
              <article key={r.id} className={`room-card${sel === `${h.id}|${r.id}` ? ' picked' : ''}`}>
                <button
                  type="button"
                  className="room-img"
                  style={r.image ? { backgroundImage: `url('${r.image}')` } : undefined}
                  onClick={() => (r.images?.length || r.image) && setViewer({ title: r.name, images: r.images?.length ? r.images : [r.image!], index: 0 })}
                  aria-label={`View photos of ${r.name}`}
                  disabled={!r.image}
                >
                  {!r.image && <span>Photo coming soon</span>}
                  {r.sample && <em className="sample-tag">SAMPLE</em>}
                  {(r.images?.length ?? 0) > 1 && <em className="photo-count">▣ {r.images!.length} photos</em>}
                </button>
                <div className="room-body">
                  <h4>{r.name}</h4>
                  <p>{r.description}</p>
                  {r.amenities && r.amenities.length > 0 && (
                    <ul className="amenities">
                      {r.amenities.map((a) => <li key={a}>{a}</li>)}
                    </ul>
                  )}
                  <p className="room-meta">{[r.capacity ? `Sleeps up to ${r.capacity}` : '', r.left === undefined ? '' : r.left === 0 ? 'Sold out' : r.left <= 5 ? `Only ${r.left} left` : `${r.left} available`].filter(Boolean).join(' · ')}</p>
                  <p className="room-price"><b>{kes(r.pricePerNight)}</b> <small>per unit, per night</small></p>
                  <button type="button" className="btn solid" disabled={r.left === 0} onClick={() => choose(h.id, r.id)}>
                    {r.left === 0 ? 'Sold out' : sel === `${h.id}|${r.id}` ? 'Selected ✓' : 'Select this room'}
                  </button>
                </div>
              </article>
            ))}
          </div>
        </div>
      ))}

      {viewer && <Lightbox images={viewer.images} index={viewer.index} title={viewer.title} onIndex={(i) => setViewer({ ...viewer, index: i })} onClose={() => setViewer(null)} />}

      <div ref={formRef} id="book">
        {paying ? (
          <div className="rsvp booking-form">
            <PaymentPanel
              reference={paying.reference}
              total={paying.total}
              phone={paying.phone}
              label={chosen ? `${chosen.hotelName} · ${chosen.name} × ${f.units}` : 'Room booking'}
              start={paying.start}
              note={paying.note}
              paymentReady={paying.ready !== false && p.paymentReady}
              onBack={() => setPaying(null)}
            />
          </div>
        ) : (
          <form className="rsvp booking-form" onSubmit={submit}>
            <p className="eyebrow">Your booking · Pay with M-Pesa</p>
            <h3>{chosen ? `${chosen.hotelName} · ${chosen.name}` : 'Choose a room above to begin'}</h3>
            <p className="hint left">{PARTY_RULE}</p>

            <BookingFields f={f} rooms={options} picker={false} identity idPrefix="stay" />

            {!p.paymentReady && <p className="notice" role="alert">Payments unavailable: online booking is not open right now.</p>}
            {error && <p className="form-error" role="alert">{error}</p>}
            <button className="btn solid" type="submit" style={{ width: '100%' }} disabled={busy || !p.paymentReady || !chosen || f.nights < 1}>
              {!p.paymentReady ? 'Payments unavailable' : busy ? 'Sending M-Pesa prompt…' : !chosen ? 'Choose a room first' : `Pay ${f.total ? kes(f.total) : ''} via M-Pesa`}
            </button>
            <p className="hint">{CONFIRM_RULE}</p>
          </form>
        )}
      </div>
    </>
  );
}
