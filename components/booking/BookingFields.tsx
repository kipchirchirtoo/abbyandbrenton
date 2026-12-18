'use client';

import { useRef, useState } from 'react';
import { gift } from '@/lib/content';
import { DATES, MAX_NIGHTS, addDays, dateError, guestsError, kes, maxUnits, mpesaNumber, nightsBetween } from '@/lib/booking-rules';

export type RoomOption = { hotelId: string; hotelName: string; roomId: string; name: string; pricePerNight: number; left?: number; capacity?: number; summary?: string };

type Init = { rooms: RoomOption[]; name?: string; email?: string; phone?: string; notes?: string; guests?: number };

/** Booking form state shared by /stay and the RSVP form. Starts with NO room selected. */
export function useBookingForm({ rooms, name = '', email = '', phone = '', notes = '', guests: g0 = 2 }: Init) {
  const [sel, setSel] = useState(''); // "hotelId|roomId", empty until the guest chooses
  const [checkIn, setCheckIn] = useState(DATES.defaultCheckIn);
  const [checkOut, setCheckOut] = useState(DATES.defaultCheckOut);
  const [units, setUnits] = useState(1);
  const [guests, setGuests] = useState(g0);
  const [fullName, setFullName] = useState(name);
  const [mail, setMail] = useState(email);
  const [mpesa, setMpesaRaw] = useState(phone);
  const touched = useRef(false);
  /** Typing in the field marks it as the guest's own; the automatic prefill then stops overwriting it. */
  const setMpesa = (v: string) => {
    touched.current = true;
    setMpesaRaw(v);
  };
  const prefillMpesa = (v: string) => {
    if (!touched.current) setMpesaRaw(v);
  };
  const [occupants, setOccupants] = useState(notes);

  const chosen = rooms.find((r) => `${r.hotelId}|${r.roomId}` === sel) ?? null;
  const nights = nightsBetween(checkIn, checkOut);
  const cap = maxUnits(chosen?.left);
  const count = Math.max(1, Math.min(units, cap || 1));
  const total = chosen && nights > 0 ? chosen.pricePerNight * count * nights : 0;

  /** Returns the first thing wrong, or '' when the form can be sent. */
  function problem(opts: { needIdentity: boolean }): string {
    if (!chosen) return 'Please choose a room.';
    if (chosen.left === 0) return `${chosen.name} is sold out.`;
    const de = dateError(checkIn, checkOut);
    if (de) return de;
    const ge = guestsError(guests, count, chosen.capacity);
    if (ge) return ge;
    if (opts.needIdentity && !fullName.trim()) return 'Please enter your full name.';
    if (opts.needIdentity && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(mail.trim())) return 'Please enter a valid email address.';
    if (!mpesaNumber(mpesa)) return 'Please enter a valid Kenyan M-Pesa number (07… or 01…).';
    if (guests > 1 && !occupants.trim()) return 'Please name everyone who will be staying.';
    return '';
  }
  function pickCheckIn(v: string) {
    setCheckIn(v);
    if (v) setCheckOut(addDays(v, Math.max(1, nights)));
  }
  const payload = () => ({
    hotelId: chosen?.hotelId,
    roomId: chosen?.roomId,
    checkIn,
    checkOut,
    rooms: count,
    guests,
    fullName,
    email: mail,
    phone: mpesa,
    notes: occupants,
  });
  return { sel, setSel, checkIn, checkOut, setCheckOut, pickCheckIn, units: count, setUnits, cap, guests, setGuests, fullName, setFullName, mail, setMail, mpesa, setMpesa, prefillMpesa, occupants, setOccupants, chosen, nights, total, problem, payload };
}
export type BookingForm = ReturnType<typeof useBookingForm>;

/** The booking fields. `picker` shows the compact room list (RSVP); /stay picks rooms from its photo cards instead. */
export default function BookingFields({ f, rooms, picker, identity, idPrefix = 'b' }: { f: BookingForm; rooms: RoomOption[]; picker: boolean; identity: boolean; idPrefix?: string }) {
  const id = (s: string) => `${idPrefix}-${s}`;
  const unitName = (f.chosen?.name ?? 'room').toLowerCase();
  return (
    <div className="booking-fields">
      {picker && (
        <fieldset className="room-pick">
          <legend>Choose a room</legend>
          {rooms.map((r) => {
            const value = `${r.hotelId}|${r.roomId}`;
            const out = r.left === 0;
            return (
              <label key={value} className={`room-opt${f.sel === value ? ' on' : ''}${out ? ' out' : ''}`}>
                <input type="radio" name={id('room')} value={value} checked={f.sel === value} disabled={out} onChange={() => f.setSel(value)} />
                <span className="room-opt-main"><b>{r.name}</b>{r.summary && <small>{r.summary}</small>}</span>
                <span className="room-opt-side"><b>{kes(r.pricePerNight)}</b><small>{out ? 'Sold out' : r.left !== undefined && r.left <= 5 ? `Only ${r.left} left` : 'per night'}</small></span>
              </label>
            );
          })}
        </fieldset>
      )}

      <div className="two">
        <div><label htmlFor={id('in')}>Check-in</label><input id={id('in')} type="date" value={f.checkIn} min={DATES.min} max={DATES.maxCheckIn} onChange={(e) => f.pickCheckIn(e.target.value)} required /></div>
        <div>
          <label htmlFor={id('nights')}>Number of nights</label>
          <select id={id('nights')} value={Math.min(Math.max(f.nights, 1), MAX_NIGHTS)} onChange={(e) => f.setCheckOut(addDays(f.checkIn, Number(e.target.value)))}>
            {Array.from({ length: MAX_NIGHTS }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n} night{n === 1 ? '' : 's'}</option>)}
          </select>
        </div>
      </div>
      <div className="two">
        <div><label htmlFor={id('out')}>Check-out</label><input id={id('out')} type="date" value={f.checkOut} min={f.checkIn || DATES.min} max={DATES.maxCheckOut} onChange={(e) => f.setCheckOut(e.target.value)} required /></div>
        <div>
          <label htmlFor={id('units')}>{f.chosen ? `How many ${unitName}s?` : 'How many units?'}</label>
          <select id={id('units')} value={f.units} onChange={(e) => f.setUnits(Number(e.target.value))} disabled={!f.chosen}>
            {Array.from({ length: Math.max(1, f.cap) }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
          <small className="hint left">Each unit is the whole {unitName}, not a single bedroom. Up to {f.cap || 10} available to you.</small>
        </div>
      </div>
      <div className="two">
        <div><label htmlFor={id('guests')}>Guests staying</label><input id={id('guests')} type="number" min={1} max={f.chosen?.capacity ? f.units * f.chosen.capacity : undefined} value={f.guests} onChange={(e) => f.setGuests(Math.max(1, Number(e.target.value) || 1))} required /></div>
        <div>
          <label htmlFor={id('phone')}>M-Pesa number</label>
          <input id={id('phone')} type="tel" inputMode="tel" value={f.mpesa} maxLength={20} onChange={(e) => f.setMpesa(e.target.value)} placeholder="0712 345 678" autoComplete="tel" required />
        </div>
      </div>
      {identity && (
        <>
          <label htmlFor={id('name')}>Full name</label>
          <input id={id('name')} value={f.fullName} maxLength={100} onChange={(e) => f.setFullName(e.target.value)} required autoComplete="name" />
          <label htmlFor={id('email')}>Email</label>
          <input id={id('email')} type="email" value={f.mail} maxLength={254} onChange={(e) => f.setMail(e.target.value)} required autoComplete="email" />
        </>
      )}
      <label htmlFor={id('who')}>Who is staying, and any requests</label>
      <textarea id={id('who')} rows={3} maxLength={600} value={f.occupants} onChange={(e) => f.setOccupants(e.target.value)} placeholder="Full names of everyone staying · ground floor, extra bed, arrival time…" />
      <small className="hint left" style={{ display: 'block' }}>An M-Pesa prompt (Paybill <strong>{gift.paybill}</strong>, account <strong>{gift.accountNumber}</strong>) will appear on this phone.</small>

      <div className="summary" aria-live="polite">
        {f.chosen && f.nights > 0 ? (
          <>
            <span>{kes(f.chosen.pricePerNight)} × {f.units} unit{f.units === 1 ? '' : 's'} × {f.nights} night{f.nights === 1 ? '' : 's'}</span>
            <b>{kes(f.total)}</b>
          </>
        ) : (
          <span>{f.chosen ? 'Choose your dates to see the total.' : 'Choose a room to see the total.'}</span>
        )}
      </div>
    </div>
  );
}
