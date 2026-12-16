-- 022c: one page of a student's payments with what each paid for (profile "Payment history" → "For" column).
-- Read-only, security invoker (RLS decides). Run after 022b. Rollback: drop function student_payments(uuid, int, int);

-- One page of a student's payments (newest first) with what each paid for ("Oct–Dec 2026 · Monthly Tuition"), so the
-- profile's history needs no nested REST embed. RLS decides (security invoker). p_limit ≤ 50.
create function student_payments(p_id uuid, p_limit int default 10, p_offset int default 0) returns jsonb
language sql stable security invoker set search_path = public as $$
  with s as (select id, institution_id from students where id = p_id),
  pg as (
    select p.id, p.receipt_no, p.amount, p.method, p.paid_at, p.status, p.void_reason
      from s join payments p on p.institution_id = s.institution_id and p.student_id = s.id
     order by p.paid_at desc, p.id limit least(greatest(coalesce(p_limit, 10), 1), 50) offset greatest(coalesce(p_offset, 0), 0))
  select jsonb_build_object(
    'total', (select count(*) from s join payments p on p.institution_id = s.institution_id and p.student_id = s.id),
    'rows', coalesce((select jsonb_agg(jsonb_build_object('id', pg.id, 'receipt', pg.receipt_no, 'amount', pg.amount, 'method', pg.method,
        'paid_at', pg.paid_at, 'status', pg.status, 'void_reason', pg.void_reason, 'items', it.items) order by pg.paid_at desc, pg.id)
      from pg left join lateral (
        select coalesce(jsonb_agg(jsonb_build_object('name', g.name, 'name_bn', g.name_bn, 'frequency', g.frequency,
                 'first', g.first, 'last', g.last, 'count', g.n) order by g.first, g.name), '[]') as items
          from (select ft.name, ft.name_bn, ft.frequency, min(o.period) as first, max(o.period) as last, count(*) as n
                  from payment_allocations a join fee_obligations o on o.id = a.obligation_id
                  join fee_assignments fa on fa.id = o.assignment_id join fee_types ft on ft.id = fa.fee_type_id
                 where a.payment_id = pg.id group by ft.name, ft.name_bn, ft.frequency) g) it on true), '[]'));
$$;

revoke all on function student_payments(uuid, int, int) from public, anon;
grant execute on function student_payments(uuid, int, int) to authenticated;
