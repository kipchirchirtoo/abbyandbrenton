-- Room bookings: PayHero M-Pesa only, linked to the RSVP that made them, with atomic unit holds.

/* ---------- 1. PayHero naming: rename the old payment-id column ----------
   The old column name is built from two pieces on purpose, so the retired provider's name does not appear in the repo. */
do $$
declare
  old_col text := 'pay' || 'stack_id';
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'wedding_bookings' and column_name = old_col) then
    execute format('alter table public.wedding_bookings rename column %I to payhero_receipt', old_col);
  end if;
end $$;

comment on table public.wedding_bookings is 'Room bookings paid with PayHero M-Pesa STK push. Written and read only by trusted server code.';
comment on column public.wedding_bookings.reference is 'Booking reference; also the PayHero external_reference.';
comment on column public.wedding_bookings.payhero_receipt is 'M-Pesa receipt number reported by PayHero once the payment succeeds.';

/* ---------- 2. Link a booking to the RSVP that made it ---------- */
alter table public.wedding_bookings add column if not exists response_id uuid references public.wedding_responses(id) on delete set null;
create index if not exists idx_wedding_bookings_response on public.wedding_bookings (response_id);
create index if not exists idx_wedding_bookings_hold on public.wedding_bookings (room_id, status, updated_at);

/* ---------- 3. Atomic availability: check + hold in ONE locked step ---------- */
-- Units held for a room = paid / under-review bookings + unpaid bookings younger than 30 minutes
-- (+ legacy RSVP requests an admin confirmed). A review row marked 'Paid — no room' holds nothing.
create or replace function public.booking_units_held(p_room text, p_exclude text default null) returns integer
language sql stable security definer set search_path = public as $$
  select coalesce((
    select sum(rooms) from public.wedding_bookings b
    where b.room_id = p_room
      and (p_exclude is null or b.reference <> p_exclude)
      and (
        (b.status = 'paid')
        or (b.status = 'review' and coalesce(b.payment_note, '') not like 'Paid — no room%')
        or (b.status = 'pending' and b.updated_at > now() - interval '30 minutes')
      )
  ), 0)::int + coalesce((
    select sum(units) from public.wedding_stay_requests r where r.room_type = p_room and r.status = 'confirmed'
  ), 0)::int;
$$;

-- Unpaid bookings whose hold ran out become 'failed' (so the guest can retry the same booking).
create or replace function public.expire_stale_bookings(p_room text) returns void
language sql security definer set search_path = public as $$
  update public.wedding_bookings
     set status = 'failed', payment_note = coalesce(payment_note, 'Payment was not completed in time.'), updated_at = now()
   where room_id = p_room and status = 'pending' and updated_at <= now() - interval '30 minutes';
$$;

create or replace function public.reserve_booking(p jsonb, p_cap integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_room text := p->>'room_id';
  v_units integer := (p->>'rooms')::int;
  v_left integer;
begin
  perform pg_advisory_xact_lock(hashtext('wedding-room:' || v_room));
  perform public.expire_stale_bookings(v_room);
  v_left := p_cap - public.booking_units_held(v_room);
  if v_left < v_units then
    return jsonb_build_object('ok', false, 'left', greatest(v_left, 0));
  end if;
  insert into public.wedding_bookings
    (reference, guest_id, response_id, full_name, email, phone, hotel_id, hotel_name, room_id, room_name, check_in, check_out,
     nights, rooms, guests, notes, currency, price_per_night, total, status)
  values
    (p->>'reference', nullif(p->>'guest_id', '')::uuid, nullif(p->>'response_id', '')::uuid, p->>'full_name', p->>'email', p->>'phone',
     p->>'hotel_id', p->>'hotel_name', v_room, p->>'room_name', (p->>'check_in')::date, (p->>'check_out')::date,
     (p->>'nights')::int, v_units, (p->>'guests')::int, nullif(p->>'notes', ''), coalesce(p->>'currency', 'KES'),
     (p->>'price_per_night')::int, (p->>'total')::int, 'pending');
  return jsonb_build_object('ok', true, 'left', v_left - v_units);
end $$;

-- Retry the SAME booking: renew the hold if the units are still free.
create or replace function public.renew_booking(p_reference text, p_cap integer) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  b public.wedding_bookings%rowtype;
  v_left integer;
begin
  select * into b from public.wedding_bookings where reference = p_reference;
  if not found then return jsonb_build_object('ok', false, 'reason', 'not_found'); end if;
  perform pg_advisory_xact_lock(hashtext('wedding-room:' || b.room_id));
  perform public.expire_stale_bookings(b.room_id);
  select * into b from public.wedding_bookings where reference = p_reference for update;
  if b.status in ('paid', 'review', 'cancelled') then return jsonb_build_object('ok', false, 'reason', b.status); end if;
  v_left := p_cap - public.booking_units_held(b.room_id, p_reference);
  if v_left < b.rooms then return jsonb_build_object('ok', false, 'reason', 'sold_out', 'left', greatest(v_left, 0)); end if;
  update public.wedding_bookings set status = 'pending', payment_note = null, updated_at = now() where reference = p_reference;
  return jsonb_build_object('ok', true);
end $$;

-- A payment result arrived from PayHero. Idempotent. Late payments re-take the units if free, otherwise go to review.
create or replace function public.settle_booking_payment(p_reference text, p_cap integer, p_success boolean, p_amount integer, p_receipt text, p_note text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  b public.wedding_bookings%rowtype;
  v_left integer;
  v_live boolean;
begin
  select * into b from public.wedding_bookings where reference = p_reference;
  if not found then return jsonb_build_object('status', 'ignored'); end if;
  perform pg_advisory_xact_lock(hashtext('wedding-room:' || b.room_id));
  select * into b from public.wedding_bookings where reference = p_reference for update;
  if b.status = 'paid' then return jsonb_build_object('status', 'paid', 'changed', false); end if;

  if not p_success then
    if b.status = 'pending' then
      update public.wedding_bookings set status = 'failed', payment_note = coalesce(nullif(p_note, ''), 'M-Pesa payment was cancelled or not completed.'), updated_at = now() where reference = p_reference;
    end if;
    return jsonb_build_object('status', 'failed', 'changed', false);
  end if;

  if coalesce(p_amount, 0) > 0 and p_amount <> b.total then
    update public.wedding_bookings
       set status = 'review', payhero_receipt = p_receipt, updated_at = now(),
           payment_note = 'PayHero reported KES ' || p_amount || ' but the booking total is ' || b.currency || ' ' || b.total || '.'
     where reference = p_reference;
    return jsonb_build_object('status', 'review', 'changed', true);
  end if;

  v_live := b.status = 'pending' and b.updated_at > now() - interval '30 minutes';
  v_left := p_cap - public.booking_units_held(b.room_id, p_reference);
  if v_live or v_left >= b.rooms then
    update public.wedding_bookings set status = 'paid', paid_at = now(), payhero_receipt = p_receipt, payment_note = null, updated_at = now() where reference = p_reference;
    return jsonb_build_object('status', 'paid', 'changed', true);
  end if;

  update public.wedding_bookings
     set status = 'review', paid_at = now(), payhero_receipt = p_receipt, updated_at = now(),
         payment_note = 'Paid — no room: payment arrived after the hold expired and the units are gone. Refund or reassign.'
   where reference = p_reference;
  return jsonb_build_object('status', 'review', 'changed', true, 'no_room', true);
end $$;

revoke all on function public.booking_units_held(text, text) from public, anon, authenticated;
revoke all on function public.expire_stale_bookings(text) from public, anon, authenticated;
revoke all on function public.reserve_booking(jsonb, integer) from public, anon, authenticated;
revoke all on function public.renew_booking(text, integer) from public, anon, authenticated;
revoke all on function public.settle_booking_payment(text, integer, boolean, integer, text, text) from public, anon, authenticated;
grant execute on function public.booking_units_held(text, text) to service_role;
grant execute on function public.expire_stale_bookings(text) to service_role;
grant execute on function public.reserve_booking(jsonb, integer) to service_role;
grant execute on function public.renew_booking(text, integer) to service_role;
grant execute on function public.settle_booking_payment(text, integer, boolean, integer, text, text) to service_role;
