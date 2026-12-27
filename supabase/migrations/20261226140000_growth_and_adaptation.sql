-- What somebody has shown they know, and what VAI changes because of it.
--
-- Evidence is counted here from recorded answers; the Value Score itself is
-- worked out from these counts in src/modules/learning/score.ts. Time spent,
-- streaks, visits and likes appear nowhere in this file.

create table public.learning_adaptations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  topic_id uuid not null references public.topics (id) on delete cascade,
  what text not null check (what in ('level', 'review_pace')),
  from_value text not null,
  to_value text not null,
  -- Which rule fired, and the counts that made it fire.
  rule text not null check (rule in ('ready_for_harder', 'needs_simpler', 'forgetting', 'remembering', 'steady_memory')),
  evidence jsonb not null,
  created_at timestamptz not null default now(),
  undone_at timestamptz
);
create index learning_adaptations_user_idx on public.learning_adaptations (user_id, topic_id, created_at desc);

alter table public.learning_adaptations enable row level security;
revoke all on public.learning_adaptations from anon, authenticated;
grant select on public.learning_adaptations to authenticated;
create policy learning_adaptations_select_own on public.learning_adaptations for select to authenticated
  using (user_id = app.current_user_id());

-- Answers that count as evidence: a finished attempt that was not a click-through,
-- and not a question whose answer was shown in the last three days.
create view app.scored_responses with (security_invoker = true) as
select r.user_id, r.is_correct, r.evidence, r.answered_at, n.purpose, n.concept_key,
  a.quiz_id, a.quiz_version_id, q.difficulty, c.primary_topic_id as topic_id, t.category_id
from public.quiz_responses r
join public.quiz_attempts a on a.id = r.attempt_id and a.counted
join public.quiz_questions n on n.id = r.question_id
join public.quizzes q on q.id = a.quiz_id
join public.content_items c on c.id = q.content_id
join public.topics t on t.id = c.primary_topic_id
where r.evidence <> 'repeat';
revoke all on app.scored_responses from public;

-- The review pace in force for a topic: 0.7, 1 or 1.3 times the usual gap.
create function app.review_pace(p_user uuid, p_topic uuid) returns numeric
language sql stable security definer set search_path = '' as $$
  select coalesce((
    select to_value::numeric from public.learning_adaptations
    where user_id = p_user and topic_id = p_topic and what = 'review_pace' and undone_at is null
    order by created_at desc limit 1), 1);
$$;

create function app.adapt(p_user uuid, p_topic uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_levels constant text[] := array['beginner', 'intermediate', 'advanced'];
  v_level text;
  v_overridden boolean;
  v_since timestamptz;
  v_n integer;
  v_right integer;
  v_later integer;
  v_later_right integer;
  v_pace numeric;
  v_new numeric;
  v_to text;
  v_rule text;
begin
  -- Switching personalisation off switches this off.
  if not coalesce((select personalisation_enabled from public.preferences where user_id = p_user), false) then
    return;
  end if;

  select count(*), count(*) filter (where is_correct) into v_later, v_later_right from (
    select is_correct from app.scored_responses
    where user_id = p_user and topic_id = p_topic and evidence = 'delayed'
    order by answered_at desc limit 10) s;

  -- 1. How soon to come back to things.
  if v_later >= 5 then
    v_pace := app.review_pace(p_user, p_topic);
    v_new := case when v_later_right * 100 < 60 * v_later then 0.7
                  when v_later_right * 100 >= 90 * v_later then 1.3 else 1 end;
    if v_new <> v_pace then
      insert into public.learning_adaptations (user_id, topic_id, what, from_value, to_value, rule, evidence)
      values (p_user, p_topic, 'review_pace', v_pace::text, v_new::text,
        case v_new when 0.7 then 'forgetting' when 1.3 then 'remembering' else 'steady_memory' end,
        jsonb_build_object('laterAnswers', v_later, 'laterCorrect', v_later_right));
    end if;
  end if;

  -- 2. How hard the next thing should be. A level somebody chose is left alone.
  select level::text, level_overridden into v_level, v_overridden
  from public.user_topics where user_id = p_user and topic_id = p_topic;
  v_level := coalesce(v_level, 'beginner');
  if coalesce(v_overridden, false) then
    return;
  end if;

  -- Only answers since the last change, so one good day is not counted twice.
  select coalesce(max(created_at), '-infinity') into v_since from public.learning_adaptations
  where user_id = p_user and topic_id = p_topic and what = 'level';
  select count(*), count(*) filter (where is_correct) into v_n, v_right from (
    select is_correct from app.scored_responses
    where user_id = p_user and topic_id = p_topic and difficulty::text = v_level and answered_at > v_since
    order by answered_at desc limit 10) s;
  if v_n < 5 then
    return;
  end if;

  if v_right * 100 >= 80 * v_n and v_level <> 'advanced' and not (v_later >= 5 and v_later_right * 100 < 60 * v_later) then
    v_to := v_levels[array_position(v_levels, v_level) + 1];
    v_rule := 'ready_for_harder';
  elsif v_right * 100 < 50 * v_n and v_level <> 'beginner' then
    v_to := v_levels[array_position(v_levels, v_level) - 1];
    v_rule := 'needs_simpler';
  else
    return;
  end if;

  insert into public.user_topics (user_id, topic_id, declared, affinity, level)
  values (p_user, p_topic, false, 0.200, v_to::public.content_level)
  on conflict (user_id, topic_id) do update set level = excluded.level;
  insert into public.learning_adaptations (user_id, topic_id, what, from_value, to_value, rule, evidence)
  values (p_user, p_topic, 'level', v_level, v_to, v_rule,
    jsonb_build_object('answers', v_n, 'correct', v_right, 'laterAnswers', v_later, 'laterCorrect', v_later_right));
end;
$$;

create function public.finish_quiz_attempt(p_attempt_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_learner();
  v public.quiz_attempts;
  v_topic uuid;
  v_answered integer;
  v_right integer;
  v_counted boolean;
  v_days constant integer[] := array[1, 3, 7, 14, 30, 60];
  v_pace numeric;
  v_box integer;
  v_due timestamptz;
  r record;
begin
  select * into v from public.quiz_attempts where id = p_attempt_id and user_id = v_user for update;
  if v.id is null then
    raise exception 'not_found: That attempt is not available.';
  end if;

  if v.finished_at is null then
    select count(*), count(*) filter (where is_correct) into v_answered, v_right
    from public.quiz_responses where attempt_id = v.id;
    if v_answered < v.question_count then
      raise exception 'conflict: There are still questions to answer.';
    end if;

    -- Nobody reads a question and answers it in under two seconds.
    v_counted := now() - v.started_at >= v.question_count * interval '2 seconds';
    update public.quiz_attempts
    set finished_at = now(), correct_count = v_right, counted = v_counted,
        not_counted_reason = case when v_counted then null else 'too_fast' end
    where id = v.id returning * into v;

    if v_counted then
      select c.primary_topic_id into v_topic from public.quizzes q
      join public.content_items c on c.id = q.content_id where q.id = v.quiz_id;
      perform app.adapt(v_user, v_topic);
      v_pace := app.review_pace(v_user, v_topic);

      for r in select n.concept_key, p.is_correct, p.answered_at from public.quiz_responses p
               join public.quiz_questions n on n.id = p.question_id where p.attempt_id = v.id loop
        select box, due_at into v_box, v_due from public.review_items
        where user_id = v_user and quiz_id = v.quiz_id and concept_key = r.concept_key;
        if not r.is_correct then
          v_box := 0;
        elsif v_box is null then
          v_box := 1;
        elsif v_due <= now() then
          v_box := least(v_box + 1, 5);
        else
          -- Right again before it was due: good practice, but not yet memory.
          continue;
        end if;
        insert into public.review_items (user_id, quiz_id, concept_key, box, due_at, last_answered_at, last_correct)
        values (v_user, v.quiz_id, r.concept_key, v_box,
          now() + interval '1 day' * case when v_box = 0 then 1 else greatest(3, round(v_days[v_box + 1] * v_pace)) end,
          r.answered_at, r.is_correct)
        on conflict (user_id, quiz_id, concept_key) do update
        set box = excluded.box, due_at = excluded.due_at,
            last_answered_at = excluded.last_answered_at, last_correct = excluded.last_correct;
      end loop;
    end if;
  end if;

  return jsonb_build_object('correct', v.correct_count, 'total', v.question_count, 'counted', v.counted,
    'notCountedReason', v.not_counted_reason,
    'nextReviewAt', (select min(due_at) from public.review_items where user_id = v_user and quiz_id = v.quiz_id));
end;
$$;

-- Counts per subject. Percentages, minimums and the score are worked out by
-- the application, so the rule can be read, tested and shown in one place.
create function public.my_learning_evidence() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := app.require_learner();
begin
  return jsonb_build_object(
    'subjects', coalesce((
      select jsonb_agg(s order by s ->> 'name') from (
        select jsonb_build_object('id', c.id, 'slug', c.slug, 'name', c.name,
          'understanding', (select jsonb_build_object('n', count(*), 'correct', count(*) filter (where is_correct)) from (
            select is_correct from app.scored_responses x where x.user_id = v_user and x.category_id = c.id
              and x.evidence = 'first' and x.purpose = 'understanding' order by answered_at desc limit 20) u),
          'retention', (select jsonb_build_object('n', count(*), 'correct', count(*) filter (where is_correct)) from (
            select is_correct from app.scored_responses x where x.user_id = v_user and x.category_id = c.id
              and x.evidence = 'delayed' order by answered_at desc limit 20) u),
          'application', (select jsonb_build_object('n', count(*), 'correct', count(*) filter (where is_correct)) from (
            select is_correct from app.scored_responses x where x.user_id = v_user and x.category_id = c.id
              and x.evidence = 'first' and x.purpose = 'application' order by answered_at desc limit 20) u),
          -- The same questions, first time and latest, at least three days apart.
          'comparisons', coalesce((
            select jsonb_agg(jsonb_build_object('quiz', q.title, 'total', f.question_count,
              'before', f.correct_count, 'after', l.correct_count))
            from (select distinct on (a.quiz_version_id) a.* from public.quiz_attempts a
                  where a.user_id = v_user and a.counted order by a.quiz_version_id, a.finished_at) f
            join (select distinct on (a.quiz_version_id) a.* from public.quiz_attempts a
                  where a.user_id = v_user and a.counted order by a.quiz_version_id, a.finished_at desc) l
              on l.quiz_version_id = f.quiz_version_id and l.started_at >= f.finished_at + interval '3 days'
            join public.quizzes q on q.id = f.quiz_id
            join public.content_items i on i.id = q.content_id
            join public.topics t on t.id = i.primary_topic_id
            where t.category_id = c.id), '[]'::jsonb)) as s
        from public.categories c
        where exists (select 1 from app.scored_responses x where x.user_id = v_user and x.category_id = c.id)
      ) all_subjects), '[]'::jsonb),
    'dueReviews', coalesce((
      select jsonb_agg(d) from (
        select jsonb_build_object('quizId', q.id, 'title', q.title, 'cardSlug', c.slug, 'ideas', count(*)) as d
        from public.review_items r join public.quizzes q on q.id = r.quiz_id join public.content_items c on c.id = q.content_id
        where r.user_id = v_user and r.due_at <= now() and app.live_quiz_version(q.id) is not null
        group by q.id, q.title, c.slug order by min(r.due_at) limit 20) due), '[]'::jsonb),
    'changes', coalesce((
      select jsonb_agg(d) from (
        select jsonb_build_object('id', a.id, 'topic', t.name, 'what', a.what, 'from', a.from_value, 'to', a.to_value,
          'rule', a.rule, 'evidence', a.evidence, 'at', a.created_at, 'undone', a.undone_at is not null) as d
        from public.learning_adaptations a join public.topics t on t.id = a.topic_id
        where a.user_id = v_user order by a.created_at desc limit 20) recent), '[]'::jsonb));
end;
$$;

-- Puts a change back. A level put back by hand counts as chosen, so VAI
-- does not simply make the same change again.
create function public.undo_adaptation(p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_learner();
  v public.learning_adaptations;
begin
  select * into v from public.learning_adaptations where id = p_id and user_id = v_user for update;
  if v.id is null then
    raise exception 'not_found: That change is not available.';
  end if;
  if v.undone_at is not null then
    return;
  end if;
  update public.learning_adaptations set undone_at = now() where id = p_id;
  if v.what = 'level' then
    update public.user_topics set level = v.from_value::public.content_level, level_overridden = true
    where user_id = v_user and topic_id = v.topic_id;
  end if;
end;
$$;

-- Forgets one subject, or everything. Nothing is kept behind it.
create function public.reset_learning(p_category_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_learner();
  v_topics uuid[] := array(select id from public.topics where p_category_id is null or category_id = p_category_id);
  v_quizzes uuid[] := array(select q.id from public.quizzes q join public.content_items c on c.id = q.content_id
                            where c.primary_topic_id = any (v_topics));
begin
  delete from public.review_items where user_id = v_user and quiz_id = any (v_quizzes);
  delete from public.quiz_attempts where user_id = v_user and quiz_id = any (v_quizzes);
  update public.user_topics t set level = 'beginner', level_overridden = false
  where t.user_id = v_user and t.topic_id = any (v_topics)
    and exists (select 1 from public.learning_adaptations a
                where a.user_id = v_user and a.topic_id = t.topic_id and a.what = 'level');
  delete from public.learning_adaptations where user_id = v_user and topic_id = any (v_topics);
end;
$$;

do $$
declare f text;
begin
  foreach f in array array['app.adapt(uuid, uuid)', 'app.review_pace(uuid, uuid)'] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array['public.finish_quiz_attempt(uuid)', 'public.my_learning_evidence()',
    'public.undo_adaptation(uuid)', 'public.reset_learning(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- The export carries everything above, in full.
CREATE OR REPLACE FUNCTION public.export_my_data()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_user uuid := app.current_user_id();
  v_export jsonb;
begin
  if v_user is null then
    raise exception 'export_my_data: no session';
  end if;

  select jsonb_build_object(
    'format', 'vshares.export.v1',
    'exported_at', now(),
    'account', (
      select jsonb_build_object(
        'id', u.id, 'email', u.email, 'is_guest', u.is_anonymous, 'created_at', u.created_at
      )
      from auth.users u where u.id = v_user
    ),
    'profile', (
      select to_jsonb(p) - 'user_id' from public.profiles p where p.user_id = v_user
    ),
    'milestones', (
      select to_jsonb(m) - 'user_id' from public.learner_milestones m where m.user_id = v_user
    ),
    'preferences', (
      select to_jsonb(pr) - 'user_id' from public.preferences pr where pr.user_id = v_user
    ),
    'consent_history', coalesce((
      select jsonb_agg(jsonb_build_object(
        'kind', c.kind, 'granted', c.granted, 'occurred_at', c.occurred_at
      ) order by c.occurred_at)
      from public.consent_events c where c.user_id = v_user
    ), '[]'::jsonb),
    'roles', coalesce((
      select jsonb_agg(r.role order by r.role)
      from public.user_roles r where r.user_id = v_user
    ), '[]'::jsonb),
    'topics', coalesce((
      select jsonb_agg(jsonb_build_object(
        'topic', t.name, 'declared', ut.declared, 'affinity', ut.affinity, 'level', ut.level
      ) order by t.name)
      from public.user_topics ut
      join public.topics t on t.id = ut.topic_id
      where ut.user_id = v_user
    ), '[]'::jsonb),
    'quiz_attempts', coalesce((
      select jsonb_agg(jsonb_build_object(
        'quiz', q.title, 'version', v.version_no, 'started_at', a.started_at, 'finished_at', a.finished_at,
        'correct', a.correct_count, 'questions', a.question_count, 'counted', a.counted,
        'answers', (
          select jsonb_agg(jsonb_build_object('question', n.stem, 'answer', r.answer, 'correct', r.is_correct,
            'evidence', r.evidence, 'answered_at', r.answered_at) order by r.answered_at)
          from public.quiz_responses r join public.quiz_questions n on n.id = r.question_id
          where r.attempt_id = a.id)
      ) order by a.started_at)
      from public.quiz_attempts a
      join public.quizzes q on q.id = a.quiz_id
      join public.quiz_versions v on v.id = a.quiz_version_id
      where a.user_id = v_user
    ), '[]'::jsonb),
    'review_schedule', coalesce((
      select jsonb_agg(jsonb_build_object('quiz', q.title, 'idea', r.concept_key, 'due_at', r.due_at,
        'last_answered_at', r.last_answered_at, 'last_correct', r.last_correct) order by r.due_at)
      from public.review_items r join public.quizzes q on q.id = r.quiz_id where r.user_id = v_user
    ), '[]'::jsonb),
    'learning_adaptations', coalesce((
      select jsonb_agg(to_jsonb(d) - 'user_id' order by d.created_at)
      from public.learning_adaptations d where d.user_id = v_user
    ), '[]'::jsonb),
    'interactions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'card', ci.content_id, 'slug', c.slug,
        'impressions', ci.impressions, 'opened_at', ci.opened_at,
        'completed_at', ci.completed_at, 'saved_at', ci.saved_at,
        'liked_at', ci.liked_at, 'skipped_at', ci.skipped_at,
        'feedback', ci.feedback, 'completed_minutes', ci.completed_minutes
      ) order by ci.created_at)
      from public.content_interactions ci
      join public.content_items c on c.id = ci.content_id
      where ci.user_id = v_user
    ), '[]'::jsonb),
    'sessions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'started_at', s.started_at, 'ended_at', s.ended_at, 'size', s.size
      ) order by s.started_at)
      from public.feed_sessions s where s.user_id = v_user
    ), '[]'::jsonb),
    'recommendations', coalesce((
      select jsonb_agg(jsonb_build_object(
        'card', r.content_id, 'surface', r.surface, 'position', r.position,
        'score', r.score, 'components', r.components, 'shown_at', r.shown_at
      ) order by r.shown_at)
      from public.recommendations r where r.user_id = v_user
    ), '[]'::jsonb),
    'submissions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'slug', c.slug, 'status', c.status, 'source_url', c.source_url,
        'created_at', c.created_at, 'rejection_reason', c.rejection_reason,
        'title', v.title, 'summary', v.summary
      ) order by c.created_at)
      from public.content_items c
      left join public.content_versions v on v.id = c.current_version_id
      where c.submitted_by = v_user
    ), '[]'::jsonb),
    'reports', coalesce((
      select jsonb_agg(jsonb_build_object(
        'card', rp.content_id, 'reason', rp.reason, 'note', rp.note,
        'status', rp.status, 'created_at', rp.created_at
      ) order by rp.created_at)
      from public.content_reports rp where rp.reporter_id = v_user
    ), '[]'::jsonb),
    'analytics_events', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', e.name, 'occurred_at', e.occurred_at, 'value', e.value
      ) order by e.occurred_at)
      from public.analytics_events e where e.user_id = v_user
    ), '[]'::jsonb),
    'session_reviews', coalesce((
      select jsonb_agg(jsonb_build_object(
        'session_id', sr.session_id, 'useful', sr.useful, 'rating', sr.rating,
        'rating_scale', sr.rating_scale, 'preferred_format', sr.preferred_format,
        'note', sr.note, 'content_count', sr.content_count,
        'engaged_count', sr.engaged_count, 'created_at', sr.created_at
      ) order by sr.created_at)
      from public.session_reviews sr where sr.user_id = v_user
    ), '[]'::jsonb),
    'format_preferences', coalesce((
      select jsonb_agg(jsonb_build_object(
        'format', fa.format, 'affinity', fa.affinity, 'observations', fa.observations
      ) order by fa.format)
      from public.user_format_affinity fa where fa.user_id = v_user
    ), '[]'::jsonb),
    'account_merges', coalesce((
      select jsonb_agg(jsonb_build_object('created_at', m.created_at))
      from public.account_merges m where m.target_user_id = v_user
    ), '[]'::jsonb)
  )
  into v_export;

  return v_export;
end;
$function$;
