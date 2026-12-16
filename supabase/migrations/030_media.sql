-- 030: photos and logos (PR 5.6-media). Student photos, institution logos, user profile pictures.
--
-- Where the files live: ONE private Storage bucket, `media` (never public; no public URLs). Paths:
--   students/<institution id>/<student id>/<uuid>.webp|jpg   + <uuid>-t.webp|jpg  (96 px thumbnail for lists)
--   logos/<institution id>/<uuid>.webp|jpg                   + <uuid>-pdf.png     (128 px PNG for receipts; pdf-lib has no WebP)
--   avatars/<user id>/<uuid>.webp|jpg                        + <uuid>-t.webp|jpg
-- One bucket so a page signs all of its images in ONE Storage call (≤ 6 queries per page). The bucket refuses files over
-- 150 KB and anything but WebP / JPEG / PNG (Storage checks the declared type; the app re-checks the bytes).
--
-- Who may do what (storage.objects policies, below):
--   student photos : read = that institution's admin + Super Admin (view only); add/remove = that institution's admin only
--   logos          : read, add, remove = Super Admin + that institution's admin
--   avatars        : read, add, remove = the user only
-- Nobody may overwrite a file (no UPDATE policy): a new photo is always a new file name, so a stale signed URL can never
-- show someone else's picture. anon has no policy at all.
--
-- The database keeps only the path (never the image, never base64). The path columns are written ONLY by the functions
-- below (SECURITY DEFINER, access checked, audited): students / institutions / profiles have no UPDATE policy for clients.
-- A function checks that the new files really exist in the bucket and sit under the right folder, swaps the path under a
-- row lock (two uploads at once: the later one wins, the earlier one's files come back as "old"), and returns the old
-- paths; the server then deletes those files through the Storage API (SQL may not delete Storage objects directly).
-- Files left behind by a crash between the two steps: scripts/media-cleanup.mjs (dry run first).
--
-- Also replaced (new column only, bodies unchanged): student_list (+ photo_thumb_path) and institution_view (+ logo_path).
--
-- Run after 029. Nothing here needs to run alone. Safe to run again. No applied migration is edited.

-- ───────────────────────── 1. columns ─────────────────────────
alter table students add column if not exists photo_path text, add column if not exists photo_thumb_path text;
alter table institutions add column if not exists logo_path text, add column if not exists logo_pdf_path text;
alter table profiles add column if not exists avatar_path text, add column if not exists avatar_thumb_path text;

-- ───────────────────────── 2. bucket ─────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 153600, array['image/webp', 'image/jpeg', 'image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ───────────────────────── 3. storage policies ─────────────────────────
-- Folder parts: storage.foldername('students/I/S/f.webp') = {students, I, S}. Ids are compared as text (a malformed
-- path is simply "no", never a cast error). File names are fixed shapes, so nothing else can be stored.
create or replace function _media_name_ok(p_name text) returns boolean
language sql immutable set search_path = public as $$
  select p_name ~ '^students/[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}(-t)?\.(webp|jpg)$'
      or p_name ~ '^logos/[0-9a-f-]{36}/[0-9a-f-]{36}(\.(webp|jpg)|-pdf\.png)$'
      or p_name ~ '^avatars/[0-9a-f-]{36}/[0-9a-f-]{36}(-t)?\.(webp|jpg)$';
$$;
grant execute on function _media_name_ok(text) to authenticated;

-- May the signed-in user READ this object?
create or replace function _media_can_read(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select case (storage.foldername(p_name))[1]
    when 'students' then coalesce(is_super_admin() or (storage.foldername(p_name))[2] = my_institution_id()::text, false)
    when 'logos'    then coalesce(is_super_admin() or (storage.foldername(p_name))[2] = my_institution_id()::text, false)
    when 'avatars'  then (storage.foldername(p_name))[2] = auth.uid()::text
    else false end;
$$;
-- May the signed-in user ADD or REMOVE this object? (Student photos: never the Super Admin.)
create or replace function _media_can_write(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select _media_name_ok(p_name) and case (storage.foldername(p_name))[1]
    when 'students' then coalesce((storage.foldername(p_name))[2] = my_institution_id()::text
                           and exists (select 1 from students s where s.id::text = (storage.foldername(p_name))[3]
                                         and s.institution_id = my_institution_id()), false)
    when 'logos'    then coalesce(is_super_admin() or (storage.foldername(p_name))[2] = my_institution_id()::text, false)
    when 'avatars'  then (storage.foldername(p_name))[2] = auth.uid()::text
                         and exists (select 1 from profiles p where p.id = auth.uid() and p.is_active)
    else false end;
$$;
revoke all on function _media_can_read(text), _media_can_write(text) from public, anon;
grant execute on function _media_can_read(text), _media_can_write(text) to authenticated;

drop policy if exists media_select on storage.objects;
drop policy if exists media_insert on storage.objects;
drop policy if exists media_delete on storage.objects;
create policy media_select on storage.objects for select to authenticated
  using (bucket_id = 'media' and public._media_can_read(name));
create policy media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public._media_can_write(name));
create policy media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public._media_can_write(name));

-- ───────────────────────── 4. audited setters ─────────────────────────
create or replace function _media_exists(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from storage.objects o where o.bucket_id = 'media' and o.name = p_name);
$$;
revoke all on function _media_exists(text) from public, anon, authenticated;

create or replace function _media_audit(p_inst uuid, p_action text, p_entity text, p_id text) returns void
language sql security definer set search_path = public as $$
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), p_inst, p_action, p_entity, p_id, null);
$$;
revoke all on function _media_audit(uuid, text, text, text) from public, anon, authenticated;

-- Student photo: that institution's admin only. Returns the old paths (null when there was none) for the server to delete.
create or replace function set_student_photo(p_student uuid, p_path text, p_thumb text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); s students%rowtype; v_dir text;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from students where id = p_student and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  v_dir := 'students/' || v_inst || '/' || p_student || '/';
  if p_path is null or p_thumb is null or left(p_path, length(v_dir)) <> v_dir or left(p_thumb, length(v_dir)) <> v_dir
     or not _media_name_ok(p_path) or not _media_name_ok(p_thumb) or p_path like '%-t.%' or p_thumb not like '%-t.%'
  then raise exception 'invalid_path'; end if;
  if not _media_exists(p_path) or not _media_exists(p_thumb) then raise exception 'file_missing'; end if;
  update students set photo_path = p_path, photo_thumb_path = p_thumb where id = p_student;
  perform _media_audit(v_inst, case when s.photo_path is null then 'student_photo_set' else 'student_photo_replace' end,
    'student', p_student::text);
  return jsonb_build_object('old', to_jsonb(array_remove(array[s.photo_path, s.photo_thumb_path], null)));
end $$;

create or replace function clear_student_photo(p_student uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_inst uuid := my_institution_id(); s students%rowtype;
begin
  if v_inst is null then raise exception 'forbidden' using errcode = '42501'; end if;
  select * into s from students where id = p_student and institution_id = v_inst for update;
  if not found then raise exception 'not_found'; end if;
  if s.photo_path is null then raise exception 'no_photo'; end if;
  update students set photo_path = null, photo_thumb_path = null where id = p_student;
  perform _media_audit(v_inst, 'student_photo_remove', 'student', p_student::text);
  return jsonb_build_object('old', to_jsonb(array_remove(array[s.photo_path, s.photo_thumb_path], null)));
end $$;

-- Institution logo: the Super Admin or that institution's admin.
create or replace function set_institution_logo(p_inst uuid, p_path text, p_pdf text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i institutions%rowtype; v_dir text;
begin
  if p_inst is null or not coalesce(is_super_admin() or p_inst = my_institution_id(), false) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  select * into i from institutions where id = p_inst for update;
  if not found then raise exception 'not_found'; end if;
  v_dir := 'logos/' || p_inst || '/';
  if p_path is null or p_pdf is null or left(p_path, length(v_dir)) <> v_dir or left(p_pdf, length(v_dir)) <> v_dir
     or not _media_name_ok(p_path) or not _media_name_ok(p_pdf) or p_path like '%-pdf.png' or p_pdf not like '%-pdf.png'
  then raise exception 'invalid_path'; end if;
  if not _media_exists(p_path) or not _media_exists(p_pdf) then raise exception 'file_missing'; end if;
  update institutions set logo_path = p_path, logo_pdf_path = p_pdf where id = p_inst;
  perform _media_audit(p_inst, case when i.logo_path is null then 'institution_logo_set' else 'institution_logo_replace' end,
    'institution', p_inst::text);
  return jsonb_build_object('old', to_jsonb(array_remove(array[i.logo_path, i.logo_pdf_path], null)));
end $$;

create or replace function clear_institution_logo(p_inst uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i institutions%rowtype;
begin
  if p_inst is null or not coalesce(is_super_admin() or p_inst = my_institution_id(), false) then
    raise exception 'forbidden' using errcode = '42501'; end if;
  select * into i from institutions where id = p_inst for update;
  if not found then raise exception 'not_found'; end if;
  if i.logo_path is null then raise exception 'no_photo'; end if;
  update institutions set logo_path = null, logo_pdf_path = null where id = p_inst;
  perform _media_audit(p_inst, 'institution_logo_remove', 'institution', p_inst::text);
  return jsonb_build_object('old', to_jsonb(array_remove(array[i.logo_path, i.logo_pdf_path], null)));
end $$;

-- Profile picture: the signed-in user's own (any active user).
create or replace function set_my_avatar(p_path text, p_thumb text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype; v_dir text;
begin
  select * into p from profiles where id = auth.uid() and is_active for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  v_dir := 'avatars/' || p.id || '/';
  if p_path is null or p_thumb is null or left(p_path, length(v_dir)) <> v_dir or left(p_thumb, length(v_dir)) <> v_dir
     or not _media_name_ok(p_path) or not _media_name_ok(p_thumb) or p_path like '%-t.%' or p_thumb not like '%-t.%'
  then raise exception 'invalid_path'; end if;
  if not _media_exists(p_path) or not _media_exists(p_thumb) then raise exception 'file_missing'; end if;
  update profiles set avatar_path = p_path, avatar_thumb_path = p_thumb where id = p.id;
  perform _media_audit(my_institution_id(), case when p.avatar_path is null then 'avatar_set' else 'avatar_replace' end,
    'profile', p.id::text);
  return jsonb_build_object('old', to_jsonb(array_remove(array[p.avatar_path, p.avatar_thumb_path], null)));
end $$;

create or replace function clear_my_avatar() returns jsonb
language plpgsql security definer set search_path = public as $$
declare p profiles%rowtype;
begin
  select * into p from profiles where id = auth.uid() and is_active for update;
  if not found then raise exception 'forbidden' using errcode = '42501'; end if;
  if p.avatar_path is null then raise exception 'no_photo'; end if;
  update profiles set avatar_path = null, avatar_thumb_path = null where id = p.id;
  perform _media_audit(my_institution_id(), 'avatar_remove', 'profile', p.id::text);
  return jsonb_build_object('old', to_jsonb(array_remove(array[p.avatar_path, p.avatar_thumb_path], null)));
end $$;

revoke all on function set_student_photo(uuid, text, text), clear_student_photo(uuid),
  set_institution_logo(uuid, text, text), clear_institution_logo(uuid), set_my_avatar(text, text), clear_my_avatar()
  from public, anon;
grant execute on function set_student_photo(uuid, text, text), clear_student_photo(uuid),
  set_institution_logo(uuid, text, text), clear_institution_logo(uuid), set_my_avatar(text, text), clear_my_avatar()
  to authenticated;

-- ───────────────────────── 5. reads gain the paths ─────────────────────────
-- student_list (022b): same body, one more column (the 96 px thumbnail path) for the list avatar.
drop function if exists student_list(uuid, text, student_status, text, int, int, uuid, boolean);
drop function if exists _student_list_sql(uuid, text, student_status, text, uuid, boolean);
create function _student_list_sql(p_class uuid, p_section text, p_status student_status, p_q text, p_inst uuid, p_dues_only boolean)
returns text language sql immutable set search_path = public as $$
  select 'with f as (
    select s.*, c.sort_order as c_order, c.name as c_name, count(*) over () as total
      from students s left join classes c on c.id = s.class_id
     where true'
    || case when p_inst is not null then ' and s.institution_id = $1' else '' end
    || case when p_class is not null then ' and s.class_id = $2' else '' end
    || case when p_section is not null then ' and s.section = $3' else '' end
    || case when p_status is not null then ' and s.status = $4' else '' end
    || case when nullif(trim(coalesce(p_q, '')), '') is not null then
         ' and (s.full_name ilike $5 or s.student_code ilike $5'
         || case when length(regexp_replace(p_q, '\D', '', 'g')) >= 4 then ' or s.guardian_phone like $6' else '' end || ')'
       else '' end
    || case when coalesce(p_dues_only, false) then '
       and exists (select 1 from fee_obligations o where o.institution_id = s.institution_id and o.student_id = s.id
                    and o.amount_due > coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                                     + coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0))'
       else '' end
    || '
     order by c.sort_order nulls last, c.name, s.section nulls last, s.roll nulls last, s.full_name, s.id
     limit $7 offset $8)
  select f.id, f.student_code, f.full_name, f.class_id, f.section, f.roll, f.guardian_name, f.guardian_phone, f.status,
         coalesce(d.outstanding, 0)::numeric(14,2), coalesce(d.items, 0)::int, d.oldest, lp.paid_at, f.total, f.photo_thumb_path
    from f
    left join lateral (
      select sum(b.out) filter (where b.out > 0) as outstanding, count(*) filter (where b.out > 0) as items,
             min(b.period) filter (where b.out > 0) as oldest
        from (select o.period, o.amount_due
                     - coalesce((select sum(a.amount) from payment_allocations a join payments p on p.id = a.payment_id
                                  and p.status = ''confirmed'' where a.obligation_id = o.id), 0)
                     - coalesce((select sum(w.amount) from fee_waivers w where w.obligation_id = o.id), 0) as out
                from fee_obligations o where o.institution_id = f.institution_id and o.student_id = f.id) b) d on true
    left join lateral (select max(p.paid_at) as paid_at from payments p
                        where p.institution_id = f.institution_id and p.student_id = f.id and p.status = ''confirmed'') lp on true
   order by f.c_order nulls last, f.c_name, f.section nulls last, f.roll nulls last, f.full_name, f.id';
$$;

create function student_list(
  p_class uuid default null, p_section text default null, p_status student_status default null, p_q text default null,
  p_limit int default 50, p_offset int default 0, p_inst uuid default null, p_dues_only boolean default false
) returns table (id uuid, student_code text, full_name text, class_id uuid, section text, roll int, guardian_name text,
                 guardian_phone text, status student_status, outstanding numeric, due_items int, oldest_due date,
                 last_paid_at timestamptz, total bigint, photo_thumb_path text)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_q text := nullif(trim(coalesce(p_q, '')), '');
  v_like text := '%' || replace(replace(replace(v_q, '\', '\\'), '%', '\%'), '_', '\_') || '%';
  v_phone text := '%' || regexp_replace(coalesce(p_q, ''), '\D', '', 'g') || '%';
begin
  return query execute _student_list_sql(p_class, nullif(trim(p_section), ''), p_status, v_q, p_inst, p_dues_only)
    using p_inst, p_class, nullif(trim(p_section), ''), p_status, v_like, v_phone,
          least(greatest(coalesce(p_limit, 50), 1), 100), greatest(coalesce(p_offset, 0), 0);
end $$;

revoke all on function student_list(uuid, text, student_status, text, int, int, uuid, boolean),
  _student_list_sql(uuid, text, student_status, text, uuid, boolean) from public, anon;
grant execute on function student_list(uuid, text, student_status, text, int, int, uuid, boolean),
  _student_list_sql(uuid, text, student_status, text, uuid, boolean) to authenticated;

-- institution_view (027): same body, plus the logo path in 'profile' (the Super Admin's institution header).
create or replace function institution_view(p_inst uuid) returns jsonb
language sql stable security invoker set search_path = public as $$
  with d as (
    select (now() at time zone 'Asia/Dhaka')::date as today,
           date_trunc('year', now() at time zone 'Asia/Dhaka')::date as year_start,
           date_trunc('month', now() at time zone 'Asia/Dhaka')::date as this_month
  ),
  i as (select * from institutions where id = p_inst),
  ov as materialized (select student_overview(p_inst) as o from i),
  mo as materialized (select r.month, r.collections, r.expenses, r.hq_expenses from i, d,
          report_monthly(d.year_start, (d.year_start + interval '11 months')::date, p_inst) r
          where r.month is not null)
  select jsonb_build_object(
    'profile', jsonb_build_object('id', i.id, 'name', i.name, 'name_bn', i.name_bn, 'code', i.code, 'address', i.address,
      'phone', i.phone, 'eiin', i.eiin, 'board_college_code', i.board_college_code, 'established_year', i.established_year,
      'status', i.status, 'status_reason', i.status_reason, 'created_at', i.created_at, 'logo_path', i.logo_path),
    'today', d.today,
    'classes', (select count(*) from classes c where c.institution_id = i.id and c.archived_at is null),
    'admins', coalesce((select jsonb_agg(p.full_name order by p.full_name) from institution_admins ia
      join profiles p on p.id = ia.user_id and p.is_active where ia.institution_id = i.id), '[]'),
    'stats', (select jsonb_build_object(
        'students_total', coalesce((select sum(v::int) from jsonb_each_text(ov.o -> 'counts') x(k, v)), 0),
        'students_active', coalesce((ov.o -> 'counts' ->> 'active')::int, 0),
        'outstanding', (ov.o ->> 'total_due')::numeric, 'owing', (ov.o ->> 'students_with_due')::int,
        'month_collection', coalesce((select collections from mo where mo.month = d.this_month), 0)) from ov),
    'year', (select jsonb_build_object('collections', t.collections, 'payments_count', t.payments_count, 'other_income', t.other_income,
        'expenses', t.expenses, 'hq_expenses', t.hq_expenses, 'approved', t.approved_remittance, 'new_students', t.new_students)
      from institution_period_totals(d.year_start, d.today, i.id) t),
    'finance', (select jsonb_build_object('available', f.available, 'pending', f.pending_remittance,
        'received', f.approved_remittance, 'hq_expenses', f.hq_expenses, 'owner_net', f.owner_net)
      from v_institution_financials f where f.institution_id = i.id),
    'pending_count', (select count(*) from remittance_submissions r where r.institution_id = i.id and r.status = 'pending'),
    'months', (select jsonb_agg(jsonb_build_object('month', to_char(mo.month, 'YYYY-MM'),
        'collections', mo.collections, 'expenses', mo.expenses, 'hq_expenses', mo.hq_expenses,
        'approved', coalesce(mr.approved, 0)) order by mo.month)
      from mo left join v_monthly_remittance mr on mr.institution_id = i.id and mr.month = mo.month)
  )
  from i cross join d;
$$;
revoke all on function institution_view(uuid) from public, anon;
grant execute on function institution_view(uuid) to authenticated;
