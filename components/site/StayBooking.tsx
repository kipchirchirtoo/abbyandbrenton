'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';
import type { Hotel } from '@/lib/content';
import Lightbox from './Lightbox';

type Props = {
  hotels: Hotel[];
  paymentReady: boolean;
  preview: boolean;
  minDate: string;
  maxDate: string;
  defaultCheckIn: string;
  defaultCheckOut: string;
  defaultName?: string;
};

const kes = (n: number) => `KES ${n.toLocaleString('en-KE')}`;
const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
const dayNumber = (iso: string) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86_400_000);

export default function StayBooking(p: Props) {
  const flat = useMemo(() => p.hotels.flatMap((h) => h.rooms.map((r) => ({ hotel: h, room: r }))), [p.hotels]);
  const formRef = useRef<HTMLFormElement>(null);

  const [sel, setSel] = useState(flat[0] ? `${flat[0].hotel.id}|${flat[0].room.id}` : '');
  const [checkIn, setCheckIn] = useState(p.defaultCheckIn);
  const [checkOut, setCheckOut] = useState(p.defaultCheckOut);
  const [rooms, setRooms] = useState(1);
  const [guests, setGuests] = useState(2);
  const [fullName, setFullName] = useState(p.defaultName ?? '');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [notes, setNotes] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [viewer, setViewer] = useState<{ title: string; images: string[]; index: number } | null>(null);

  if (flat.length === 0) {
    return (
      <div className="thanks-box">
        <p className="script">Booking opens soon</p>
        <p className="lead">Our hotel and room details are being finalised. Please check back shortly.</p>
      </div>
    );
  }

  const [hotelId, roomId] = sel.split('|');
  const chosen = flat.find((x) => x.hotel.id === hotelId && x.room.id === roomId) ?? flat[0];
  const nights = Math.max(0, dayNumber(checkOut) - dayNumber(checkIn));
  const count = Math.min(rooms, Math.max(1, chosen.room.left ?? 20));
  const maxNights = Math.max(1, Math.min(14, dayNumber(p.maxDate) - dayNumber(checkIn)));
  const total = nights > 0 ? chosen.room.pricePerNight * count * nights : 0;

  function choose(hid: string, rid: string) {
    setSel(`${hid}|${rid}`);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hotelId: chosen.hotel.id, roomId: chosen.room.id, checkIn, checkOut, rooms: count, guests, fullName, email, phone, notes }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || (!data.url && !data.reference)) throw new Error(data.error || 'Something went wrong.');

      const fallbackKey = 'pk_live_70581b580ad88eb026790a99af594803716e93d3';
      const pubKey = process.env.NEXT_PUBLIC_PAYSTACK_PUBLIC_KEY || fallbackKey;

      const openInlineCheckout = () => {
        const paystack = (window as unknown as { PaystackPop?: { setup: (opts: Record<string, unknown>) => { openIframe: () => void } } }).PaystackPop;
        if (!paystack) {
          if (data.url) {
            window.location.href = data.url;
          } else {
            setError('Could not load payment interface. Please try again.');
            setBusy(false);
          }
          return;
        }

        const handler = paystack.setup({
          key: pubKey,
          email,
          amount: total * 100,
          currency: 'KES',
          ref: data.reference,
          metadata: {
            custom_fields: [
              { display_name: 'Hotel', variable_name: 'hotel', value: chosen.hotel.name },
              { display_name: 'Room', variable_name: 'room', value: chosen.room.name },
              { display_name: 'Guest Name', variable_name: 'guest_name', value: fullName },
              { display_name: 'Phone', variable_name: 'phone', value: phone },
            ],
          },
          onClose: () => {
            setBusy(false);
          },
          callback: () => {
            window.location.href = `/stay/booking/${data.reference}`;
          },
        });
        handler.openIframe();
      };

      if (!(window as unknown as { PaystackPop?: unknown }).PaystackPop) {
        const script = document.createElement('script');
        script.src = 'https://js.paystack.co/v1/inline.js';
        script.async = true;
        script.onload = () => openInlineCheckout();
        script.onerror = () => {
          if (data.url) window.location.href = data.url;
          else {
            setError('Could not load payment interface. Please try again.');
            setBusy(false);
          }
        };
        document.body.appendChild(script);
      } else {
        openInlineCheckout();
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong.');
      setBusy(false);
    }
  }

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

      <form className="rsvp booking-form" ref={formRef} onSubmit={submit} id="book">
        <p className="eyebrow">Your booking</p>
        <h3>{chosen.hotel.name} · {chosen.room.name}</h3>

        <div className="two">
          <div><label htmlFor="bin">Check-in</label><input id="bin" type="date" value={checkIn} min={p.minDate} max={p.maxDate} onChange={(e) => { const v = e.target.value; setCheckIn(v); if (v) setCheckOut(addDays(v, Math.max(1, nights))); }} required /></div>
          <div>
            <label htmlFor="bnights">Number of nights</label>
            <select id="bnights" value={Math.min(Math.max(nights, 1), maxNights)} onChange={(e) => setCheckOut(addDays(checkIn, Number(e.target.value)))}>
              {Array.from({ length: maxNights }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} night{n === 1 ? '' : 's'}</option>)}
            </select>
          </div>
        </div>
        <div className="two">
          <div><label htmlFor="bout">Check-out</label><input id="bout" type="date" value={checkOut} min={checkIn || p.minDate} max={p.maxDate} onChange={(e) => setCheckOut(e.target.value)} required /></div>
        </div>
        <div className="two">
          <div>
            <label htmlFor="brooms">How many {chosen.room.name.toLowerCase()}s?</label>
            <select id="brooms" value={Math.min(rooms, Math.max(1, chosen.room.left ?? 20))} onChange={(e) => setRooms(Number(e.target.value))}>{Array.from({ length: Math.min(20, Math.max(1, chosen.room.left ?? 20)) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} {chosen.room.name.toLowerCase()}{n === 1 ? '' : 's'}</option>)}</select>
            <small className="hint left">Each one is the whole {chosen.room.name.toLowerCase()}, not a single bedroom.</small>
          </div>
          <div>
            <label htmlFor="bguests">Guests</label>
            <input id="bguests" type="number" min={1} max={chosen.room.capacity ? count * chosen.room.capacity : undefined} value={guests} onChange={(e) => setGuests(Number(e.target.value))} required />
          </div>
        </div>

        <label htmlFor="bname">Full name</label>
        <input id="bname" value={fullName} maxLength={100} onChange={(e) => setFullName(e.target.value)} required autoComplete="name" />
        <div className="two">
          <div><label htmlFor="bemail">Email</label><input id="bemail" type="email" value={email} maxLength={254} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" /></div>
          <div><label htmlFor="bphone">Phone</label><input id="bphone" type="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} required autoComplete="tel" placeholder="0712 345 678" /></div>
        </div>
        <label htmlFor="bnotes">Notes (optional)</label>
        <textarea id="bnotes" rows={2} maxLength={300} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Ground floor, extra bed, arrival time…" />

        <div className="summary" aria-live="polite">
          {nights > 0 ? (
            <>
              <span>{kes(chosen.room.pricePerNight)} × {count} {chosen.room.name.toLowerCase()}{count === 1 ? '' : 's'} × {nights} night{nights === 1 ? '' : 's'}</span>
              <b>{kes(total)}</b>
            </>
          ) : (
            <span>Choose your dates to see the total.</span>
          )}
        </div>

        {!p.paymentReady && <p className="notice">Online payment is being set up, so booking is not open yet.</p>}
        {error && <p className="form-error" role="alert">{error}</p>}
        <button className="btn solid" type="submit" style={{ width: '100%' }} disabled={busy || !p.paymentReady || nights < 1 || chosen.room.left === 0}>
          {busy ? 'Taking you to secure payment…' : `Pay ${total ? kes(total) : ''} securely`}
        </button>
        <p className="hint">Payment is handled by Paystack (cards and M-Pesa). Your room is confirmed once the payment succeeds.</p>
      </form>
    </>
  );
}
