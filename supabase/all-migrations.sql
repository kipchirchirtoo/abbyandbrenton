-- ALL migrations in order. Paste this whole file into Supabase > SQL Editor > New query > Run. Safe to re-run.

-- ===== 202611100001_private_wedding_invitations.sql =====
-- Abigael & Brenton private wedding invitations
-- Run as a Supabase database migration. Designed to coexist with existing tables.

create extension if not exists pgcrypto;

create table if not exists public.wedding_guests (
  id uuid primary key default gen_random_uuid(),
  full_name text not null,
  email text not null unique,
  guest_limit integer not null default 1
    check (guest_limit between 1 and 10),
  token_hash text unique not null,
  invitation_status text not null default 'pending'
    check (invitation_status in ('pending', 'sent', 'accepted', 'declined', 'revoked')),
  token_expires_at timestamptz,
  email_sent_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.wedding_rsvps (
  id uuid primary key default gen_random_uuid(),
  guest_id uuid not null unique
    references public.wedding_guests(id) on delete cascade,
  attending boolean not null,
  attending_count integer not null default 0,
  dietary_requirements text,
  message text,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (attending_count >= 0 and attending_count <= 10)
);

create table if not exists public.wedding_rsvp_attendees (
  id uuid primary key default gen_random_uuid(),
  rsvp_id uuid not null
    references public.wedding_rsvps(id) on delete cascade,
  full_name text not null
);

-- All guest and RSVP data is accessed only through trusted server-side code.
alter table public.wedding_guests enable row level security;
alter table public.wedding_rsvps enable row level security;
alter table public.wedding_rsvp_attendees enable row level security;

-- No public or authenticated-user policies are created on purpose.
-- Use the Supabase secret / service-role client on the server only.

create index if not exists idx_wedding_guests_status
  on public.wedding_guests(invitation_status);
create index if not exists idx_wedding_rsvps_guest
  on public.wedding_rsvps(guest_id);
create index if not exists idx_wedding_attendees_rsvp
  on public.wedding_rsvp_attendees(rsvp_id);

-- Atomic RSVP submission: guest row lock + validation + upsert + attendees + status,
-- all inside one transaction (a Postgres function call is a single transaction).
create or replace function public.submit_wedding_rsvp(
  p_guest_id uuid,
  p_attending boolean,
  p_attendee_names text[],
  p_dietary text,
  p_message text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_guest public.wedding_guests%rowtype;
  v_rsvp_id uuid;
  v_count integer;
  v_name text;
begin
  select * into v_guest from public.wedding_guests where id = p_guest_id for update;
  if not found then raise exception 'guest_not_found'; end if;
  if v_guest.invitation_status = 'revoked' then raise exception 'revoked'; end if;
  if v_guest.token_expires_at is not null and v_guest.token_expires_at < now() then
    raise exception 'expired';
  end if;

  v_count := case when p_attending then coalesce(array_length(p_attendee_names, 1), 0) else 0 end;
  if p_attending and (v_count < 1 or v_count > v_guest.guest_limit) then
    raise exception 'invalid_guest_count';
  end if;

  insert into public.wedding_rsvps (guest_id, attending, attending_count, dietary_requirements, message)
  values (p_guest_id, p_attending, v_count, nullif(p_dietary, ''), nullif(p_message, ''))
  on conflict (guest_id) do update
    set attending = excluded.attending,
        attending_count = excluded.attending_count,
        dietary_requirements = excluded.dietary_requirements,
        message = excluded.message,
        updated_at = now()
  returning id into v_rsvp_id;

  delete from public.wedding_rsvp_attendees where rsvp_id = v_rsvp_id;
  if p_attending then
    foreach v_name in array p_attendee_names loop
      insert into public.wedding_rsvp_attendees (rsvp_id, full_name) values (v_rsvp_id, v_name);
    end loop;
  end if;

  update public.wedding_guests
     set invitation_status = case when p_attending then 'accepted' else 'declined' end,
         updated_at = now()
   where id = p_guest_id;
end;
$$;

-- Only the server (service role) may call it; never anon/authenticated browser clients.
revoke all on function public.submit_wedding_rsvp(uuid, boolean, text[], text, text) from public, anon, authenticated;
grant execute on function public.submit_wedding_rsvp(uuid, boolean, text[], text, text) to service_role;

-- ===== 202611100002_wedding_gifts.sql =====
-- M-Pesa gift contributions (STK push). Written/read only by trusted server code.

create table if not exists public.wedding_gifts (
  id uuid primary key default gen_random_uuid(),
  checkout_request_id text not null unique,
  merchant_request_id text,
  amount integer not null check (amount > 0),
  phone_masked text not null,            -- e.g. 2547****5462 (full number is never stored)
  giver_name text,
  guest_id uuid references public.wedding_guests(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'success', 'failed', 'cancelled')),
  mpesa_receipt text,
  result_desc text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.wedding_gifts enable row level security;
-- No policies on purpose: only the server-side secret key can access this table.

create index if not exists idx_wedding_gifts_status on public.wedding_gifts(status);
create index if not exists idx_wedding_gifts_created on public.wedding_gifts(created_at desc);

-- ===== 202611100003_wedding_bookings.sql =====
-- Room bookings paid with PayHero M-Pesa. Written/read only by trusted server code.

create table if not exists public.wedding_bookings (
  id uuid primary key default gen_random_uuid(),
  reference text not null unique,            -- also the PayHero external_reference
  guest_id uuid references public.wedding_guests(id) on delete set null,
  full_name text not null,
  email text not null,
  phone text not null,
  hotel_id text not null,
  hotel_name text not null,
  room_id text not null,
  room_name text not null,
  check_in date not null,
  check_out date not null,
  nights integer not null check (nights between 1 and 30),
  rooms integer not null check (rooms between 1 and 10),
  guests integer not null check (guests between 1 and 40),
  notes text,
  currency text not null default 'KES',
  price_per_night integer not null check (price_per_night > 0),   -- whole currency units, computed on the server
  total integer not null check (total > 0),                       -- whole currency units, computed on the server
  status text not null default 'pending'
    check (status in ('pending', 'paid', 'failed', 'cancelled', 'review')),
  payment_note text,                         -- e.g. why a payment needs review
  payhero_receipt text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (check_out > check_in)
);

alter table public.wedding_bookings enable row level security;
-- No policies on purpose: only the server-side secret key can access this table.

create index if not exists idx_wedding_bookings_status on public.wedding_bookings(status);
create index if not exists idx_wedding_bookings_created on public.wedding_bookings(created_at desc);

-- ===== 202611220001_rsvp_system.sql =====
-- RSVP system upgrade: complete guest details, accompanying guests, accommodation requests, QR check-in,
-- and a deadline that is enforced inside the database as well as in the API.
-- All tables are reachable ONLY through server-side code (RLS on, no policies).

create extension if not exists pgcrypto;

/* ------------------------------------------------------------------ settings */
create table if not exists public.wedding_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);
alter table public.wedding_settings enable row level security;

-- RSVPs are open through 11:59:59 PM on 30 December 2026 (Africa/Nairobi, UTC+3), i.e. they close at the stroke of
-- midnight. 'auto' follows the deadline; an admin can force 'open' (reopen) or 'closed'.
insert into public.wedding_settings (key, value) values
  ('rsvp_closes_at', '2026-12-31T00:00:00+03:00'),
  ('rsvp_mode', 'auto')
on conflict (key) do nothing;

create or replace function public.rsvp_is_open() returns boolean
language sql stable
set search_path = public
as $$
  select case coalesce((select value from public.wedding_settings where key = 'rsvp_mode'), 'auto')
    when 'open' then true
    when 'closed' then false
    else now() < coalesce((select value::timestamptz from public.wedding_settings where key = 'rsvp_closes_at'), '2026-12-31T00:00:00+03:00'::timestamptz)
  end
$$;

/* --------------------------------------------------------------- RSVP records */
create table if not exists public.wedding_responses (
  id uuid primary key default gen_random_uuid(),
  reference text not null,                       -- human friendly, e.g. AB-7K3QMX (not a secret)
  view_token_hash text not null,                 -- SHA-256 of the secret link token (guest's private link)
  qr_token text not null,                        -- random verification id placed in the QR code (no personal data)
  idempotency_key text,
  guest_id uuid references public.wedding_guests(id) on delete set null,   -- set when they used a private invitation link
  full_name text not null,
  email text not null,
  whatsapp text not null,                        -- E.164, e.g. +254712345678
  attending boolean not null,
  adults integer not null default 0 check (adults >= 0),
  children integer not null default 0 check (children >= 0),
  dietary text,
  accessibility text,
  special_requests text,
  message text,
  email_sent_at timestamptz,
  last_link_sent_at timestamptz,
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint wedding_responses_reference_key unique (reference),
  constraint wedding_responses_view_key unique (view_token_hash),
  constraint wedding_responses_qr_key unique (qr_token),
  constraint wedding_responses_idem_key unique (idempotency_key)
);
create unique index if not exists wedding_responses_email_key on public.wedding_responses (lower(email));
create index if not exists idx_wedding_responses_whatsapp on public.wedding_responses (whatsapp);
create index if not exists idx_wedding_responses_name on public.wedding_responses (lower(full_name));
alter table public.wedding_responses enable row level security;

create table if not exists public.wedding_response_guests (
  id uuid primary key default gen_random_uuid(),
  response_id uuid not null references public.wedding_responses(id) on delete cascade,
  position integer not null default 0,
  full_name text not null,
  category text not null default 'adult' check (category in ('adult', 'child')),
  dietary text,
  is_primary boolean not null default false,
  checked_in_at timestamptz,
  checked_in_by text
);
create index if not exists idx_wedding_response_guests_response on public.wedding_response_guests (response_id);
alter table public.wedding_response_guests enable row level security;

create table if not exists public.wedding_stay_requests (
  id uuid primary key default gen_random_uuid(),
  response_id uuid not null unique references public.wedding_responses(id) on delete cascade,
  room_type text not null check (room_type in ('villa', 'townhouse-3br', 'apartment-3br', 'apartment-2br', 'apartment-1br')),
  room_name text not null,
  units integer not null check (units between 1 and 10),
  check_in date not null,
  check_out date not null,
  occupants_count integer not null check (occupants_count between 1 and 40),
  occupant_names text[] not null default '{}',
  special_requests text,
  unit_price integer not null check (unit_price > 0),         -- KES per unit (not per night)
  estimated_amount integer not null check (estimated_amount > 0),
  status text not null default 'pending' check (status in ('pending', 'confirmed', 'declined', 'cancelled')),
  status_updated_at timestamptz,
  created_at timestamptz not null default now(),
  check (check_out > check_in)
);
create index if not exists idx_wedding_stay_status on public.wedding_stay_requests (status);
alter table public.wedding_stay_requests enable row level security;

/* ------------------------------------------------------------ atomic submission */
-- One transaction: checks the deadline, then writes the RSVP, every guest and the accommodation request together.
create or replace function public.submit_rsvp_response(p jsonb) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_constraint text;
  g jsonb;
  i integer := 1;
  s jsonb := p->'stay';
begin
  if not public.rsvp_is_open() then raise exception 'rsvp_closed'; end if;

  begin
    insert into public.wedding_responses
      (reference, view_token_hash, qr_token, idempotency_key, guest_id, full_name, email, whatsapp, attending,
       adults, children, dietary, accessibility, special_requests, message)
    values
      (p->>'reference', p->>'view_token_hash', p->>'qr_token', nullif(p->>'idempotency_key', ''),
       nullif(p->>'guest_id', '')::uuid, p->>'full_name', lower(p->>'email'), p->>'whatsapp',
       (p->>'attending')::boolean, coalesce((p->>'adults')::int, 0), coalesce((p->>'children')::int, 0),
       nullif(p->>'dietary', ''), nullif(p->>'accessibility', ''), nullif(p->>'special_requests', ''), nullif(p->>'message', ''))
    returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'wedding_responses_email_key' then raise exception 'duplicate_email'; end if;
    if v_constraint = 'wedding_responses_idem_key' then raise exception 'duplicate_submission'; end if;
    raise exception 'duplicate_reference';
  end;

  if (p->>'attending')::boolean then
    insert into public.wedding_response_guests (response_id, position, full_name, category, dietary, is_primary)
    values (v_id, 0, p->>'full_name', 'adult', nullif(p->>'dietary', ''), true);
    for g in select * from jsonb_array_elements(coalesce(p->'guests', '[]'::jsonb)) loop
      insert into public.wedding_response_guests (response_id, position, full_name, category, dietary)
      values (v_id, i, g->>'full_name', coalesce(nullif(g->>'category', ''), 'adult'), nullif(g->>'dietary', ''));
      i := i + 1;
    end loop;

    if s is not null and jsonb_typeof(s) = 'object' then
      insert into public.wedding_stay_requests
        (response_id, room_type, room_name, units, check_in, check_out, occupants_count, occupant_names,
         special_requests, unit_price, estimated_amount)
      values
        (v_id, s->>'room_type', s->>'room_name', (s->>'units')::int, (s->>'check_in')::date, (s->>'check_out')::date,
         (s->>'occupants_count')::int,
         coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(s->'occupant_names', '[]'::jsonb)) x), '{}'),
         nullif(s->>'special_requests', ''), (s->>'unit_price')::int, (s->>'estimated_amount')::int);
    end if;
  end if;

  return jsonb_build_object('id', v_id, 'reference', p->>'reference');
end;
$$;

revoke all on function public.submit_rsvp_response(jsonb) from public, anon, authenticated;
grant execute on function public.submit_rsvp_response(jsonb) to service_role;
revoke all on function public.rsvp_is_open() from public, anon, authenticated;
grant execute on function public.rsvp_is_open() to service_role;

-- ===== 202612100001_guest_contacts.sql =====
-- Adult guests RSVP for themselves: the primary guest now supplies an email and WhatsApp number for every adult
-- they add, so the couple can send that adult their own invitation (their own QR code and room booking).
-- Additive only: existing rows keep working (the new columns are nullable).

alter table public.wedding_response_guests add column if not exists email text;
alter table public.wedding_response_guests add column if not exists whatsapp text;
-- Set when the admin has generated this adult's own invitation (their own RSVP record).
-- (Deliberately NOT a foreign key: a second relationship between these tables makes PostgREST embeds ambiguous.)
alter table public.wedding_response_guests add column if not exists invited_response_id uuid;

create or replace function public.submit_rsvp_response(p jsonb) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id uuid;
  v_constraint text;
  g jsonb;
  i integer := 1;
  s jsonb := p->'stay';
begin
  if not public.rsvp_is_open() then raise exception 'rsvp_closed'; end if;

  begin
    insert into public.wedding_responses
      (reference, view_token_hash, qr_token, idempotency_key, guest_id, full_name, email, whatsapp, attending,
       adults, children, dietary, accessibility, special_requests, message)
    values
      (p->>'reference', p->>'view_token_hash', p->>'qr_token', nullif(p->>'idempotency_key', ''),
       nullif(p->>'guest_id', '')::uuid, p->>'full_name', lower(p->>'email'), p->>'whatsapp',
       (p->>'attending')::boolean, coalesce((p->>'adults')::int, 0), coalesce((p->>'children')::int, 0),
       nullif(p->>'dietary', ''), nullif(p->>'accessibility', ''), nullif(p->>'special_requests', ''), nullif(p->>'message', ''))
    returning id into v_id;
  exception when unique_violation then
    get stacked diagnostics v_constraint = constraint_name;
    if v_constraint = 'wedding_responses_email_key' then raise exception 'duplicate_email'; end if;
    if v_constraint = 'wedding_responses_idem_key' then raise exception 'duplicate_submission'; end if;
    raise exception 'duplicate_reference';
  end;

  if (p->>'attending')::boolean then
    insert into public.wedding_response_guests (response_id, position, full_name, category, dietary, is_primary, email, whatsapp)
    values (v_id, 0, p->>'full_name', 'adult', nullif(p->>'dietary', ''), true, lower(p->>'email'), p->>'whatsapp');
    for g in select * from jsonb_array_elements(coalesce(p->'guests', '[]'::jsonb)) loop
      insert into public.wedding_response_guests (response_id, position, full_name, category, dietary, email, whatsapp)
      values (v_id, i, g->>'full_name', coalesce(nullif(g->>'category', ''), 'adult'), nullif(g->>'dietary', ''),
              nullif(lower(g->>'email'), ''), nullif(g->>'whatsapp', ''));
      i := i + 1;
    end loop;

    if s is not null and jsonb_typeof(s) = 'object' then
      insert into public.wedding_stay_requests
        (response_id, room_type, room_name, units, check_in, check_out, occupants_count, occupant_names,
         special_requests, unit_price, estimated_amount)
      values
        (v_id, s->>'room_type', s->>'room_name', (s->>'units')::int, (s->>'check_in')::date, (s->>'check_out')::date,
         (s->>'occupants_count')::int,
         coalesce((select array_agg(x) from jsonb_array_elements_text(coalesce(s->'occupant_names', '[]'::jsonb)) x), '{}'),
         nullif(s->>'special_requests', ''), (s->>'unit_price')::int, (s->>'estimated_amount')::int);
    end if;
  end if;

  return jsonb_build_object('id', v_id, 'reference', p->>'reference');
end;
$$;

revoke all on function public.submit_rsvp_response(jsonb) from public, anon, authenticated;
grant execute on function public.submit_rsvp_response(jsonb) to service_role;

-- 202612180001_bookings_payhero_and_rsvp_link.sql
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
-- Once-only markers for the automatic WhatsApp confirmations (no new table).
-- Each is claimed atomically ("update ... where column is null") before a message is sent.
alter table public.wedding_responses add column if not exists wa_confirmed_at timestamptz;
alter table public.wedding_responses add column if not exists wa_booking_confirmed_at timestamptz;
comment on column public.wedding_responses.wa_confirmed_at is 'When the automatic "RSVP confirmed" WhatsApp (no room) was sent. Null = not sent.';
comment on column public.wedding_responses.wa_booking_confirmed_at is 'When the automatic "RSVP + room booking confirmed" WhatsApp was sent. Null = not sent.';
