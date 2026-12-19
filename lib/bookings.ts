import 'server-only';
import { randomBytes } from 'node:crypto';
import { getAdminClient } from '@/lib/supabase/admin';
import { stay, type Hotel, type Room } from '@/lib/content';
import { sendBookingConfirmation } from '@/lib/email/booking-confirmation';
import { MAX_UNITS, HOLD_MINUTES, dateError, guestsError, nightsBetween, mpesaNumber } from '@/lib/booking-rules';

export type BookingStatus = 'pending' | 'paid' | 'failed' | 'cancelled' | 'review';

export type BookingRow = {
  id: string;
  reference: string;
  guest_id: string | null;
  response_id: string | null;
  full_name: string;
  email: string;
  phone: string;
  hotel_id: string;
  hotel_name: string;
  room_id: string;
  room_name: string;
  check_in: string;
  check_out: string;
  nights: number;
  rooms: number;
  guests: number;
  notes: string | null;
  currency: string;
  price_per_night: number;
  total: number;
  status: BookingStatus;
  payment_note: string | null;
  payhero_receipt: string | null;
  paid_at: string | null;
  created_at: string;
  updated_at: string;
};

/** A paid-but-no-room booking: money arrived after the hold expired and the units were gone. */
export const NO_ROOM_PREFIX = 'Paid — no room';
export const isNoRoom = (b: { status: string; payment_note: string | null }) => b.status === 'review' && (b.payment_note ?? '').startsWith(NO_ROOM_PREFIX);

/** Units a room category can ever hold (total minus offline reservations). */
export const roomCap = (room: Room) => (room.units ?? 99) - (room.reserved ?? 0);
export const roomById = (roomId: string) => stay.hotels.flatMap((h) => h.rooms).find((r) => r.id === roomId) ?? null;

/** Rooms guests may book. Unpublished rooms are hidden, unless BOOKING_PREVIEW=true (for previewing the sample UI only). */
export const bookingPreview = () => process.env.BOOKING_PREVIEW === 'true';

export function bookableHotels(): Hotel[] {
  const preview = bookingPreview();
  return stay.hotels
    .map((h) => ({ ...h, rooms: h.rooms.filter((r) => r.published || preview) }))
    .filter((h) => h.rooms.length > 0);
}

export function findRoom(hotelId: string, roomId: string): { hotel: Hotel; room: Room } | null {
  const hotel = bookableHotels().find((h) => h.id === hotelId);
  const room = hotel?.rooms.find((r) => r.id === roomId);
  return hotel && room ? { hotel, room } : null;
}

/**
 * Units still free per room category: total units, minus those reserved offline, minus rooms held by website bookings
 * (paid, under review, or unpaid for less than 30 minutes) and confirmed legacy requests. Counted across the whole event,
 * which is deliberately cautious. Pages use a short-lived cached answer; the booking itself is checked atomically in the
 * database (reserve_booking), so this number is only for display.
 */
let leftCache: { at: number; ok: boolean; map: Record<string, number> } | null = null;

async function computeLeft(): Promise<{ ok: boolean; map: Record<string, number> }> {
  const rooms = stay.hotels.flatMap((h) => h.rooms);
  const held: Record<string, number> = {};
  let ok = true;
  try {
    const query = async () => {
      const db = getAdminClient();
      const since = new Date(Date.now() - HOLD_MINUTES * 60_000).toISOString();
      const { data, error } = await db
        .from('wedding_bookings')
        .select('room_id, rooms, status, payment_note')
        .or(`status.in.(paid,review),and(status.eq.pending,updated_at.gte.${since})`);
      if (error) throw error;
      for (const b of (data ?? []) as { room_id: string; rooms: number; status: string; payment_note: string | null }[]) {
        if (isNoRoom(b)) continue; // paid without a room: holds nothing
        held[b.room_id] = (held[b.room_id] ?? 0) + b.rooms;
      }
      // Legacy RSVP accommodation requests count only once an admin confirmed them.
      const { data: confirmed, error: e2 } = await db.from('wedding_stay_requests').select('room_type, units').eq('status', 'confirmed');
      if (e2) throw e2;
      for (const c of (confirmed ?? []) as { room_type: string; units: number }[]) held[c.room_type] = (held[c.room_type] ?? 0) + c.units;
    };
    await Promise.race([query(), new Promise<never>((_, reject) => setTimeout(() => reject(new Error('timeout')), 1500))]);
  } catch {
    ok = false; // fall back to the offline numbers
    for (const k of Object.keys(held)) delete held[k];
  }
  return { ok, map: Object.fromEntries(rooms.map((r) => [r.id, Math.max(0, (r.units ?? 99) - (r.reserved ?? 0) - (held[r.id] ?? 0))])) };
}

export async function roomsLeft(roomId?: string, opts: { fresh?: boolean } = {}): Promise<Record<string, number>> {
  const now = Date.now();
  if (opts.fresh || !leftCache || now - leftCache.at > (leftCache.ok ? 15_000 : 30_000)) {
    const r = await computeLeft();
    leftCache = { at: Date.now(), ...r };
  }
  const map = leftCache.map;
  return roomId ? { [roomId]: map[roomId] } : map;
}

/** Short, unguessable, human-friendly reference. Doubles as the PayHero external_reference. */
export const newReference = () => `AB-${randomBytes(6).toString('hex').toUpperCase()}`;

const EMAIL_RE = /^[^\s@]{1,64}@[^\s@]{1,255}\.[^\s@]{2,}$/;

export type BookingInput = {
  hotelId: string;
  roomId: string;
  checkIn: string;
  checkOut: string;
  rooms: number;
  guests: number;
  fullName: string;
  email: string;
  phone: string;
  notes: string;
};

const clean = (v: unknown, max: number) => (typeof v === 'string' ? v.replace(/[ \t]+/g, ' ').trim().slice(0, max) : '');

/** Validates untrusted input and computes the price on the server. The client never supplies a price. */
export function parseBooking(
  body: unknown,
): { error: string } | { input: BookingInput; hotel: Hotel; room: Room; nights: number; total: number } {
  if (!body || typeof body !== 'object') return { error: 'Invalid request.' };
  const b = body as Record<string, unknown>;
  const input: BookingInput = {
    hotelId: clean(b.hotelId, 60),
    roomId: clean(b.roomId, 60),
    checkIn: clean(b.checkIn, 10),
    checkOut: clean(b.checkOut, 10),
    rooms: Number(b.rooms),
    guests: Number(b.guests),
    fullName: clean(b.fullName, 100),
    email: clean(b.email, 254).toLowerCase(),
    phone: mpesaNumber(clean(b.phone, 20)),
    notes: clean(b.notes, 600),
  };

  const found = findRoom(input.hotelId, input.roomId);
  if (!found) return { error: 'Please choose a room.' };
  if (!input.fullName) return { error: 'Please enter your full name.' };
  if (!EMAIL_RE.test(input.email)) return { error: 'Please enter a valid email address.' };
  if (!input.phone) return { error: 'Please enter a valid Kenyan M-Pesa number (07… or 01…).' };
  const de = dateError(input.checkIn, input.checkOut);
  if (de) return { error: de };
  if (!Number.isInteger(input.rooms) || input.rooms < 1 || input.rooms > MAX_UNITS) return { error: `You can book between 1 and ${MAX_UNITS} units online.` };
  const ge = guestsError(input.guests, input.rooms, found.room.capacity);
  if (ge) return { error: ge };
  const nights = nightsBetween(input.checkIn, input.checkOut);
  const total = found.room.pricePerNight * input.rooms * nights;
  return { input, hotel: found.hotel, room: found.room, nights, total };
}

/** Atomically checks availability and holds the units (database function with a lock). */
export async function reserveBooking(row: Record<string, unknown>, room: Room): Promise<{ ok: boolean; left: number; error?: boolean }> {
  const { data, error } = await getAdminClient().rpc('reserve_booking', { p: row, p_cap: roomCap(room) });
  if (error || !data) return { ok: false, left: 0, error: true };
  leftCache = null;
  const r = data as { ok: boolean; left: number };
  return { ok: r.ok, left: r.left };
}

/** Retry on the SAME booking: renews the 30-minute hold if the units are still free. */
export async function renewBooking(reference: string, room: Room): Promise<{ ok: true } | { ok: false; reason: string; left?: number }> {
  const { data, error } = await getAdminClient().rpc('renew_booking', { p_reference: reference, p_cap: roomCap(room) });
  if (error || !data) return { ok: false, reason: 'error' };
  leftCache = null;
  const r = data as { ok: boolean; reason?: string; left?: number };
  return r.ok ? { ok: true } : { ok: false, reason: r.reason ?? 'error', left: r.left };
}

/**
 * Applies a PayHero result. Idempotent and atomic (database function). The amount must match the server price;
 * a payment that lands after the hold expired re-takes the units if free, otherwise the booking goes to review as
 * "Paid — no room, refund or reassign". The confirmation email is sent only the first time it becomes paid.
 */
export async function applyPayHeroBookingResult(
  reference: string,
  result: { success: boolean; amount: number; receipt: string; note?: string },
): Promise<'paid' | 'review' | 'failed' | 'ignored'> {
  const db = getAdminClient();
  const { data: booking } = await db.from('wedding_bookings').select('room_id').eq('reference', reference).maybeSingle<{ room_id: string }>();
  if (!booking) return 'ignored';
  const room = roomById(booking.room_id);
  const { data, error } = await db.rpc('settle_booking_payment', {
    p_reference: reference,
    p_cap: room ? roomCap(room) : 99,
    p_success: result.success,
    p_amount: Math.round(Number(result.amount || 0)),
    p_receipt: result.receipt || '',
    p_note: result.note || '',
  });
  if (error || !data) return 'ignored';
  leftCache = null;
  const r = data as { status: 'paid' | 'review' | 'failed' | 'ignored'; changed?: boolean };
  if (r.status === 'paid' && r.changed) {
    const { data: row } = await db.from('wedding_bookings').select('*').eq('reference', reference).maybeSingle<BookingRow>();
    if (row) sendBookingConfirmation(row).catch(() => {}); // best effort: never undo a confirmed payment
  }
  return r.status;
}

/** Is this booking currently holding rooms (paid, under review, or unpaid within the hold window)? */
export function isLive(b: Pick<BookingRow, 'status' | 'payment_note' | 'updated_at'>): boolean {
  if (b.status === 'paid') return true;
  if (b.status === 'review') return !isNoRoom(b);
  return b.status === 'pending' && Date.now() - Date.parse(b.updated_at) < HOLD_MINUTES * 60_000;
}

/** The live booking already made for the RSVP (by the main guest), if any. */
export async function liveBookingForResponse(responseId: string): Promise<BookingRow | null> {
  const { data } = await getAdminClient().from('wedding_bookings').select('*').eq('response_id', responseId).order('created_at', { ascending: false });
  return ((data ?? []) as BookingRow[]).find(isLive) ?? null;
}

/**
 * Party rule: the main guest books for the whole party. If this email was listed as someone's companion and that
 * main guest already has a live booking, return who booked and what (first name only: no contact details).
 */
export async function partyBookingFor(email: string): Promise<{ bookerFirstName: string; roomName: string; reference: string } | null> {
  const db = getAdminClient();
  const { data: rows } = await db.from('wedding_response_guests').select('response_id').ilike('email', email.trim()).eq('is_primary', false);
  for (const r of (rows ?? []) as { response_id: string }[]) {
    const live = await liveBookingForResponse(r.response_id);
    if (live) {
      const { data: resp } = await db.from('wedding_responses').select('full_name').eq('id', r.response_id).maybeSingle<{ full_name: string }>();
      return { bookerFirstName: (resp?.full_name ?? live.full_name).split(' ')[0], roomName: live.room_name, reference: live.reference };
    }
  }
  return null;
}

/** Sends the M-Pesa prompt for a held booking. On failure the booking is marked failed (retry-able on the same reference). */
export async function startPayment(b: BookingRow, req: Request, phone?: string): Promise<{ ok: boolean; message: string; code?: 'payments_unavailable' }> {
  const { initiatePayHeroStk, payheroConfigured, getSiteUrl } = await import('@/lib/payhero');
  if (!payheroConfigured()) return { ok: false, message: 'Payments are unavailable right now.', code: 'payments_unavailable' };
  const db = getAdminClient();
  const fail = async (note: string) => {
    await db.from('wedding_bookings').update({ status: 'failed', payment_note: note, updated_at: new Date().toISOString() }).eq('reference', b.reference).eq('status', 'pending');
    leftCache = null;
    return { ok: false, message: note };
  };
  try {
    const stk = await initiatePayHeroStk({
      amount: b.total,
      phone: phone || b.phone,
      reference: b.reference,
      customerName: b.full_name,
      callbackUrl: `${getSiteUrl(req)}/api/payhero/callback`,
      req,
    });
    if (!stk.success) return fail(stk.message || 'Could not send the M-Pesa prompt. Please try again.');
    return { ok: true, message: stk.message };
  } catch {
    return fail('Could not reach the M-Pesa gateway. Please try again in a moment.');
  }
}

/** The confirmed (paid) room booking linked to an RSVP, if any. */
export async function paidBookingForResponse(responseId: string): Promise<BookingRow | null> {
  const { data } = await getAdminClient().from('wedding_bookings').select('*').eq('response_id', responseId).eq('status', 'paid').order('paid_at', { ascending: false }).limit(1);
  return ((data ?? [])[0] as BookingRow | undefined) ?? null;
}
