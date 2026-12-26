-- Optional quizzes with source-backed answers.
--
-- Anyone may practise: that path stores nothing at all, so a younger learner
-- or a classroom leaves no trace. Only a registered account, which is for
-- adults, can keep attempts, and those are readable by that account alone.
--
-- Answers never leave the database except as the reply to an answer given.

create type public.question_kind as enum ('single_choice', 'multiple_choice', 'true_false', 'numeric');

create table public.quizzes (
  id uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.content_items (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 8 and 90),
  title text not null check (char_length(btrim(title)) between 5 and 120),
  value_level public.value_level not null,
  difficulty public.content_level not null,
  created_at timestamptz not null default now()
);
create index quizzes_content_idx on public.quizzes (content_id);

create table public.quiz_versions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  version_no integer not null check (version_no > 0),
  -- An open question to think about. Never marked, never sent to us.
  reflection text check (reflection is null or char_length(btrim(reflection)) between 10 and 400),
  is_ai_assisted boolean not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  retired_at timestamptz,
  unique (quiz_id, version_no)
);
create unique index quiz_versions_one_live on public.quiz_versions (quiz_id)
  where approved_at is not null and retired_at is null;

create table public.quiz_questions (
  id uuid primary key default gen_random_uuid(),
  quiz_version_id uuid not null references public.quiz_versions (id) on delete cascade,
  position integer not null check (position between 1 and 20),
  -- The idea being asked about. It keeps its name across versions, so a
  -- reworded question is still a repeat of the same idea.
  concept_key text not null check (concept_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(concept_key) between 2 and 60),
  purpose text not null check (purpose in ('understanding', 'application')),
  kind public.question_kind not null,
  stem text not null check (char_length(btrim(stem)) between 8 and 500),
  options jsonb not null check (jsonb_typeof(options) = 'array'),
  explanation text not null check (char_length(btrim(explanation)) between 20 and 1000),
  source_url text not null check (source_url ~ '^https://' and char_length(source_url) <= 2000),
  source_title text not null check (char_length(btrim(source_title)) between 2 and 200),
  source_passage text not null check (char_length(btrim(source_passage)) between 10 and 1500),
  unique (quiz_version_id, position),
  unique (quiz_version_id, concept_key)
);

create table public.quiz_answer_keys (
  question_id uuid primary key references public.quiz_questions (id) on delete cascade,
  answer jsonb not null
);

create table public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  quiz_version_id uuid not null references public.quiz_versions (id) on delete cascade,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  correct_count integer check (correct_count >= 0),
  question_count integer not null check (question_count > 0),
  -- Whether it is evidence of anything, and if not, why not.
  counted boolean,
  not_counted_reason text,
  check ((finished_at is null) = (counted is null))
);
create index quiz_attempts_user_idx on public.quiz_attempts (user_id, quiz_id, started_at desc);
-- Two taps on "start" are one attempt.
create unique index quiz_attempts_one_open on public.quiz_attempts (user_id, quiz_version_id) where finished_at is null;

create table public.quiz_responses (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.quiz_attempts (id) on delete cascade,
  question_id uuid not null references public.quiz_questions (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  answer jsonb not null,
  is_correct boolean not null,
  -- first: never met this idea before. delayed: at least three days since it
  -- was last answered. repeat: sooner than that, so practice and not evidence.
  evidence text not null check (evidence in ('first', 'delayed', 'repeat')),
  answered_at timestamptz not null default now(),
  unique (attempt_id, question_id)
);
create index quiz_responses_user_idx on public.quiz_responses (user_id, answered_at desc);
create index quiz_responses_question_idx on public.quiz_responses (question_id);

create table public.review_items (
  user_id uuid not null references auth.users (id) on delete cascade,
  quiz_id uuid not null references public.quizzes (id) on delete cascade,
  concept_key text not null,
  box integer not null check (box between 0 and 5),
  due_at timestamptz not null,
  last_answered_at timestamptz not null,
  last_correct boolean not null,
  primary key (user_id, quiz_id, concept_key)
);
create index review_items_due_idx on public.review_items (user_id, due_at);

-- What was asked and marked never changes; a correction is a new version.
create function app.forbid_update() returns trigger
language plpgsql set search_path = '' as $$
begin
  raise exception 'Table %.% cannot be edited; add a new version', tg_table_schema, tg_table_name;
end;
$$;
create trigger quiz_questions_immutable before update on public.quiz_questions
  for each row execute function app.forbid_update();
create trigger quiz_answer_keys_immutable before update on public.quiz_answer_keys
  for each row execute function app.forbid_update();
create trigger quiz_responses_immutable before update on public.quiz_responses
  for each row execute function app.forbid_update();

alter table public.quizzes enable row level security;
alter table public.quiz_versions enable row level security;
alter table public.quiz_questions enable row level security;
alter table public.quiz_answer_keys enable row level security;
alter table public.quiz_attempts enable row level security;
alter table public.quiz_responses enable row level security;
alter table public.review_items enable row level security;

revoke all on public.quizzes, public.quiz_versions, public.quiz_questions, public.quiz_answer_keys,
  public.quiz_attempts, public.quiz_responses, public.review_items from anon, authenticated;
grant select on public.quizzes, public.quiz_versions, public.quiz_questions, public.quiz_answer_keys,
  public.quiz_attempts, public.quiz_responses, public.review_items to authenticated;

create policy quizzes_select_staff on public.quizzes for select to authenticated using (app.is_staff());
create policy quiz_versions_select_staff on public.quiz_versions for select to authenticated using (app.is_staff());
create policy quiz_questions_select_staff on public.quiz_questions for select to authenticated using (app.is_staff());
create policy quiz_answer_keys_select_staff on public.quiz_answer_keys for select to authenticated using (app.is_staff());
-- No staff policy on these three: how somebody did is theirs alone.
create policy quiz_attempts_select_own on public.quiz_attempts for select to authenticated
  using (user_id = app.current_user_id());
create policy quiz_responses_select_own on public.quiz_responses for select to authenticated
  using (user_id = app.current_user_id());
create policy review_items_select_own on public.review_items for select to authenticated
  using (user_id = app.current_user_id());

-- ------------------------------------------------------------- writing --

create function app.answer_fits(p_kind public.question_kind, p_options jsonb, p_answer jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare
  v_ids text[] := array(select o ->> 'id' from jsonb_array_elements(p_options) o);
  v_given text[];
begin
  if p_kind = 'numeric' then
    return jsonb_typeof(p_answer) = 'number';
  end if;
  if jsonb_typeof(p_answer) is distinct from 'array' then
    return false;
  end if;
  v_given := array(select jsonb_array_elements_text(p_answer));
  return cardinality(v_given) > 0
    and v_given <@ v_ids
    and cardinality(v_given) = (select count(distinct g) from unnest(v_given) g)
    and (p_kind = 'multiple_choice' or cardinality(v_given) = 1);
end;
$$;

create function app.answer_is_right(p_kind public.question_kind, p_key jsonb, p_answer jsonb) returns boolean
language sql immutable set search_path = '' as $$
  select case
    when p_kind = 'numeric' then
      abs(p_answer::text::numeric - (p_key ->> 'value')::numeric) <= (p_key ->> 'tolerance')::numeric
    else p_answer @> p_key and p_key @> p_answer
  end;
$$;

create function public.save_quiz_draft(p_content_id uuid, p_quiz jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_quiz public.quizzes;
  v_version uuid;
  v_question uuid;
  v_no integer;
  q jsonb;
  v_position integer := 0;
  v_kind public.question_kind;
begin
  perform app.require_staff('save_quiz_draft');
  if not exists (select 1 from public.content_items where id = p_content_id) then
    raise exception 'save_quiz_draft: unknown card';
  end if;
  if jsonb_array_length(p_quiz -> 'questions') not between 3 and 20 then
    raise exception 'conflict: A quiz needs between 3 and 20 questions.';
  end if;

  insert into public.quizzes (content_id, slug, title, value_level, difficulty)
  values (p_content_id, p_quiz ->> 'slug', p_quiz ->> 'title',
    (p_quiz ->> 'valueLevel')::public.value_level, (p_quiz ->> 'difficulty')::public.content_level)
  on conflict (slug) do nothing;
  select * into v_quiz from public.quizzes where slug = p_quiz ->> 'slug' for update;
  -- Level and difficulty are what make two attempts comparable, so they are fixed.
  if v_quiz.content_id <> p_content_id
     or v_quiz.value_level::text <> p_quiz ->> 'valueLevel' or v_quiz.difficulty::text <> p_quiz ->> 'difficulty' then
    raise exception 'conflict: That quiz name is already used for another card, level or difficulty.';
  end if;

  select coalesce(max(version_no), 0) + 1 into v_no from public.quiz_versions where quiz_id = v_quiz.id;
  insert into public.quiz_versions (quiz_id, version_no, reflection, is_ai_assisted, created_by)
  values (v_quiz.id, v_no, p_quiz ->> 'reflection', (p_quiz ->> 'aiAssisted')::boolean, app.current_user_id())
  returning id into v_version;

  for q in select * from jsonb_array_elements(p_quiz -> 'questions') loop
    v_position := v_position + 1;
    v_kind := (q ->> 'kind')::public.question_kind;
    if v_kind = 'numeric' then
      if jsonb_typeof(q #> '{answer,value}') is distinct from 'number'
         or jsonb_typeof(q #> '{answer,tolerance}') is distinct from 'number' or (q #>> '{answer,tolerance}')::numeric < 0
         or jsonb_array_length(q -> 'options') <> 0 then
        raise exception 'conflict: Question % needs a number and a tolerance, and no options.', v_position;
      end if;
    elsif not app.answer_fits(v_kind, q -> 'options', q -> 'answer')
       or jsonb_array_length(q -> 'options') not between 2 and 6
       or (select count(distinct o ->> 'id') from jsonb_array_elements(q -> 'options') o) <> jsonb_array_length(q -> 'options')
       or exists (select 1 from jsonb_array_elements(q -> 'options') o
                  where coalesce(char_length(btrim(o ->> 'text')), 0) not between 1 and 200) then
      raise exception 'conflict: The answer to question % does not match its options.', v_position;
    end if;
    insert into public.quiz_questions (quiz_version_id, position, concept_key, purpose, kind, stem, options,
      explanation, source_url, source_title, source_passage)
    values (v_version, v_position, q ->> 'concept', q ->> 'purpose', v_kind, q ->> 'stem', q -> 'options',
      q ->> 'explanation', q #>> '{source,url}', q #>> '{source,title}', q #>> '{source,passage}')
    returning id into v_question;
    insert into public.quiz_answer_keys (question_id, answer) values (v_question, q -> 'answer');
  end loop;

  perform app.audit('quiz.drafted', 'quiz_version', v_version::text,
    jsonb_build_object('quiz', v_quiz.slug, 'version', v_no, 'content', p_content_id));
  return v_version;
end;
$$;

create function public.approve_quiz_version(p_version_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v public.quiz_versions;
begin
  perform app.require_staff('approve_quiz_version');
  select * into v from public.quiz_versions where id = p_version_id for update;
  if v.id is null then
    raise exception 'approve_quiz_version: unknown version';
  end if;
  if v.approved_at is not null then
    return;
  end if;
  if v.created_by is not distinct from app.current_user_id() then
    raise exception 'conflict: Someone other than the author has to approve this.';
  end if;
  update public.quiz_versions set retired_at = now()
  where quiz_id = v.quiz_id and approved_at is not null and retired_at is null;
  update public.quiz_versions set approved_at = now(), approved_by = app.current_user_id() where id = p_version_id;
  perform app.audit('quiz.approved', 'quiz_version', p_version_id::text, jsonb_build_object('quiz', v.quiz_id));
end;
$$;

create function public.retire_quiz(p_quiz_id uuid, p_reason text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  perform app.require_staff('retire_quiz');
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'conflict: Say why it is being withdrawn.';
  end if;
  update public.quiz_versions set retired_at = now()
  where quiz_id = p_quiz_id and approved_at is not null and retired_at is null;
  perform app.audit('quiz.retired', 'quiz', p_quiz_id::text, jsonb_build_object('reason', btrim(p_reason)));
end;
$$;

-- ------------------------------------------------------------ learning --

-- A quiz is public when it is approved and its card is published.
create function app.live_quiz_version(p_quiz_id uuid) returns uuid
language sql stable security definer set search_path = '' as $$
  select v.id from public.quiz_versions v
  join public.quizzes q on q.id = v.quiz_id
  join public.content_items c on c.id = q.content_id
  where q.id = p_quiz_id and v.approved_at is not null and v.retired_at is null and c.status = 'published';
$$;

-- Everything needed to ask the questions and nothing that gives an answer away.
create function app.quiz_json(p_version_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'id', q.id, 'slug', q.slug, 'title', q.title, 'valueLevel', q.value_level, 'difficulty', q.difficulty,
    'version', v.version_no, 'reflection', v.reflection, 'aiAssisted', v.is_ai_assisted,
    'questions', (
      select jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'purpose', n.purpose, 'stem', n.stem,
        'options', n.options) order by n.position)
      from public.quiz_questions n where n.quiz_version_id = v.id))
  from public.quiz_versions v join public.quizzes q on q.id = v.quiz_id
  where v.id = p_version_id;
$$;

create function app.marked(p_question_id uuid, p_answer jsonb, p_correct boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('questionId', n.id, 'answer', p_answer, 'correct', p_correct,
    'rightAnswer', case when n.kind = 'numeric' then k.answer -> 'value' else k.answer end,
    'explanation', n.explanation,
    'source', jsonb_build_object('url', n.source_url, 'title', n.source_title, 'passage', n.source_passage))
  from public.quiz_questions n join public.quiz_answer_keys k on k.question_id = n.id
  where n.id = p_question_id;
$$;

create function public.quizzes_for_card(p_content_id uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(app.quiz_json(app.live_quiz_version(q.id)) order by q.value_level, q.slug), '[]'::jsonb)
  from public.quizzes q
  where q.content_id = p_content_id and app.live_quiz_version(q.id) is not null;
$$;

-- Practice. Reads, marks, and keeps nothing.
create function public.check_answer(p_question_id uuid, p_answer jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  v public.quiz_questions;
  v_key jsonb;
begin
  select n.* into v from public.quiz_questions n
  join public.quiz_versions qv on qv.id = n.quiz_version_id
  where n.id = p_question_id and app.live_quiz_version(qv.quiz_id) = qv.id;
  if v.id is null then
    raise exception 'not_found: That question is not available.';
  end if;
  if not app.answer_fits(v.kind, v.options, p_answer) then
    raise exception 'invalid: Choose one of the answers.';
  end if;
  select answer into v_key from public.quiz_answer_keys where question_id = v.id;
  return app.marked(v.id, p_answer, app.answer_is_right(v.kind, v_key, p_answer));
end;
$$;

create function app.require_learner() returns uuid
language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid := app.current_user_id();
begin
  -- Guests are refused as well: we do not know who they are, so we do not
  -- keep a record of how well they are learning.
  if v_user is null or app.is_guest() then
    raise exception 'account: Keeping your results needs an account.';
  end if;
  return v_user;
end;
$$;

create function public.start_quiz_attempt(p_quiz_id uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_learner();
  v_version uuid := app.live_quiz_version(p_quiz_id);
  v_attempt public.quiz_attempts;
begin
  if v_version is null then
    raise exception 'not_found: That quiz is not available.';
  end if;

  insert into public.quiz_attempts (user_id, quiz_id, quiz_version_id, question_count)
  values (v_user, p_quiz_id, v_version, (select count(*) from public.quiz_questions where quiz_version_id = v_version))
  on conflict (user_id, quiz_version_id) where finished_at is null do nothing;

  select * into v_attempt from public.quiz_attempts
  where user_id = v_user and quiz_version_id = v_version and finished_at is null;

  return jsonb_build_object('attemptId', v_attempt.id,
    'answered', coalesce((select jsonb_agg(app.marked(r.question_id, r.answer, r.is_correct))
      from public.quiz_responses r where r.attempt_id = v_attempt.id), '[]'::jsonb));
end;
$$;

create function public.answer_question(p_attempt_id uuid, p_question_id uuid, p_answer jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := app.require_learner();
  v_attempt public.quiz_attempts;
  v public.quiz_questions;
  v_key jsonb;
  v_given public.quiz_responses;
  v_last timestamptz;
  v_right boolean;
begin
  -- The lock makes two taps at once one answer.
  select * into v_attempt from public.quiz_attempts where id = p_attempt_id and user_id = v_user for update;
  select * into v from public.quiz_questions where id = p_question_id and quiz_version_id = v_attempt.quiz_version_id;
  if v_attempt.id is null or v.id is null then
    raise exception 'not_found: That question is not available.';
  end if;

  -- The first answer stands. Sending another returns the first one's result.
  select * into v_given from public.quiz_responses where attempt_id = p_attempt_id and question_id = p_question_id;
  if v_given.id is not null then
    return app.marked(v.id, v_given.answer, v_given.is_correct) || '{"duplicate": true}'::jsonb;
  end if;
  if v_attempt.finished_at is not null then
    raise exception 'conflict: This attempt is finished.';
  end if;
  if not app.answer_fits(v.kind, v.options, p_answer) then
    raise exception 'invalid: Choose one of the answers.';
  end if;

  select answer into v_key from public.quiz_answer_keys where question_id = v.id;
  v_right := app.answer_is_right(v.kind, v_key, p_answer);

  select max(r.answered_at) into v_last
  from public.quiz_responses r
  join public.quiz_questions n on n.id = r.question_id
  join public.quiz_attempts a on a.id = r.attempt_id
  where r.user_id = v_user and a.quiz_id = v_attempt.quiz_id and n.concept_key = v.concept_key;

  insert into public.quiz_responses (attempt_id, question_id, user_id, answer, is_correct, evidence)
  values (p_attempt_id, v.id, v_user, p_answer, v_right,
    case when v_last is null then 'first' when v_last <= now() - interval '3 days' then 'delayed' else 'repeat' end);

  return app.marked(v.id, p_answer, v_right) || '{"duplicate": false}'::jsonb;
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'app.quiz_json(uuid)', 'app.marked(uuid, jsonb, boolean)', 'app.live_quiz_version(uuid)', 'app.require_learner()'
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
  end loop;
  foreach f in array array[
    'public.save_quiz_draft(uuid, jsonb)', 'public.approve_quiz_version(uuid)', 'public.retire_quiz(uuid, text)',
    'public.start_quiz_attempt(uuid)', 'public.answer_question(uuid, uuid, jsonb)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
grant execute on function public.quizzes_for_card(uuid), public.check_answer(uuid, jsonb) to anon, authenticated;
