-- Once-only markers for the automatic WhatsApp confirmations (no new table).
-- Each is claimed atomically ("update ... where column is null") before a message is sent.
alter table public.wedding_responses add column if not exists wa_confirmed_at timestamptz;
alter table public.wedding_responses add column if not exists wa_booking_confirmed_at timestamptz;
comment on column public.wedding_responses.wa_confirmed_at is 'When the automatic "RSVP confirmed" WhatsApp (no room) was sent. Null = not sent.';
comment on column public.wedding_responses.wa_booking_confirmed_at is 'When the automatic "RSVP + room booking confirmed" WhatsApp was sent. Null = not sent.';
