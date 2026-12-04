'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { gift, type Hotel } from '@/lib/content';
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
  const formRef = useRef<HTMLDivElement>(null);
  const pollInterval = useRef<ReturnType<typeof setInterval> | null>(null);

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

  // In-site PayHero M-Pesa STK prompt state
  const [waitingRef, setWaitingRef] = useState<string | null>(null);
  const [waitingTotal, setWaitingTotal] = useState<number>(0);

  useEffect(() => {
    return () => {
      if (pollInterval.current) clearInterval(pollInterval.current);
    };
  }, []);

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
  const maxNights = 7;
  const total = nights > 0 ? chosen.room.pricePerNight * count * nights : 0;

  function choose(hid: string, rid: string) {
    setSel(`${hid}|${rid}`);
    formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  async function checkBookingStatus(ref: string): Promise<boolean> {
    try {
      const res = await fetch(`/api/bookings/status?reference=${encodeURIComponent(ref)}`);
      const data = await res.json().catch(() => null);

      if (data && (data.status === 'paid' || data.status === 'review')) {
        if (pollInterval.current) clearInterval(pollInterval.current);
        window.location.href = `/stay/booking/${ref}`;
        return true;
      }

      if (data && (data.status === 'failed' || data.status === 'cancelled')) {
        if (pollInterval.current) clearInterval(pollInterval.current);
        setWaitingRef(null);
        setBusy(false);
        setError(data.paymentNote || 'M-Pesa payment was cancelled or not completed. Please try again.');
        return true;
      }
    } catch {}
    return false;
  }

  function startPolling(ref: string) {
    if (pollInterval.current) clearInterval(pollInterval.current);
    let attempts = 0;
    pollInterval.current = setInterval(async () => {
      attempts++;
      const done = await checkBookingStatus(ref);
      if (done || attempts >= 35) {
        if (pollInterval.current) clearInterval(pollInterval.current);
        if (!done && attempts >= 35) {
          setBusy(false);
          setError('We have not received M-Pesa PIN confirmation yet. Click "I\'ve Entered My PIN / Refresh Status" if you already paid.');
        }
      }
    }, 3000);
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
      if (!res.ok || !data.ok || !data.reference) {
        throw new Error(data.error || 'Could not send M-Pesa prompt. Please try again.');
      }

      setWaitingRef(data.reference);
      setWaitingTotal(Number(data.total || total));
      startPolling(data.reference);
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

      <div ref={formRef} id="book">
        {waitingRef ? (
          <div className="rsvp booking-form">
            <div className="internal-stk-waiting">
              <div className="pulse-phone-wrap">
                <span className="pulse-phone-icon">📱</span>
              </div>

              <p className="eyebrow" style={{ color: 'var(--sage-d)', marginBottom: '4px' }}>M-Pesa STK Prompt Sent</p>
              <h3 style={{ fontFamily: "'Cormorant Garamond', serif", fontSize: '2.1rem', margin: '4px 0 6px' }}>
                Check Your Phone Screen
              </h3>
              <p className="hint" style={{ margin: '0 0 14px' }}>
                {chosen.hotel.name} · {chosen.room.name} × {count} · Ref <code>{waitingRef}</code>
              </p>

              <div style={{ background: '#fff', border: '1px solid #eadfc9', borderRadius: '4px', padding: '12px 16px', margin: '14px 0', display: 'flex', justifyContent: 'space-around', alignItems: 'center' }}>
                <div>
                  <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--muted)', display: 'block' }}>Amount</span>
                  <strong style={{ fontSize: '1.25rem', color: 'var(--sage-d)' }}>{kes(waitingTotal)}</strong>
                </div>
                <div style={{ width: '1px', height: '30px', background: '#eadfc9' }} />
                <div>
                  <span style={{ fontSize: '0.72rem', textTransform: 'uppercase', color: 'var(--muted)', display: 'block' }}>Target Phone</span>
                  <strong style={{ fontSize: '1.05rem', color: 'var(--ink)' }}>{phone}</strong>
                </div>
              </div>

              <div className="stk-steps-box">
                <ol>
                  <li>Check your phone right now (an M-Pesa prompt will pop up on your screen).</li>
                  <li>
                    Verify recipient: <strong>{gift.businessName}</strong> for account <strong>{gift.accountName}</strong> (Paybill <strong>{gift.paybill}</strong>, Acc <strong>{gift.accountNumber}</strong>).
                  </li>
                  <li>Enter your <strong>M-Pesa PIN</strong> and press <strong>OK</strong>.</li>
                </ol>
              </div>

              {error && <p className="form-error" role="alert" style={{ margin: '12px 0' }}>{error}</p>}

              <div className="stk-live-pulse">
                <span className="live-dot" />
                <span>Awaiting PIN confirmation from Safaricom…</span>
              </div>

              <div style={{ marginTop: '18px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
                <button
                  type="button"
                  className="btn solid"
                  style={{ width: '100%', padding: '12px' }}
                  onClick={() => checkBookingStatus(waitingRef)}
                >
                  I&apos;ve Entered My PIN / Refresh Status
                </button>
                <button
                  type="button"
                  className="btn"
                  style={{ width: '100%', border: 'none', background: 'transparent', color: 'var(--muted)', fontSize: '0.85rem' }}
                  onClick={() => {
                    if (pollInterval.current) clearInterval(pollInterval.current);
                    setWaitingRef(null);
                    setBusy(false);
                    setError('');
                  }}
                >
                  Cancel / Change Phone Number
                </button>
              </div>
            </div>
          </div>
        ) : (
          <form className="rsvp booking-form" onSubmit={submit}>
            <p className="eyebrow">Your booking · Pay with M-Pesa</p>
            <h3>{chosen.hotel.name} · {chosen.room.name}</h3>

            <div className="two">
              <div><label htmlFor="bin">Check-in</label><input id="bin" type="date" value={checkIn} min={p.minDate} max={addDays(p.maxDate, -7)} onChange={(e) => { const v = e.target.value; setCheckIn(v); if (v) setCheckOut(addDays(v, Math.max(1, nights))); }} required /></div>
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
              <div>
                <label htmlFor="bphone">M-Pesa Safaricom number</label>
                <input id="bphone" type="tel" value={phone} maxLength={20} onChange={(e) => setPhone(e.target.value)} required autoComplete="tel" placeholder="0712 345 678" />
              </div>
            </div>
            <small className="hint left" style={{ display: 'block', marginTop: '4px' }}>
              An instant M-Pesa STK prompt will pop up on this phone from <strong>{gift.businessName}</strong> (Account: <strong>{gift.accountName}</strong>, Paybill <strong>{gift.paybill}</strong>).
            </small>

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
              {busy ? 'Sending M-Pesa STK Prompt…' : `Pay ${total ? kes(total) : ''} via M-Pesa STK`}
            </button>
            <p className="hint">Payment is processed securely via PayHero M-Pesa (Paybill {gift.paybill} · {gift.businessName}). Your room is confirmed immediately once you enter your PIN.</p>
          </form>
        )}
      </div>
    </>
  );
}
