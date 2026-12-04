-- ==========================================================================
-- Internships: public applications (/careers/), the intern portal "The
-- Colony" (/colony/) and its game layer (daily check-ins, streaks, honey
-- points), managed from Leo → Interns.
--
-- Who can do what
--   · anyone      : insert an application + upload one PDF resume. Nothing else.
--   · an intern   : a Supabase Auth user linked to public.interns by claiming
--                   an invite code; reads only their own rows, writes only
--                   through the colony_* functions below.
--   · the admin   : public.is_admin() (admins table + MFA), full access.
-- Run once in the Supabase SQL editor.
-- ==========================================================================

-- ---------- Tracks ----------
create or replace function public.intern_track_ok(p text)
returns boolean language sql immutable set search_path = ''
as $$ select p in ('data-science','data-analytics','sales-marketing','seo','web-development') $$;

-- ---------- Applications (written by the public careers page) ----------
create table public.applications (
  id             uuid primary key default gen_random_uuid(),
  role           text not null check (public.intern_track_ok(role)),
  name           text not null check (char_length(name) between 2 and 120),
  email          text not null check (char_length(email) <= 200 and email ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  phone          text not null check (char_length(phone) between 7 and 20),
  college        text not null default '' check (char_length(college) <= 200),
  grad_year      int check (grad_year between 2015 and 2035),
  months         int not null default 2 check (months between 1 and 3),
  portfolio_url  text not null default '' check (char_length(portfolio_url) <= 300),
  why            text not null default '' check (char_length(why) <= 1500),
  resume_path    text not null check (resume_path ~ '^incoming/[0-9a-f-]{36}\.pdf$'),
  source         text not null default '' check (char_length(source) <= 120),
  status         text not null default 'new' check (status in ('new','shortlisted','accepted','rejected')),
  notes          text not null default '',
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index applications_created_idx on public.applications (created_at desc);
create index applications_email_idx on public.applications (lower(email));
create trigger applications_touch before update on public.applications
  for each row execute function public.touch_updated_at();

-- At most 3 applications per email per day (stops accidental repeats and floods).
create or replace function public.applications_guard()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if (select count(*) from public.applications a
       where lower(a.email) = lower(new.email) and a.created_at > now() - interval '1 day') >= 3 then
    raise exception 'too many applications from this email today' using errcode = 'P0001';
  end if;
  new.status := 'new';
  new.notes := '';
  return new;
end;
$$;
create trigger applications_guard before insert on public.applications
  for each row execute function public.applications_guard();

-- ---------- Interns ----------
create table public.interns (
  id              uuid primary key default gen_random_uuid(),
  application_id  uuid references public.applications (id) on delete set null,
  user_id         uuid unique references auth.users (id) on delete set null,
  name            text not null,
  email           text not null,
  phone           text not null default '',
  role            text not null check (public.intern_track_ok(role)),
  start_date      date not null default (now() at time zone 'Asia/Kolkata')::date,
  end_date        date,
  status          text not null default 'invited' check (status in ('invited','active','completed','dropped')),
  invite_hash     text unique,
  invite_expires  timestamptz,
  notes           text not null default '',
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);
create trigger interns_touch before update on public.interns
  for each row execute function public.touch_updated_at();

-- The signed-in user's intern id (only while active or completed).
create or replace function public.my_intern_id()
returns uuid language sql stable security definer set search_path = ''
as $$
  select i.id from public.interns i
   where i.user_id = (select auth.uid()) and i.status in ('active','completed')
   limit 1;
$$;

-- ---------- Tasks and who they're assigned to ----------
create table public.tasks (
  id            uuid primary key default gen_random_uuid(),
  title         text not null check (char_length(title) between 2 and 160),
  brief         text not null default '',
  resource_url  text not null default '',
  role          text check (role is null or public.intern_track_ok(role)),
  points        int not null default 100 check (points between 0 and 1000),
  due_date      date,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger tasks_touch before update on public.tasks
  for each row execute function public.touch_updated_at();

create table public.assignments (
  id               uuid primary key default gen_random_uuid(),
  task_id          uuid not null references public.tasks (id) on delete cascade,
  intern_id        uuid not null references public.interns (id) on delete cascade,
  status           text not null default 'todo' check (status in ('todo','submitted','changes','approved')),
  due_date         date,
  submission_url   text not null default '',
  submission_note  text not null default '',
  submission_file  text not null default '',
  submitted_at     timestamptz,
  feedback         text not null default '',
  awarded          int not null default 0,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (task_id, intern_id)
);
create index assignments_intern_idx on public.assignments (intern_id);
create index assignments_status_idx on public.assignments (status);
create trigger assignments_touch before update on public.assignments
  for each row execute function public.touch_updated_at();

-- ---------- The game: daily check-ins and the honey ledger ----------
create table public.checkins (
  intern_id   uuid not null references public.interns (id) on delete cascade,
  day         date not null,
  note        text not null default '' check (char_length(note) <= 280),
  created_at  timestamptz not null default now(),
  primary key (intern_id, day)
);

create table public.points_log (
  id             uuid primary key default gen_random_uuid(),
  intern_id      uuid not null references public.interns (id) on delete cascade,
  amount         int not null,
  reason         text not null,
  assignment_id  uuid references public.assignments (id) on delete set null,
  created_at     timestamptz not null default now()
);
create index points_log_intern_idx on public.points_log (intern_id, created_at desc);

-- ---------- Row-level security ----------
do $$
declare t text;
begin
  foreach t in array array['applications','interns','tasks','assignments','checkins','points_log'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
    execute format(
      'create policy "admin full access" on public.%I for all to authenticated
         using ((select public.is_admin())) with check ((select public.is_admin()))', t);
  end loop;
end $$;

-- The public may only add an application (no reading back).
grant insert on public.applications to anon;
create policy "anyone can apply" on public.applications for insert to anon, authenticated
  with check (status = 'new');

-- Interns read their own rows; every write goes through the functions below.
-- (No policy on interns itself: the portal gets its profile from colony_me(),
-- so Leo's private notes never leave the database.)
create policy "intern reads own assignments" on public.assignments for select to authenticated
  using (intern_id = (select public.my_intern_id()));
create policy "intern reads assigned tasks" on public.tasks for select to authenticated
  using (exists (select 1 from public.assignments a
                  where a.task_id = tasks.id and a.intern_id = (select public.my_intern_id())));
create policy "intern reads own checkins" on public.checkins for select to authenticated
  using (intern_id = (select public.my_intern_id()));
create policy "intern reads own honey" on public.points_log for select to authenticated
  using (intern_id = (select public.my_intern_id()));

-- ---------- Streak maths ----------
-- Runs of consecutive days: day + row_number (newest first) is constant in a run.
create or replace function public.colony_streaks(p_intern uuid, out cur_streak int, out best_streak int)
language sql stable security definer set search_path = ''
as $$
  with d as (
    select day, day + (row_number() over (order by day desc))::int as grp
      from public.checkins where intern_id = p_intern
  ), runs as (
    select grp, count(*)::int as len, max(day) as last_day from d group by grp
  )
  select
    coalesce((select r.len from runs r
               where r.last_day >= (now() at time zone 'Asia/Kolkata')::date - 1
               order by r.last_day desc limit 1), 0),
    coalesce((select max(len) from runs), 0);
$$;
revoke all on function public.colony_streaks(uuid) from public, anon, authenticated;

-- Marks today as active (once), pays the check-in honey and streak bonuses.
create or replace function public.colony_mark_day(p_intern uuid, p_note text default '')
returns int language plpgsql security definer set search_path = ''
as $$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_rows  int;
  v_cur   int;
  v_paid  int := 0;
begin
  insert into public.checkins (intern_id, day, note)
  values (p_intern, v_today, left(coalesce(p_note, ''), 280))
  on conflict (intern_id, day) do nothing;
  get diagnostics v_rows = row_count;
  if v_rows = 0 then return 0; end if;

  insert into public.points_log (intern_id, amount, reason) values (p_intern, 10, 'Daily check-in');
  v_paid := 10;
  select cur_streak into v_cur from public.colony_streaks(p_intern);
  if v_cur in (3, 7, 14, 30, 60) then
    insert into public.points_log (intern_id, amount, reason)
    values (p_intern, case v_cur when 3 then 20 when 7 then 50 when 14 then 100 when 30 then 250 else 500 end,
            v_cur || '-day streak');
    v_paid := v_paid + case v_cur when 3 then 20 when 7 then 50 when 14 then 100 when 30 then 250 else 500 end;
  end if;
  return v_paid;
end;
$$;
revoke all on function public.colony_mark_day(uuid, text) from public, anon, authenticated;

-- ---------- Functions the Colony portal calls ----------
-- Link the signed-in user to their intern record with the code from Leo.
create or replace function public.colony_claim(p_code text)
returns boolean language plpgsql security definer set search_path = ''
as $$
declare
  v_uid   uuid := (select auth.uid());
  v_email text := lower(coalesce((select auth.jwt() ->> 'email'), ''));
  v_id    uuid;
begin
  if v_uid is null then raise exception 'sign in first'; end if;
  if exists (select 1 from public.interns where user_id = v_uid) then return true; end if;
  select i.id into v_id from public.interns i
   where i.invite_hash = encode(extensions.digest(regexp_replace(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), '^COL', ''), 'sha256'), 'hex')
     and i.invite_expires > now()
     and i.user_id is null
     and lower(i.email) = v_email;
  if v_id is null then return false; end if;
  update public.interns
     set user_id = v_uid, invite_hash = null, invite_expires = null,
         status = case when status = 'invited' then 'active' else status end
   where id = v_id;
  return true;
end;
$$;

-- Everything the dashboard header needs in one round trip.
create or replace function public.colony_me()
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare
  v_id uuid := public.my_intern_id();
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
  v_points int; v_cur int; v_best int; v_rank int;
  r public.interns;
begin
  if v_id is null then return null; end if;
  select * into r from public.interns where id = v_id;
  select coalesce(sum(amount), 0)::int into v_points from public.points_log where intern_id = v_id;
  select cur_streak, best_streak into v_cur, v_best from public.colony_streaks(v_id);
  select 1 + count(*)::int into v_rank from (
    select p.intern_id, sum(p.amount) as s from public.points_log p
      join public.interns i on i.id = p.intern_id and i.status in ('active','completed')
     group by p.intern_id) t
   where t.s > v_points;
  return jsonb_build_object(
    'id', r.id, 'name', r.name, 'role', r.role, 'status', r.status,
    'start_date', r.start_date, 'end_date', r.end_date,
    'points', v_points, 'streak', v_cur, 'best_streak', v_best, 'rank', v_rank,
    'checked_in_today', exists (select 1 from public.checkins where intern_id = v_id and day = v_today),
    'days', coalesce((select jsonb_agg(day order by day) from public.checkins
                       where intern_id = v_id and day > v_today - 70), '[]'::jsonb),
    'today', v_today
  );
end;
$$;

create or replace function public.colony_checkin(p_note text default '')
returns int language plpgsql security definer set search_path = ''
as $$
declare v_id uuid := public.my_intern_id();
begin
  if v_id is null then raise exception 'not an intern'; end if;
  return public.colony_mark_day(v_id, p_note);
end;
$$;

create or replace function public.colony_submit(p_assignment uuid, p_url text, p_note text, p_file text)
returns int language plpgsql security definer set search_path = ''
as $$
declare
  v_id uuid := public.my_intern_id();
  v_uid uuid := (select auth.uid());
begin
  if v_id is null then raise exception 'not an intern'; end if;
  if coalesce(p_url, '') = '' and coalesce(p_file, '') = '' then raise exception 'add a link or a file'; end if;
  if coalesce(p_url, '') <> '' and p_url !~* '^https?://' then raise exception 'links must start with http'; end if;
  if coalesce(p_file, '') <> '' and p_file not like v_uid::text || '/%' then raise exception 'bad file'; end if;
  update public.assignments
     set status = 'submitted', submission_url = left(coalesce(p_url, ''), 500),
         submission_note = left(coalesce(p_note, ''), 2000), submission_file = coalesce(p_file, ''),
         submitted_at = now()
   where id = p_assignment and intern_id = v_id and status in ('todo','changes');
  if not found then raise exception 'this task can''t be submitted right now'; end if;
  return public.colony_mark_day(v_id, '');   -- shipping work counts as showing up
end;
$$;

-- Public-safe leaderboard: first name + initial, track, honey, streak.
create or replace function public.colony_leaderboard()
returns table (name text, role text, points int, streak int, is_me boolean)
language plpgsql stable security definer set search_path = ''
as $$
declare v_me uuid := public.my_intern_id();
begin
  if v_me is null and not public.is_admin() then return; end if;
  return query
    select split_part(i.name, ' ', 1) ||
             case when position(' ' in trim(i.name)) > 0
                  then ' ' || left(split_part(trim(i.name), ' ', array_length(string_to_array(trim(i.name), ' '), 1)), 1) || '.'
                  else '' end,
           i.role,
           coalesce((select sum(p.amount) from public.points_log p where p.intern_id = i.id), 0)::int,
           (select s.cur_streak from public.colony_streaks(i.id) s),
           i.id = v_me
      from public.interns i
     where i.status in ('active','completed')
     order by 3 desc, 4 desc
     limit 20;
end;
$$;

-- ---------- Functions Leo calls ----------
-- New invite code for an intern; only its hash is stored. Valid 14 days.
create or replace function public.intern_invite(p_intern uuid)
returns text language plpgsql security definer set search_path = ''
as $$
declare v_raw text := upper(encode(extensions.gen_random_bytes(6), 'hex'));
begin
  if not public.is_admin() then raise exception 'not authorised'; end if;
  update public.interns
     set invite_hash = encode(extensions.digest(v_raw, 'sha256'), 'hex'),
         invite_expires = now() + interval '14 days'
   where id = p_intern and user_id is null;
  if not found then raise exception 'this intern has already joined the Colony'; end if;
  return 'COL-' || substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4) || '-' || substr(v_raw, 9, 4);
end;
$$;

-- Approve (pays the task's honey, +20% if on time) or send back with feedback.
create or replace function public.intern_review(p_assignment uuid, p_decision text, p_feedback text, p_points int)
returns void language plpgsql security definer set search_path = ''
as $$
declare a record;
begin
  if not public.is_admin() then raise exception 'not authorised'; end if;
  select s.*, t.title into a from public.assignments s join public.tasks t on t.id = s.task_id
   where s.id = p_assignment for update of s;
  if not found or a.status <> 'submitted' then raise exception 'only submitted work can be reviewed'; end if;
  if p_decision = 'approved' then
    update public.assignments set status = 'approved', feedback = coalesce(p_feedback, ''),
           awarded = greatest(0, p_points), reviewed_at = now() where id = a.id;
    insert into public.points_log (intern_id, amount, reason, assignment_id)
    values (a.intern_id, greatest(0, p_points), 'Task approved: ' || a.title, a.id);
    if a.due_date is not null and (a.submitted_at at time zone 'Asia/Kolkata')::date <= a.due_date and p_points > 0 then
      insert into public.points_log (intern_id, amount, reason, assignment_id)
      values (a.intern_id, ceil(p_points * 0.2)::int, 'On time: ' || a.title, a.id);
    end if;
  elsif p_decision = 'changes' then
    update public.assignments set status = 'changes', feedback = coalesce(p_feedback, ''), reviewed_at = now()
     where id = a.id;
  else
    raise exception 'unknown decision';
  end if;
end;
$$;

revoke all on function public.colony_claim(text), public.colony_me(), public.colony_checkin(text),
  public.colony_submit(uuid, text, text, text), public.colony_leaderboard(),
  public.intern_invite(uuid), public.intern_review(uuid, text, text, int), public.my_intern_id()
  from public, anon;
grant execute on function public.colony_claim(text), public.colony_me(), public.colony_checkin(text),
  public.colony_submit(uuid, text, text, text), public.colony_leaderboard(),
  public.intern_invite(uuid), public.intern_review(uuid, text, text, int), public.my_intern_id()
  to authenticated;

-- ---------- Storage: resumes (public drop box) and task submissions ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('resumes', 'resumes', false, 5242880, array['application/pdf'])
on conflict (id) do nothing;
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('submissions', 'submissions', false, 20971520, array[
  'application/pdf','image/png','image/jpeg','image/webp','application/zip','application/x-zip-compressed','text/csv',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'])
on conflict (id) do nothing;

create policy "anyone can drop a resume" on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'resumes' and name ~ '^incoming/[0-9a-f-]{36}\.pdf$');
create policy "admin reads resumes" on storage.objects for select to authenticated
  using (bucket_id = 'resumes' and (select public.is_admin()));
create policy "admin removes resumes" on storage.objects for delete to authenticated
  using (bucket_id = 'resumes' and (select public.is_admin()));

create policy "intern uploads own work" on storage.objects for insert to authenticated
  with check (bucket_id = 'submissions'
              and (storage.foldername(name))[1] = (select auth.uid())::text
              and (select public.my_intern_id()) is not null);
create policy "intern or admin reads work" on storage.objects for select to authenticated
  using (bucket_id = 'submissions'
         and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin())));
