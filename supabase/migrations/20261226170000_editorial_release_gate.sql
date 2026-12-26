-- One release gate for everything the public can read.
--
-- Until now the editorial ledger governed our own originals only. Staff could
-- publish an ordinary card nobody had reviewed, a new version of a live card
-- was public at once, one approval was enough for a quiz on a high-impact
-- card, and embedded media needed only a date. From here:
--
--   * a card goes live only with independent approvals of its exact current
--     version: one, or two different people when it is high impact;
--   * whoever wrote, submitted or produced it is not independent;
--   * new words, a new source or a rise to high impact takes a live card out
--     of public until the approvals exist;
--   * quizzes and level explanations on a high-impact card need two reviewers;
--   * embedded media stays closed until it has a review of its own.
--
-- The rules are triggers, so they hold for every function, job and server key.

-- ------------------------------------------------------- independence --

create function app.is_involved(p_reviewer uuid, p_content_id uuid, p_version_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.content_versions where id = p_version_id and created_by = p_reviewer)
      or exists (select 1 from public.content_items where id = p_content_id and submitted_by = p_reviewer)
      or exists (select 1 from public.first_party_media m join public.producers p on p.id = m.producer_id
                 where m.content_version_id = p_version_id and p.user_id = p_reviewer);
$$;

-- Told at once, rather than recorded and silently not counted.
create function app.guard_decision_independence() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.decision = 'approve' and app.is_involved(new.reviewer_id, new.content_id, new.content_version_id) then
    raise exception 'record_editorial_decision: somebody who did not write or submit this has to approve it';
  end if;
  return new;
end;
$$;
create trigger editorial_decisions_independent before insert on public.editorial_decisions
  for each row execute function app.guard_decision_independence();

-- What stops this version of this card being public, as far as review goes.
-- Decisions made before this migration are held to the same rule.
create function app.editorial_blockers(p_content_id uuid, p_version_id uuid, p_high boolean) returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_out text[] := '{}';
begin
  if (
    select count(distinct d.reviewer_id) from public.editorial_decisions d
    where d.content_version_id = p_version_id and d.decision = 'approve'
      and not app.is_involved(d.reviewer_id, p_content_id, p_version_id)
  ) < (case when p_high then 2 else 1 end) then
    v_out := v_out || 'needs_independent_approval'::text;
  end if;
  -- A reviewer whose latest word on this version is not "approve" objects.
  if exists (
    select 1 from (
      select distinct on (d.reviewer_id) d.decision from public.editorial_decisions d
      where d.content_version_id = p_version_id order by d.reviewer_id, d.seq desc
    ) latest where latest.decision <> 'approve'
  ) then
    v_out := v_out || 'open_objection'::text;
  end if;
  if not app.editorial_ledger_intact(p_content_id) then
    v_out := v_out || 'ledger_broken'::text;
  end if;
  return v_out;
end;
$$;

-- The question staff screens ask. The same answer as the gate's.
create or replace function app.editorial_quorum_met(p_content_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select c.current_version_id is not null
      and cardinality(app.editorial_blockers(c.id, c.current_version_id, c.is_high_impact)) = 0
    from public.content_items c where c.id = p_content_id), false);
$$;

create or replace function app.release_blockers(p_content_id uuid, p_version_id uuid, p_link_checked_at timestamptz)
returns text[]
language plpgsql stable security definer set search_path = '' as $$
declare
  v_media public.first_party_media;
  v_out text[] := '{}';
begin
  if (select emergency_stop from public.release_controls) then
    v_out := v_out || 'emergency_stop'::text;
  end if;
  select * into v_media from public.first_party_media where content_version_id = p_version_id;
  if v_media.id is null then
    return v_out || 'no_media_for_this_revision'::text;
  end if;
  if v_media.revoked_at is not null then
    v_out := v_out || 'media_revoked'::text;
  end if;
  if (v_media.disclosure -> 'rights' ->> 'confirmed') is distinct from 'true' then
    v_out := v_out || 'rights_not_confirmed'::text;
  end if;
  if p_link_checked_at is null then
    v_out := v_out || 'source_link_not_checked'::text;
  end if;
  return v_out || app.editorial_blockers(p_content_id, p_version_id,
    (select is_high_impact from public.content_items where id = p_content_id));
end;
$$;

-- --------------------------------------------------------------- cards --

create function app.guard_card_release() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_blockers text[];
  v_original boolean := new.origin = 'creator'
    or exists (select 1 from public.first_party_media where content_id = new.id);
begin
  -- The subject decides, whatever the card was marked when it was made.
  if tg_op = 'INSERT' or new.primary_topic_id is distinct from old.primary_topic_id then
    new.is_high_impact := new.is_high_impact or coalesce((
      select c.is_high_impact from public.topics t join public.categories c on c.id = t.category_id
      where t.id = new.primary_topic_id), false);
  end if;

  if new.status <> 'published' then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'published' then
    if new.current_version_id is distinct from old.current_version_id
       or new.source_url is distinct from old.source_url
       or (new.is_high_impact and not old.is_high_impact
           and cardinality(app.editorial_blockers(new.id, new.current_version_id, true)) > 0) then
      new.status := 'pending';
      new.published_at := null;
      perform app.audit('card.back_to_review', 'content_item', new.id::text,
        jsonb_build_object('version_id', new.current_version_id));
    end if;
    return new;
  end if;

  v_blockers := app.editorial_blockers(new.id, new.current_version_id, new.is_high_impact);
  if v_original then
    v_blockers := array(select distinct unnest(
      v_blockers || app.release_blockers(new.id, new.current_version_id, new.link_checked_at)));
  end if;
  if cardinality(v_blockers) > 0 then
    raise exception 'release blocked: %', array_to_string(v_blockers, ', ');
  end if;
  return new;
end;
$$;

drop trigger content_items_first_party_gate on public.content_items;
drop function app.guard_first_party_release();
create trigger content_items_release_gate before insert or update on public.content_items
  for each row execute function app.guard_card_release();

-- A subject that becomes high impact takes its cards with it.
create function app.spread_high_impact() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.content_items c set is_high_impact = true
  from public.topics t join public.categories g on g.id = t.category_id
  where c.primary_topic_id = t.id and g.is_high_impact and not c.is_high_impact
    and new.id in (t.id, g.id);
  return null;
end;
$$;
create trigger categories_spread_high_impact after update of is_high_impact on public.categories
  for each row when (new.is_high_impact and not old.is_high_impact) execute function app.spread_high_impact();
create trigger topics_spread_high_impact after update of category_id on public.topics
  for each row when (new.category_id is distinct from old.category_id) execute function app.spread_high_impact();

-- ------------------------------------------- quizzes and explanations --

create table public.learning_approvals (
  id bigint generated always as identity primary key,
  quiz_version_id uuid references public.quiz_versions (id) on delete cascade,
  explanation_id uuid references public.level_explanations (id) on delete cascade,
  reviewer_id uuid references auth.users (id) on delete set null,
  approved_at timestamptz not null default now(),
  check (num_nonnulls(quiz_version_id, explanation_id) = 1),
  unique (quiz_version_id, reviewer_id),
  unique (explanation_id, reviewer_id)
);
comment on table public.learning_approvals is
  'Who approved which exact quiz version or explanation. Written by the approve functions only.';
create index learning_approvals_reviewer_idx on public.learning_approvals (reviewer_id);
alter table public.learning_approvals enable row level security;
revoke all on public.learning_approvals from anon, authenticated;
grant select on public.learning_approvals to authenticated;
create policy learning_approvals_select_staff on public.learning_approvals for select to authenticated
  using (app.is_staff());

insert into public.learning_approvals (quiz_version_id, reviewer_id, approved_at)
  select id, approved_by, approved_at from public.quiz_versions where approved_at is not null;
insert into public.learning_approvals (explanation_id, reviewer_id, approved_at)
  select id, approved_by, approved_at from public.level_explanations where approved_at is not null;

create function app.approvals_needed(p_content_id uuid) returns integer
language sql stable security definer set search_path = '' as $$
  select case when is_high_impact then 2 else 1 end from public.content_items where id = p_content_id;
$$;

-- Both now say whether this approval made it live, or one more is needed.
drop function public.approve_quiz_version(uuid);
create function public.approve_quiz_version(p_version_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v public.quiz_versions;
  v_content uuid;
begin
  perform app.require_staff('approve_quiz_version');
  select * into v from public.quiz_versions where id = p_version_id for update;
  if v.id is null then
    raise exception 'approve_quiz_version: unknown version';
  elsif v.approved_at is not null then
    return true;
  elsif v.created_by is not distinct from app.current_user_id() then
    raise exception 'conflict: Someone other than the author has to approve this.';
  elsif exists (select 1 from public.learning_approvals
                where quiz_version_id = v.id and reviewer_id = app.current_user_id()) then
    raise exception 'conflict: You have already approved this. A second reviewer is needed.';
  end if;
  insert into public.learning_approvals (quiz_version_id, reviewer_id) values (v.id, app.current_user_id());
  select content_id into v_content from public.quizzes where id = v.quiz_id;
  perform app.audit('quiz.approved', 'quiz_version', p_version_id::text, jsonb_build_object('quiz', v.quiz_id));
  if (select count(*) from public.learning_approvals where quiz_version_id = v.id) < app.approvals_needed(v_content) then
    return false;
  end if;
  update public.quiz_versions set retired_at = now()
  where quiz_id = v.quiz_id and approved_at is not null and retired_at is null;
  update public.quiz_versions set approved_at = now(), approved_by = app.current_user_id() where id = v.id;
  return true;
end;
$$;

drop function public.approve_level_explanation(uuid);
create function public.approve_level_explanation(p_id uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v public.level_explanations;
begin
  perform app.require_staff('approve_level_explanation');
  select * into v from public.level_explanations where id = p_id for update;
  if v.id is null then
    raise exception 'approve_level_explanation: unknown explanation';
  elsif v.approved_at is not null then
    return true;
  elsif v.created_by is not distinct from app.current_user_id() then
    raise exception 'conflict: Someone other than the author has to approve this.';
  elsif exists (select 1 from public.learning_approvals
                where explanation_id = v.id and reviewer_id = app.current_user_id()) then
    raise exception 'conflict: You have already approved this. A second reviewer is needed.';
  end if;
  insert into public.learning_approvals (explanation_id, reviewer_id) values (v.id, app.current_user_id());
  perform app.audit('content.explanation_approved', 'level_explanation', p_id::text,
    jsonb_build_object('content', v.content_id, 'level', v.value_level));
  if (select count(*) from public.learning_approvals where explanation_id = v.id) < app.approvals_needed(v.content_id) then
    return false;
  end if;
  update public.level_explanations set retired_at = now()
  where content_version_id = v.content_version_id and value_level = v.value_level
    and approved_at is not null and retired_at is null;
  update public.level_explanations set approved_at = now(), approved_by = app.current_user_id() where id = v.id;
  return true;
end;
$$;

-- One approval stops being enough the moment the card becomes high impact.
create function app.recheck_learning_approvals() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.quiz_versions v set approved_at = null, approved_by = null
  from public.quizzes q
  where q.id = v.quiz_id and q.content_id = new.id and v.approved_at is not null and v.retired_at is null
    and (select count(*) from public.learning_approvals a where a.quiz_version_id = v.id) < 2;
  update public.level_explanations e set approved_at = null, approved_by = null
  where e.content_id = new.id and e.approved_at is not null and e.retired_at is null
    and (select count(*) from public.learning_approvals a where a.explanation_id = e.id) < 2;
  return null;
end;
$$;
create trigger content_items_recheck_learning after update of is_high_impact on public.content_items
  for each row when (new.is_high_impact and not old.is_high_impact) execute function app.recheck_learning_approvals();

-- An age label is a judgement about somebody else's words too.
create function app.guard_level_independence() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.set_by is not null and app.is_involved(new.set_by, new.content_id, new.content_version_id) then
    raise exception 'conflict: Someone other than the author has to judge who this suits.';
  end if;
  return new;
end;
$$;
create trigger content_value_levels_independent before insert or update of value_level, set_by on public.content_value_levels
  for each row execute function app.guard_level_independence();

-- ------------------------------------------------------ embedded media --

create function app.guard_embedded_media() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'content_media: embedded media cannot be published until it has an editorial review of its own';
end;
$$;
create trigger content_media_closed before insert or update on public.content_media
  for each row when (new.status = 'published') execute function app.guard_embedded_media();

-- ------------------------------------------------ what is there already --

update public.content_items c set is_high_impact = true
from public.topics t join public.categories g on g.id = t.category_id
where c.primary_topic_id = t.id and g.is_high_impact and not c.is_high_impact;

-- Anything live without the approvals above goes back to review.
update public.content_items c set status = 'pending', published_at = null
where c.status = 'published'
  and cardinality(app.editorial_blockers(c.id, c.current_version_id, c.is_high_impact)) > 0;
update public.content_media set status = 'pending' where status = 'published';

do $$
declare f text;
begin
  foreach f in array array[
    'app.is_involved(uuid, uuid, uuid)', 'app.guard_decision_independence()', 'app.editorial_blockers(uuid, uuid, boolean)',
    'app.editorial_quorum_met(uuid)', 'app.release_blockers(uuid, uuid, timestamptz)', 'app.guard_card_release()',
    'app.spread_high_impact()', 'app.approvals_needed(uuid)', 'app.recheck_learning_approvals()',
    'app.guard_level_independence()', 'app.guard_embedded_media()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.approve_quiz_version(uuid)', 'public.approve_level_explanation(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
