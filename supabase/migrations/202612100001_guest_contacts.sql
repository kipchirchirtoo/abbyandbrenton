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
