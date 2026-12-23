-- ==========================================================================
-- Internship certificates: issued from Leo → Interns → Certificates, checked
-- by anyone at vincisglobal.com/verify/<certificate id>.
--
-- Who can do what
--   · anyone    : call verify_certificate(). It returns only the public fields,
--                 never the register number, and is limited per visitor.
--   · the admin : public.is_admin() (admins table + MFA) adds, edits, revokes.
-- Certificates are never deleted, only revoked, so a printed QR code always
-- has an answer.
-- Run once in the Supabase SQL editor, after the internships migration.
-- ==========================================================================

begin;

-- ---------- Certificates ----------
create table public.certificates (
  id           uuid primary key default gen_random_uuid(),
  code         text not null unique check (code ~ '^VG-INT-[0-9]{4}-[2-9A-HJ-NP-Z]{6}$'),
  intern_id    uuid references public.interns (id) on delete set null,
  full_name    text not null check (char_length(btrim(full_name)) between 2 and 120),
  register_no  text not null default '' check (char_length(register_no) <= 60),
  college      text not null check (char_length(btrim(college)) between 2 and 200),
  role         text not null check (char_length(btrim(role)) between 2 and 100),
  project      text not null check (char_length(btrim(project)) between 2 and 160),
  work_done    text not null default '' check (char_length(work_done) <= 400),
  start_date   date not null,
  end_date     date not null,
  issue_date   date not null default (now() at time zone 'Asia/Kolkata')::date,
  status       text not null default 'valid' check (status in ('valid','revoked')),
  revoked_at   timestamptz,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint certificates_dates_ok check (end_date > start_date)
);
create index certificates_created_idx on public.certificates (created_at desc);
create trigger certificates_touch before update on public.certificates
  for each row execute function public.touch_updated_at();

-- The database, not the browser, picks the ID. 32 symbols without the
-- lookalikes 0/O and 1/I, from a cryptographic source: about a billion
-- possibilities a year. Once given, an ID never changes.
create or replace function public.certificates_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
declare
  v_abc   constant text := '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  v_bytes bytea;
  v_code  text;
begin
  if tg_op = 'INSERT' then
    loop
      v_bytes := extensions.gen_random_bytes(6);
      v_code := 'VG-INT-' || to_char(new.issue_date, 'YYYY') || '-';
      for i in 0..5 loop
        v_code := v_code || substr(v_abc, (get_byte(v_bytes, i) % 32) + 1, 1);
      end loop;
      exit when not exists (select 1 from public.certificates c where c.code = v_code);
    end loop;
    new.code := v_code;
  else
    new.code := old.code;
  end if;
  new.revoked_at := case when new.status <> 'revoked' then null
                         when tg_op = 'UPDATE' and old.status = 'revoked' then old.revoked_at
                         else now() end;
  return new;
end;
$$;
revoke all on function public.certificates_guard() from public, anon, authenticated;
create trigger certificates_guard before insert or update on public.certificates
  for each row execute function public.certificates_guard();

-- ---------- Certificate settings (single row) ----------
create table public.certificate_settings (
  id               int primary key default 1 check (id = 1),
  udyam_no         text not null default '' check (udyam_no = '' or udyam_no ~ '^UDYAM-[A-Z]{2}-[0-9]{2}-[0-9]{7}$'),
  background_path  text not null default '',
  show_logo        boolean not null default true,
  updated_at       timestamptz not null default now()
);
insert into public.certificate_settings (id) values (1);
create trigger certificate_settings_touch before update on public.certificate_settings
  for each row execute function public.touch_updated_at();

-- ---------- Row-level security ----------
do $$
declare t text;
begin
  foreach t in array array['certificates','certificate_settings'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant select, insert, update on public.%I to authenticated', t);
    execute format(
      'create policy "admin full access" on public.%I for all to authenticated
         using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

-- ---------- Public lookup, limited per visitor ----------
-- Visitors are counted by a salted hash of their address, kept for minutes.
create table public.certificate_lookups (
  visitor  text not null,
  minute   timestamptz not null,
  hits     int not null default 1,
  primary key (visitor, minute)
);
create table public.certificate_salt (
  id    int primary key default 1 check (id = 1),
  salt  text not null default encode(extensions.gen_random_bytes(16), 'hex')
);
insert into public.certificate_salt (id) values (1);
alter table public.certificate_lookups enable row level security;
alter table public.certificate_salt enable row level security;
revoke all on public.certificate_lookups, public.certificate_salt from public, anon, authenticated;

create or replace function public.verify_certificate(p_code text)
returns jsonb language plpgsql volatile security definer set search_path = ''
as $$
declare
  v_head   jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  v_ip     text;
  v_minute timestamptz := date_trunc('minute', now());
  v_hits   int;
  v_code   text := upper(btrim(left(coalesce(p_code, ''), 40)));
  c        public.certificates;
begin
  -- cf-connecting-ip is set by the network edge and can't be forged by the caller.
  v_ip := coalesce(nullif(v_head ->> 'cf-connecting-ip', ''),
                   nullif(btrim(split_part(v_head ->> 'x-forwarded-for', ',', 1)), ''), 'unknown');

  delete from public.certificate_lookups where minute < now() - interval '10 minutes';
  insert into public.certificate_lookups as l (visitor, minute)
  values ((select encode(extensions.digest(s.salt || v_ip, 'sha256'), 'hex') from public.certificate_salt s), v_minute)
  on conflict (visitor, minute) do update set hits = l.hits + 1
  returning l.hits into v_hits;
  if v_hits > 10 then return jsonb_build_object('status', 'limited'); end if;

  select * into c from public.certificates where code = v_code;
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  if c.status = 'revoked' then
    return jsonb_build_object('status', 'revoked', 'code', c.code);
  end if;
  return jsonb_build_object(
    'status', 'valid', 'code', c.code, 'name', c.full_name, 'college', c.college,
    'role', c.role, 'project', c.project, 'start_date', c.start_date,
    'end_date', c.end_date, 'issue_date', c.issue_date);
end;
$$;
revoke all on function public.verify_certificate(text) from public;
grant execute on function public.verify_certificate(text) to anon, authenticated;

-- ---------- Storage: the blank certificate stays private ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('certificates', 'certificates', false, 15728640, array['image/png','image/jpeg'])
on conflict (id) do nothing;
create policy "admin manages certificate files" on storage.objects for all to authenticated
  using (bucket_id = 'certificates' and (select public.is_admin()))
  with check (bucket_id = 'certificates' and (select public.is_admin()));

commit;
