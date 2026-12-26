-- The editorial ledger must work on a real Supabase project.
--
-- Migration 20261119120000 hashes each decision with public.digest(), from
-- pgcrypto. A Supabase project installs pgcrypto in the "extensions" schema,
-- so that name does not exist there and EVERY call to
-- record_editorial_decision failed: no decision could be recorded, and
-- therefore nothing could be approved. The test harness installed pgcrypto in
-- "public", which hid it. It was found by running the migrations on the
-- vendor's own database image.
--
-- The fix is PostgreSQL's built-in sha256(), as identity handles and account
-- digests already use. It produces the same bytes as digest(.., 'sha256'), so
-- a chain written by the old function (on a database where it worked) still
-- validates. No row is touched.
--
-- The two read-only checks also gain internal versions without the staff test,
-- so later database code can ask the same question from a trigger or a job.
-- They are granted to nobody; the public functions keep their staff check and
-- now call them, so there is one definition of "eligible" and "intact".

create or replace function app.editorial_quorum_met(p_content_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_current uuid;
  v_high boolean;
  v_required int;
  v_approvers int;
begin
  select current_version_id, is_high_impact into v_current, v_high
  from public.content_items where id = p_content_id;
  if v_current is null then
    return false;
  end if;
  v_required := case when v_high then 2 else 1 end;
  select count(distinct reviewer_id) into v_approvers
  from public.editorial_decisions
  where content_version_id = v_current and decision = 'approve';
  return v_approvers >= v_required;
end;
$$;

create or replace function app.editorial_ledger_intact(p_content_id uuid)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  r record;
  v_prev text := 'GENESIS';
  v_expected text;
begin
  for r in
    select * from public.editorial_decisions
    where content_id = p_content_id
    order by seq asc
  loop
    v_expected := encode(
      pg_catalog.sha256(convert_to(
        v_prev || '|' || r.content_id::text || '|' || r.content_version_id::text || '|' ||
        r.reviewer_id::text || '|' || r.decision::text || '|' || btrim(r.rationale) || '|' ||
        coalesce(r.evidence_ref, '') || '|' || r.publication_eligible::text || '|' || extract(epoch from r.decided_at)::text,
        'UTF8'
      )),
      'hex'
    );
    if v_expected <> r.row_hash then
      return false;
    end if;
    v_prev := r.row_hash;
  end loop;
  return true;
end;
$$;

create or replace function public.editorial_publication_eligible(p_content_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_staff() and app.editorial_quorum_met(p_content_id);
$$;

create or replace function public.editorial_ledger_valid(p_content_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app.is_staff() and app.editorial_ledger_intact(p_content_id);
$$;

create or replace function public.record_editorial_decision(
  p_content_id uuid,
  p_content_version_id uuid,
  p_decision public.editorial_decision,
  p_rationale text,
  p_evidence_ref text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_reviewer uuid := app.current_user_id();
  v_high boolean;
  v_version_content uuid;
  v_prev_id uuid;
  v_prev_hash text;
  v_required int;
  v_approvers int;
  v_eligible boolean := false;
  v_hash text;
  v_now timestamptz := now();
  v_id uuid;
begin
  if v_reviewer is null or not app.is_staff() then
    raise exception 'record_editorial_decision: reviewer is not an authorised staff member';
  end if;

  -- Serialize all decisions for one content item. Without this, two concurrent
  -- reviewers can both read the same "latest" row and chain from it, forking the
  -- hash chain so an honest history fails validation. The lock is transaction-
  -- scoped and keyed on the content, so decisions on different content never wait
  -- on each other.
  perform pg_advisory_xact_lock(hashtext('vshares.editorial_decision'), hashtext(p_content_id::text));

  -- The revision must belong to the content (immutable binding).
  select content_id into v_version_content from public.content_versions where id = p_content_version_id;
  if v_version_content is null or v_version_content <> p_content_id then
    raise exception 'record_editorial_decision: revision does not belong to this content';
  end if;

  select is_high_impact into v_high from public.content_items where id = p_content_id;

  if p_decision = 'approve' then
    -- One account cannot approve the same revision twice.
    if exists (
      select 1 from public.editorial_decisions
      where content_version_id = p_content_version_id and reviewer_id = v_reviewer and decision = 'approve'
    ) then
      raise exception 'record_editorial_decision: this reviewer has already approved this revision';
    end if;
    v_required := case when v_high then 2 else 1 end;
    -- distinct approvers so far, plus this one
    select count(distinct reviewer_id) into v_approvers
    from public.editorial_decisions
    where content_version_id = p_content_version_id and decision = 'approve';
    v_eligible := (v_approvers + 1) >= v_required;
  end if;

  -- Chain: previous row for this content, by monotonic insertion order.
  select id, row_hash into v_prev_id, v_prev_hash
  from public.editorial_decisions
  where content_id = p_content_id
  order by seq desc
  limit 1;

  -- extract(epoch ...) is an absolute instant, so the hash does not depend on
  -- the session's time zone (v_now::text would, and would make an honest ledger
  -- fail validation in any non-UTC session).
  v_hash := encode(
    pg_catalog.sha256(convert_to(
      coalesce(v_prev_hash, 'GENESIS') || '|' || p_content_id::text || '|' || p_content_version_id::text || '|' ||
      v_reviewer::text || '|' || p_decision::text || '|' || btrim(p_rationale) || '|' ||
      coalesce(p_evidence_ref, '') || '|' || v_eligible::text || '|' || extract(epoch from v_now)::text,
      'UTF8'
    )),
    'hex'
  );

  insert into public.editorial_decisions (
    content_id, content_version_id, reviewer_id, decision, rationale, evidence_ref,
    previous_decision_id, publication_eligible, row_hash, decided_at
  )
  values (
    p_content_id, p_content_version_id, v_reviewer, p_decision, p_rationale, p_evidence_ref,
    v_prev_id, v_eligible, v_hash, v_now
  )
  returning id into v_id;

  return v_id;
end;
$$;

revoke all on function app.editorial_quorum_met(uuid) from public, anon, authenticated;
revoke all on function app.editorial_ledger_intact(uuid) from public, anon, authenticated;
revoke execute on function public.editorial_publication_eligible(uuid) from public, anon;
revoke execute on function public.editorial_ledger_valid(uuid) from public, anon;
revoke execute on function public.record_editorial_decision(uuid, uuid, public.editorial_decision, text, text) from public, anon;
grant execute on function public.editorial_publication_eligible(uuid) to authenticated;
grant execute on function public.editorial_ledger_valid(uuid) to authenticated;
grant execute on function public.record_editorial_decision(uuid, uuid, public.editorial_decision, text, text) to authenticated;
