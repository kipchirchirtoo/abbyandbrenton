'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { stay } from '@/lib/content';
import { COUNTRY_CODES, MAX_PARTY, RSVP_DEADLINE_LABEL } from '@/lib/rsvp/config';
import { normalizePhone, parseSubmission } from '@/lib/rsvp/validation';
import { PARTY_RULE } from '@/lib/booking-rules';
import BookingFields, { useBookingForm, type RoomOption } from '@/components/booking/BookingFields';
import PaymentPanel from '@/components/booking/PaymentPanel';
import type { SubmitResult } from '@/lib/rsvp/types';
import type { GuestInfo } from '@/lib/types';
import InvitationCard from './InvitationCard';

type PartyGuest = { key: string; fullName: string; category: 'adult' | 'child'; dietary: string; email: string; code: string; phone: string };
const joinPhone = (code: string, phone: string) => {
  const digits = phone.replace(/[^\d+]/g, '');
  return code ? code + digits.replace(/^\+/, '').replace(/^0+/, '') : digits;
};
type Props = { guest: GuestInfo | null; stayRooms: RoomOption[]; paymentReady: boolean };
type BookingState =
  | { kind: 'paying'; reference: string; total: number; phone: string; start: 'waiting' | 'failed'; note?: string; ready: boolean }
  | { kind: 'failed'; error: string }
  | { kind: 'none' };
let counter = 0;
const nextKey = () => `g${++counter}`;

export default function RsvpForm({ guest, stayRooms, paymentReady }: Props) {
  const maxParty = Math.min(MAX_PARTY, guest?.guestLimit ?? MAX_PARTY);

  // Idempotency key: a double click or a retry can never create two RSVPs.
  const idem = useRef('');
  useEffect(() => {
    idem.current = typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()) + Math.random();
  }, []);

  const [fullName, setFullName] = useState(guest?.name ?? '');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('+254');
  const [phone, setPhone] = useState('');
  const [attending, setAttending] = useState<'yes' | 'no' | ''>('');
  const [party, setParty] = useState<PartyGuest[]>([]);
  const [dietary, setDietary] = useState('');
  const [accessibility, setAccessibility] = useState('');
  const [specialRequests, setSpecialRequests] = useState('');
  const [message, setMessage] = useState('');

  const [needStay, setNeedStay] = useState<'yes' | 'no' | ''>('');
  const bf = useBookingForm({ rooms: stayRooms });
  const [party_, setPartyBooked] = useState<{ bookerFirstName: string; roomName: string } | null>(null);
  const [separate, setSeparate] = useState(false);
  const [booking, setBooking] = useState<BookingState>({ kind: 'none' });

  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [errorField, setErrorField] = useState('');
  const [closed, setClosed] = useState(false);
  const [duplicate, setDuplicate] = useState(false);
  const [result, setResult] = useState<(SubmitResult & { email: string }) | null>(null);

  const total = 1 + party.length;
  const adults = 1 + party.filter((g) => g.category === 'adult').length;
  const children = party.filter((g) => g.category === 'child').length;

  const whatsapp = useMemo(() => {
    const digits = phone.replace(/[^\d+]/g, '');
    if (!code) return digits;
    return code + digits.replace(/^\+/, '').replace(/^0+/, '');
  }, [code, phone]);

  function addGuest() {
    if (total >= maxParty) return;
    setParty((p) => [...p, { key: nextKey(), fullName: '', category: 'adult', dietary: '', email: '', code: '+254', phone: '' }]);
  }
  const removeGuest = (key: string) => setParty((p) => p.filter((g) => g.key !== key));
  const updateGuest = (key: string, patch: Partial<PartyGuest>) => setParty((p) => p.map((g) => (g.key === key ? { ...g, ...patch } : g)));

  function chooseStay(v: 'yes' | 'no') {
    setNeedStay(v);
    if (v === 'yes') {
      // Start from what is already typed: fewer things to type. The main guest books for the whole party.
      const names = [fullName, ...party.map((g) => g.fullName)].map((n) => n.trim()).filter(Boolean);
      bf.setOccupants(names.join(', '));
      bf.setGuests(Math.max(1, names.length || total));
      if (!bf.mpesa && whatsapp.startsWith('+254')) bf.setMpesa('0' + whatsapp.slice(4));
    }
  }

  // Party rule: if this email was listed as a companion and the main guest already booked, say so instead of double booking.
  useEffect(() => {
    setPartyBooked(null);
    setSeparate(false);
    if (needStay !== 'yes' || !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) return;
    const t = setTimeout(() => {
      fetch(`/api/bookings/party-check?email=${encodeURIComponent(email.trim().toLowerCase())}`, { cache: 'no-store' })
        .then((r) => r.json())
        .then((d) => setPartyBooked(d?.party ?? null))
        .catch(() => {});
    }, 500);
    return () => clearTimeout(t);
  }, [needStay, email]);
  const partyHold = needStay === 'yes' && !!party_ && !separate;
  const bookRoom = attending === 'yes' && needStay === 'yes' && !partyHold;

  function buildPayload() {
    return {
      idempotencyKey: idem.current,
      fullName,
      email,
      whatsapp,
      attending: attending === 'yes' ? true : attending === 'no' ? false : undefined,
      guests: party.map((g) => ({ fullName: g.fullName, category: g.category, dietary: g.dietary, email: g.category === 'adult' ? g.email : '', whatsapp: g.category === 'adult' ? joinPhone(g.code, g.phone) : '' })),
      dietary,
      accessibility,
      specialRequests,
      message,
      website: '',
    };
  }

  function focusField(field?: string) {
    if (!field) return;
    setErrorField(field);
    requestAnimationFrame(() => {
      const el = document.getElementById(`f-${field}`);
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      (el as HTMLElement | null)?.focus?.({ preventScroll: true });
    });
  }

  async function bookRoomFor(viewToken: string, mail: string) {
    try {
      const res = await fetch('/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...bf.payload(), fullName, email: mail, phone: bf.mpesa, viewToken, separate }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok && data.reference) {
        setBooking({ kind: 'paying', reference: data.reference, total: Number(data.total || bf.total), phone: bf.mpesa, start: 'waiting', ready: true });
      } else if (data.retry && data.reference) {
        setBooking({ kind: 'paying', reference: data.reference, total: Number(data.total || bf.total), phone: bf.mpesa, start: 'failed', note: data.error, ready: data.code !== 'payments_unavailable' });
      } else if (data.code === 'already_booked') {
        setBooking({ kind: 'none' });
      } else {
        setBooking({ kind: 'failed', error: data.error || 'We could not start the room booking.' });
      }
    } catch {
      setBooking({ kind: 'failed', error: 'Connection problem while starting the room booking.' });
    }
  }
  const retryBooking = () => {
    const viewToken = result?.viewUrl?.split('/invitation/')[1];
    if (viewToken && result) {
      setBooking({ kind: 'none' });
      void bookRoomFor(viewToken, result.email);
    }
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (sending) return;
    setError('');
    setErrorField('');
    setDuplicate(false);

    if (attending === '') {
      setError('Please tell us whether you will attend.');
      focusField('attending');
      return;
    }
    if (attending === 'yes' && needStay === '') {
      setError('Please tell us whether you need accommodation.');
      focusField('needStay');
      return;
    }
    if (bookRoom) {
      const bad = bf.problem({ needIdentity: false });
      if (bad) {
        setError(bad);
        document.getElementById('f-needStay')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    }
    const payload = buildPayload();
    const checked = parseSubmission(payload, maxParty);
    if (!checked.ok) {
      setError(checked.error);
      focusField(checked.field);
      return;
    }

    setSending(true);
    try {
      const res = await fetch('/api/rsvp/submit', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload), signal: AbortSignal.timeout(25000) });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.ok) {
        setResult({ ...(data as SubmitResult), email: checked.value.email });
        window.scrollTo({ top: 0, behavior: 'smooth' });
        // The RSVP is saved. Now book the room (if wanted). A booking problem never undoes the RSVP.
        const viewToken = (data as SubmitResult).viewUrl?.split('/invitation/')[1];
        if (bookRoom && viewToken) void bookRoomFor(viewToken, checked.value.email);
        return;
      }
      if (data.closed) {
        setClosed(true);
        return;
      }
      if (data.code === 'duplicate_email') setDuplicate(true);
      setError(data.error || 'Something went wrong. Please try again.');
      focusField(data.field);
    } catch {
      setError('This is taking too long or the connection dropped. Please check your connection and try again.');
    } finally {
      setSending(false);
    }
  }

  if (closed) {
    return (
      <div className="rsvp-closed" role="status">
        <h2>RSVPs are now closed.</h2>
        <p className="lead">The RSVP deadline has passed. We look forward to celebrating with our confirmed guests!</p>
      </div>
    );
  }

  if (result) {
    return (
      <>
        <Success result={result} />
        {booking.kind !== 'none' && (
          <div className="rsvp booking-form" style={{ marginTop: 24 }}>
            <p className="notice ok"><b>RSVP confirmed.</b> Your room is not booked until the M-Pesa payment completes.</p>
            {booking.kind === 'paying' ? (
              <PaymentPanel reference={booking.reference} total={booking.total} phone={booking.phone} label={`${bf.chosen?.name ?? 'Room'} × ${bf.units}`} start={booking.start} note={booking.note} paymentReady={booking.ready && paymentReady} />
            ) : (
              <>
                <p className="form-error" role="alert">{booking.error}</p>
                <div className="btn-row">
                  <button type="button" className="btn solid" onClick={retryBooking}>Try the room booking again</button>
                  <a className="btn" href="/stay">Book on the Stay page</a>
                </div>
              </>
            )}
          </div>
        )}
      </>
    );
  }

  const invalid = (f: string) => (errorField === f ? ' invalid' : '');

  return (
    <form className="rsvp rsvp-form" onSubmit={submit} noValidate>
      {guest && (
        <p className="rsvp-note">
          Replying with your personal invitation · up to {guest.guestLimit} guest{guest.guestLimit === 1 ? '' : 's'}
        </p>
      )}

      {/* ---------- 1. who you are ---------- */}
      <fieldset className="rf-section">
        <legend>Your details</legend>
        <label htmlFor="f-fullName">Full legal name</label>
        <input id="f-fullName" className={invalid('fullName')} value={fullName} maxLength={100} autoComplete="name" onChange={(e) => setFullName(e.target.value)} />

        <div className="rf-two">
          <div>
            <label htmlFor="f-email">Email address</label>
            <input id="f-email" className={invalid('email')} type="email" inputMode="email" value={email} maxLength={254} autoComplete="email" onChange={(e) => setEmail(e.target.value)} />
          </div>
          <div>
            <label htmlFor="f-whatsapp">WhatsApp number</label>
            <div className="rf-phone">
              <select aria-label="Country code" value={code} onChange={(e) => setCode(e.target.value)}>
                {COUNTRY_CODES.map((c) => <option key={c.label} value={c.code}>{c.label}</option>)}
              </select>
              <input id="f-whatsapp" className={invalid('whatsapp')} type="tel" inputMode="tel" value={phone} maxLength={20} autoComplete="tel-national" placeholder={code ? '712 345 678' : '+44 7700 900123'} onChange={(e) => setPhone(e.target.value)} />
            </div>
            {phone && !normalizePhone(whatsapp, '') && <p className="rf-hint warn">Check the number and country code.</p>}
          </div>
        </div>
      </fieldset>

      {/* ---------- 2. attendance ---------- */}
      <fieldset className="rf-section">
        <legend>Will you attend?</legend>
        <div className={`pill-choice${invalid('attending')}`} id="f-attending" tabIndex={-1}>
          <label className={attending === 'yes' ? 'on' : ''}>
            <input type="radio" name="attending" checked={attending === 'yes'} onChange={() => setAttending('yes')} />
            <span>Yes, I’ll be there</span>
          </label>
          <label className={attending === 'no' ? 'on' : ''}>
            <input type="radio" name="attending" checked={attending === 'no'} onChange={() => setAttending('no')} />
            <span>Sorry, can’t attend</span>
          </label>
        </div>
      </fieldset>

      {attending === 'yes' && (
        <>
          {/* ---------- 3. the party ---------- */}
          <fieldset className="rf-section">
            <legend>Your party</legend>
            <p className="rf-hint">You count as the first guest. Add everyone coming with you. Adults reply for themselves, so please give each adult’s own email and WhatsApp number: we will send them their own invitation (with their own QR code). {PARTY_RULE} Children only need a name.</p>
            <ul className="party">
              <li className="party-row primary">
                <span className="party-num">1</span>
                <div className="party-fields">
                  <b>{fullName.trim() || 'You'}</b>
                  <small>Adult · primary guest</small>
                </div>
              </li>
              {party.map((g, i) => (
                <li className="party-row" key={g.key}>
                  <span className="party-num">{i + 2}</span>
                  <div className="party-fields">
                    <input id={`f-guest-${i}`} className={invalid(`guest-${i}`)} placeholder="Full name" aria-label={`Guest ${i + 2} full name`} value={g.fullName} maxLength={100} onChange={(e) => updateGuest(g.key, { fullName: e.target.value })} />
                    <div className="rf-two tight">
                      <select aria-label="Adult or child" value={g.category} onChange={(e) => updateGuest(g.key, { category: e.target.value as 'adult' | 'child' })}>
                        <option value="adult">Adult</option>
                        <option value="child">Child</option>
                      </select>
                      <input placeholder="Dietary needs (optional)" aria-label="Dietary requirements" value={g.dietary} maxLength={300} onChange={(e) => updateGuest(g.key, { dietary: e.target.value })} />
                    </div>
                    {g.category === 'adult' && (
                      <div className="rf-two tight party-contact">
                        <input id={`f-guest-email-${i}`} className={invalid(`guest-email-${i}`)} type="email" inputMode="email" placeholder="Their email address" aria-label={`Guest ${i + 2} email`} value={g.email} maxLength={254} onChange={(e) => updateGuest(g.key, { email: e.target.value })} />
                        <div className="rf-phone">
                          <select aria-label="Country code" value={g.code} onChange={(e) => updateGuest(g.key, { code: e.target.value })}>
                            {COUNTRY_CODES.map((c) => <option key={c.label} value={c.code}>{c.label}</option>)}
                          </select>
                          <input id={`f-guest-whatsapp-${i}`} className={invalid(`guest-whatsapp-${i}`)} type="tel" inputMode="tel" placeholder="Their WhatsApp" aria-label={`Guest ${i + 2} WhatsApp number`} value={g.phone} maxLength={20} onChange={(e) => updateGuest(g.key, { phone: e.target.value })} />
                        </div>
                      </div>
                    )}
                  </div>
                  <button type="button" className="party-remove" onClick={() => removeGuest(g.key)} aria-label={`Remove guest ${i + 2}`}>×</button>
                </li>
              ))}
            </ul>
            <button type="button" className="btn add-guest" onClick={addGuest} disabled={total >= maxParty}>+ Add another guest</button>
            {total >= maxParty && <p className="rf-hint">That is the most people this RSVP can cover ({maxParty}).</p>}
            <div className="party-total" aria-live="polite">
              <b>{total}</b> attending <small>· {adults} adult{adults === 1 ? '' : 's'}{children ? ` · ${children} child${children === 1 ? '' : 'ren'}` : ''}</small>
            </div>
          </fieldset>

          {/* ---------- 4. accommodation ---------- */}
          <fieldset className="rf-section">
            <legend>Accommodation at Sultan Palace</legend>
            <label>Will you need accommodation?</label>
            <div className={`pill-choice${invalid('needStay')}`} id="f-needStay" tabIndex={-1}>
              <label className={needStay === 'yes' ? 'on' : ''}>
                <input type="radio" name="needStay" checked={needStay === 'yes'} onChange={() => chooseStay('yes')} />
                <span>Yes, please</span>
              </label>
              <label className={needStay === 'no' ? 'on' : ''}>
                <input type="radio" name="needStay" checked={needStay === 'no'} onChange={() => chooseStay('no')} />
                <span>No, thank you</span>
              </label>
            </div>

            {needStay === 'yes' && (
              <div className="stay-box">
                {partyHold ? (
                  <div className="notice" role="status">
                    <p><b>Already booked for your party by {party_!.bookerFirstName}</b> ({party_!.roomName}). You don’t need to book again.</p>
                    <button type="button" className="linklike" onClick={() => setSeparate(true)}>Book a separate room instead</button>
                  </div>
                ) : (
                  <>
                    <p className="rf-hint">{PARTY_RULE}</p>
                    {!paymentReady && <p className="notice" role="alert">Payments unavailable right now: you can still send your RSVP, but a room cannot be booked online until payments are back.</p>}
                    <BookingFields f={bf} rooms={stayRooms} picker identity={false} idPrefix="rsvp-stay" />
                    <p className="rf-hint">Your room is held while you pay and confirmed once the M-Pesa payment completes. You pay right after sending your RSVP.</p>
                  </>
                )}
              </div>
            )}
          </fieldset>

          {/* ---------- 5. optional extras ---------- */}
          <fieldset className="rf-section">
            <legend>Anything else we should know?</legend>
            <label htmlFor="f-dietary">Your dietary restrictions <span className="opt">optional</span></label>
            <input id="f-dietary" value={dietary} maxLength={300} onChange={(e) => setDietary(e.target.value)} />
            <label htmlFor="f-accessibility">Accessibility requirements <span className="opt">optional</span></label>
            <input id="f-accessibility" value={accessibility} maxLength={300} onChange={(e) => setAccessibility(e.target.value)} />
            <label htmlFor="f-specialRequests">Special requests <span className="opt">optional</span></label>
            <textarea id="f-specialRequests" rows={2} maxLength={500} value={specialRequests} onChange={(e) => setSpecialRequests(e.target.value)} />
          </fieldset>
        </>
      )}

      {attending !== '' && (
        <fieldset className="rf-section">
          <legend>A message for the couple</legend>
          <textarea id="f-message" rows={3} maxLength={1000} value={message} onChange={(e) => setMessage(e.target.value)} aria-label="Message to the couple" placeholder="Optional" />
        </fieldset>
      )}

      {/* hidden bot trap: people never see or fill this */}
      <input type="text" name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hp-field" />

      {error && (
        <div className="form-error" role="alert">
          {error}
          {duplicate && <ResendLink email={email} />}
        </div>
      )}

      <button className="btn solid rf-submit" type="submit" disabled={sending || attending === ''}>
        {sending ? 'Sending…' : attending === 'no' ? 'Send my reply' : bookRoom ? 'Confirm RSVP & pay for my room' : 'Confirm my RSVP'}
      </button>
      <p className="rf-hint center">Please reply by {RSVP_DEADLINE_LABEL}. Your details are used only to organise the wedding.</p>
    </form>
  );
}

/** "Email me my invitation": used when an RSVP already exists for the email address. */
function ResendLink({ email }: { email: string }) {
  const [state, setState] = useState<'idle' | 'sending' | 'done' | 'error'>('idle');
  const [msg, setMsg] = useState('');
  async function go() {
    setState('sending');
    try {
      const res = await fetch('/api/rsvp/resend', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email }) });
      const data = await res.json().catch(() => ({}));
      setMsg(data.message || data.error || '');
      setState(res.ok ? 'done' : 'error');
    } catch {
      setMsg('Could not reach the server.');
      setState('error');
    }
  }
  return (
    <div className="resend">
      <button type="button" className="linklike" onClick={go} disabled={state === 'sending' || state === 'done'}>
        {state === 'sending' ? 'Sending…' : 'Email me my invitation'}
      </button>
      {msg && <p className={state === 'error' ? 'form-error-inline' : 'notice'}>{msg}</p>}
    </div>
  );
}

function Success({ result }: { result: SubmitResult & { email: string } }) {
  const { card, viewUrl, emailStatus, email } = result;
  if (!card.attending) {
    return (
      <div className="thanks-box">
        <p className="script">Thank you</p>
        <p className="lead">Your reply has been received. We’ll miss you, and we’re grateful you let us know.</p>
        {emailStatus === 'sent' && <p className="notice">A confirmation has been emailed to {email}.</p>}
      </div>
    );
  }
  return (
    <div className="rsvp-success">
      <p className="script">See you there!</p>
      <p className="lead">Your RSVP is confirmed. Here is your personal invitation.</p>
      {emailStatus === 'sent' && <p className="notice ok">We’ve also emailed your invitation and secure link to {email}.</p>}
      {emailStatus === 'failed' && <p className="notice warn">We couldn’t email your invitation just now. Please download it below, or copy your private link, and keep it safe.</p>}
      {emailStatus === 'not_configured' && <p className="notice">Please download your invitation below or copy your private link, and keep it on your phone for the wedding day.</p>}
      <InvitationCard card={card} viewUrl={viewUrl} emailPdfToken={viewUrl?.split('/invitation/')[1]} />
    </div>
  );
}
