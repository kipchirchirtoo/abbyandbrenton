import { stay } from '@/lib/content';

/** Booking rules shared by /stay, the RSVP form and the server. One place for limits, dates and prices. */
export const MAX_UNITS = 10; // most units one booking may hold (also the database limit)
export const MAX_NIGHTS = 7;
export const HOLD_MINUTES = 30; // unpaid bookings hold their units for this long

export const kes = (n: number) => `KES ${n.toLocaleString('en-KE')}`;
export const addDays = (iso: string, n: number) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 86_400_000).toISOString().slice(0, 10);
export const dayNumber = (iso: string) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86_400_000);
export const nightsBetween = (a: string, b: string) => Math.max(0, dayNumber(b) - dayNumber(a));

/** The most units a guest can pick right now: never more than 10, never more than are left. */
export const maxUnits = (left?: number) => Math.max(0, Math.min(MAX_UNITS, left ?? MAX_UNITS));

/** The date window, from the one shared config. */
export const DATES = { min: stay.minDate, maxCheckIn: stay.maxCheckIn, maxCheckOut: stay.maxDate, defaultCheckIn: stay.defaultCheckIn, defaultCheckOut: stay.defaultCheckOut };

export function dateError(checkIn: string, checkOut: string): string | null {
  const ok = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(v + 'T00:00:00Z'));
  if (!ok(checkIn) || !ok(checkOut)) return 'Please choose valid check-in and check-out dates.';
  const nights = nightsBetween(checkIn, checkOut);
  if (nights < 1) return 'Check-out must be after check-in.';
  if (nights > MAX_NIGHTS) return `You can book up to ${MAX_NIGHTS} nights online.`;
  if (checkIn < DATES.min || checkIn > DATES.maxCheckIn || checkOut > DATES.maxCheckOut) return 'Those dates are outside the booking window for this wedding.';
  return null;
}

/** Guests per unit, only enforced when the room has a known capacity. */
export function guestsError(guests: number, units: number, capacity?: number): string | null {
  if (!Number.isInteger(guests) || guests < 1) return 'Please enter the number of guests.';
  if (capacity && guests > units * capacity) return `That room sleeps up to ${capacity} guests per unit. Please add another unit.`;
  return null;
}

/** East Africa: +254 / 07xx / 01xx numbers, normalised to the 07xx / 01xx form PayHero accepts. Returns '' if it is not a Kenyan mobile. */
export function mpesaNumber(input: string): string {
  const raw = input.replace(/[\s\-()]/g, '');
  if (/^\+254[17]\d{8}$/.test(raw)) return '0' + raw.slice(4);
  if (/^254[17]\d{8}$/.test(raw)) return '0' + raw.slice(3);
  if (/^0[17]\d{8}$/.test(raw)) return raw;
  if (/^[17]\d{8}$/.test(raw)) return '0' + raw;
  return '';
}

/** The ONE sentence used everywhere about who books and when a room is confirmed. */
export const PARTY_RULE = 'One person books the rooms for the whole party and names everyone staying. A room is confirmed once the M-Pesa payment completes.';
export const CONFIRM_RULE = 'Your room is confirmed once your M-Pesa payment completes.';

/** Prefill for the M-Pesa field from an E.164 WhatsApp number: "07XX XXX XXX" for a Kenyan mobile, otherwise empty. */
export function mpesaPrefill(whatsappE164: string): string {
  const raw = whatsappE164.replace(/[\s\-()]/g, '');
  if (!/^\+254[17]\d{8}$/.test(raw)) return '';
  const n = '0' + raw.slice(4);
  return `${n.slice(0, 4)} ${n.slice(4, 7)} ${n.slice(7)}`;
}
