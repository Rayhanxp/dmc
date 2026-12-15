-- 016: review_remittance re-checks the institution's balance at approve time.
--
-- Until now the cap (amount ≤ Available − Pending) was only checked when the institution SUBMITTED. Every later
-- money-reducing action (void, expense) already keeps pending submissions covered, so in practice the balance stays
-- sufficient — but approval is the moment money leaves, so it now checks again, inside the same lock as everything
-- else that moves money for that institution (defence in depth; also protects against any future path that forgets).
--
-- Rule at approval: amount ≤ Available − (pending of OTHER submissions)
--   where Available = collections + other income − expenses − approved remittances (migration 005 _financials).
-- Lock order is the same as submit_remittance / void_* / record_expense: institution row first, then the entry row,
-- so concurrent calls serialise instead of deadlocking.
-- Rejecting is unchanged (no balance check). Signature, grants and audit entries are unchanged.

create or replace function review_remittance(p_id uuid, p_approve boolean, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_sub remittance_submissions%rowtype;
  v_inst uuid;
  v_f record;
  v_free numeric;
begin
  if not is_super_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  select institution_id into v_inst from remittance_submissions where id = p_id;  -- institution_id is immutable (entry_guard)
  if not found then raise exception 'submission_not_found'; end if;
  perform _lock_institution(v_inst);
  select * into v_sub from remittance_submissions where id = p_id for update;
  if v_sub.status <> 'pending' then raise exception 'not_pending'; end if;
  if not p_approve and length(trim(coalesce(p_note, ''))) < 3 then raise exception 'note_required'; end if;
  if p_approve then
    select * into v_f from _financials(v_inst);
    v_free := v_f.available - (v_f.pending_remittance - v_sub.amount);
    if v_sub.amount > v_free then
      raise exception 'insufficient_balance_at_approval'
        using detail = format('amount %s, free %s', v_sub.amount, greatest(v_free, 0)),
              hint = 'Reject the submission with a reason, or wait until the institution''s balance covers it.';
    end if;
  end if;
  update remittance_submissions
     set status = case when p_approve then 'approved'::remittance_status else 'rejected'::remittance_status end,
         reviewed_by = auth.uid(), reviewed_at = now(), review_note = nullif(trim(coalesce(p_note, '')), '')
   where id = p_id;
  if p_approve then
    insert into remittance_approvals (submission_id, institution_id, amount, approved_by)
    values (v_sub.id, v_sub.institution_id, v_sub.amount, auth.uid());
  end if;
  insert into audit_logs (actor_id, institution_id, action, entity, entity_id, details)
  values (auth.uid(), v_sub.institution_id, case when p_approve then 'approve_remittance' else 'reject_remittance' end,
          'remittance', p_id::text, jsonb_build_object('amount', v_sub.amount, 'note', nullif(trim(coalesce(p_note, '')), '')));
end $$;

-- create or replace keeps the existing grants; restated so this file is self-describing.
revoke all on function review_remittance(uuid, boolean, text) from public, anon;
grant execute on function review_remittance(uuid, boolean, text) to authenticated;

-- The review panel shows the same number the approval checks, so a green "within balance" never turns into a
-- refused approval. Migration 015 is applied and is not edited: its function is replaced here with one extra column,
-- free_at_approval = Available − pending of OTHER submissions of that institution. (The return type changes, so
-- drop + create, as 011 did for submit_remittance.) Still security invoker + stable: RLS applies, read-only.
drop function if exists remittance_review_info(uuid);
create function remittance_review_info(p_id uuid)
returns table (available numeric, received_total numeric, reference_uses int, submitter_name text, free_at_approval numeric)
language sql stable security invoker set search_path = public as $$
  select
    coalesce(f.available, 0)::numeric(14,2),
    (select coalesce(sum(r.amount), 0)::numeric(14,2) from remittance_submissions r where r.status = 'approved'),
    case when s.reference is null then 0 else (
      select count(*)::int from remittance_submissions o
      where o.institution_id = s.institution_id and o.id <> s.id and o.reference is not null
        and lower(regexp_replace(o.reference, '\s', '', 'g')) = lower(regexp_replace(s.reference, '\s', '', 'g'))) end,
    p.full_name,
    (coalesce(f.available, 0) - (coalesce(f.pending_remittance, 0) - case when s.status = 'pending' then s.amount else 0 end))::numeric(14,2)
  from remittance_submissions s
  left join v_institution_financials f on f.institution_id = s.institution_id
  left join profiles p on p.id = s.submitted_by
  where s.id = p_id;
$$;
revoke all on function remittance_review_info(uuid) from public, anon;
grant execute on function remittance_review_info(uuid) to authenticated;
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant execute on function remittance_review_info(uuid) to service_role;
  end if;
end $$;
