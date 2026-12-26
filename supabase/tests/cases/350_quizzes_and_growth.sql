-- Quizzes, retakes, spaced review, evidence and adaptation; and that nobody
-- can read anyone else's.
create or replace function pg_temp.q(p_n int, p_purpose text default 'understanding') returns jsonb language sql as $$
  select jsonb_build_object('concept', 'idea-' || p_n, 'purpose', p_purpose, 'kind', 'single_choice', 'stem', 'Which of these is right, number ' || p_n || '?',
    'options', '[{"id":"a","text":"Right"},{"id":"b","text":"Wrong"}]'::jsonb, 'answer', '["a"]'::jsonb,
    'explanation', 'Because the source says so in these words.',
    'source', '{"url":"https://example.com/source","title":"A source","passage":"The passage that supports it."}'::jsonb);
$$;
create or replace function pg_temp.quiz(p_slug text, p_n int, p_app int, p_diff text default 'beginner') returns jsonb language sql as $$
  select jsonb_build_object('slug', p_slug, 'title', 'Quiz ' || p_slug, 'valueLevel', 'explore', 'difficulty', p_diff, 'reflection', null, 'aiAssisted', false,
    'questions', (select jsonb_agg(pg_temp.q(n, case when n > p_n then 'application' else 'understanding' end)) from generate_series(1, p_n + p_app) n));
$$;
-- Takes a quiz through the real functions, right for the first p_right
-- questions.
create or replace function pg_temp.take(p_user uuid, p_quiz uuid, p_right int, p_quick boolean default false) returns jsonb language plpgsql as $$
declare v_attempt uuid; x record; r jsonb;
begin
  perform test.become(p_user);
  v_attempt := (public.start_quiz_attempt(p_quiz) ->> 'attemptId')::uuid;
  for x in select (e ->> 'id')::uuid id, o from jsonb_array_elements((select z -> 'questions' from jsonb_array_elements(
      public.quizzes_for_card((select current_setting('t.card'))::uuid)) z where z ->> 'id' = p_quiz::text)) with ordinality y (e, o) loop
    perform public.answer_question(v_attempt, x.id, case when x.o <= p_right then '["a"]' else '["b"]' end::jsonb);
  end loop;
  perform test.become_owner();
  if not p_quick then update public.quiz_attempts set started_at = started_at - interval '5 minutes' where id = v_attempt; end if;
  perform test.become(p_user);
  r := public.finish_quiz_attempt(v_attempt) || jsonb_build_object('attemptId', v_attempt);
  perform test.become_owner();
  return r;
end; $$;

-- Moves everything one person has done further into the past.
create or replace function pg_temp.age(p_user uuid, p_by interval) returns void language plpgsql as $$
begin
  perform test.become_owner();
  alter table public.quiz_responses disable trigger quiz_responses_immutable;
  update public.quiz_responses set answered_at = answered_at - p_by where user_id = p_user;
  alter table public.quiz_responses enable trigger quiz_responses_immutable;
  update public.quiz_attempts set started_at = started_at - p_by, finished_at = finished_at - p_by where user_id = p_user;
  update public.review_items set due_at = due_at - p_by where user_id = p_user;
  update public.learning_adaptations set created_at = created_at - p_by where user_id = p_user;
end; $$;

do $$
declare
  v_a uuid; v_b uuid; v_one uuid; v_two uuid; v_guest uuid;
  v_cat uuid; v_topic uuid; v_card uuid; v_quiz uuid; v_ver uuid; v_ver2 uuid; v_hard uuid;
  v_attempt uuid; v_question uuid; r jsonb; j jsonb; v_change uuid; n int;
begin
  perform test.reset();
  v_a := test.create_user('qz-a@example.com'); v_b := test.create_user('qz-b@example.com');
  v_one := test.create_user('qz-one@example.com'); v_two := test.create_user('qz-two@example.com');
  v_guest := test.create_user(null, true);
  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_a, 'admin'), (v_a, 'moderator'), (v_b, 'moderator');
  perform test.become(v_a);
  v_cat := public.upsert_category('qz-maths', 'Quiz maths', 'A category that exists only for this test.', 1, false);
  v_topic := public.upsert_topic(v_cat, 'qz-topic', 'Quiz topic', 1);
  v_card := public.create_card('a-quiz-test-card', v_topic, 'https://example.com/quiz', 'Example', 'A card with a quiz on it',
    'A summary of this card that is comfortably longer than forty characters.', array['One thing worth taking away.'],
    'Try the thing it describes today.', 'article', 'beginner', 5, 50, false, null);
  perform set_config('t.card', v_card::text, true);

  -- ------------------------------------------------------------ authoring --
  perform test.become(v_one);
  perform test.refuses(format('select public.save_quiz_draft(%L, %L)', v_card, pg_temp.quiz('a-test-quiz', 5, 3)), 'an ordinary account cannot write a quiz');
  perform test.become(v_a);
  perform test.refuses(format('select public.save_quiz_draft(%L, %L)', v_card, pg_temp.quiz('a-test-quiz', 2, 0)), 'two questions are not a quiz');
  perform test.refuses(format('select public.save_quiz_draft(%L, %L)', v_card, jsonb_set(pg_temp.quiz('a-test-quiz', 5, 3), '{questions,0,answer}', '["z"]')), 'an answer must be one of the options');
  perform test.refuses(format('select public.save_quiz_draft(%L, %L)', v_card, pg_temp.quiz('a-test-quiz', 5, 3) #- '{questions,0,source}'), 'a question with no source is refused');
  perform test.refuses(format('select public.save_quiz_draft(%L, %L)', v_card, jsonb_set(pg_temp.quiz('a-test-quiz', 5, 3), '{questions,0,source,url}', '"http://example.com"')), 'so is a source that is not https');
  v_ver := public.save_quiz_draft(v_card, pg_temp.quiz('a-test-quiz', 5, 3));
  select quiz_id into v_quiz from public.quiz_versions where id = v_ver;
  perform test.refuses(format('select public.approve_quiz_version(%L)', v_ver), 'an author cannot approve their own quiz');
  perform test.refuses(format('update public.quiz_questions set stem = ''Changed after the fact'' where quiz_version_id = %L', v_ver), 'staff cannot edit a question');
  perform test.become_owner();
  perform test.refuses(format('update public.quiz_answer_keys set answer = ''["b"]'' where question_id in (select id from public.quiz_questions where quiz_version_id = %L)', v_ver), 'nobody can edit an answer, only add a version');
  perform test.become(v_b);
  perform public.approve_quiz_version(v_ver);
  perform test.equals(jsonb_array_length(public.quizzes_for_card(v_card)), 0, 'an approved quiz on an unpublished card is still not public');
  perform test.become(v_one);
  perform test.refuses(format('select public.start_quiz_attempt(%L)', v_quiz), 'nor can it be started');
  perform test.become_service();
  perform public.record_link_check(v_card, true);
  perform test.become(v_b);
  perform test.review(v_card);
  perform public.moderate_content(v_card, 'approve');

  -- ------------------------------------------- answers do not leak ------
  perform test.become_anonymous();
  r := public.quizzes_for_card(v_card);
  perform test.equals(jsonb_array_length(r), 1, 'anyone can see the quiz');
  perform test.ok(r::text not like '%Because the source%' and r::text not like '%passage%' and r::text not like '%"answer"%', 'but not its answers, explanations or passages');
  v_question := (r #>> '{0,questions,0,id}')::uuid;
  perform test.ok((public.check_answer(v_question, '["a"]') ->> 'correct')::boolean, 'a right answer is marked right with no account');
  r := public.check_answer(v_question, '["b"]');
  perform test.ok(not (r ->> 'correct')::boolean and r ->> 'explanation' like 'Because%' and r #>> '{source,url}' like 'https://%', 'a wrong one comes back with the explanation and source');
  perform test.refuses(format('select public.check_answer(%L, ''["z"]'')', v_question), 'an answer that is not an option is refused');
  perform test.refuses(format('select public.start_quiz_attempt(%L)', v_quiz), 'a signed-out visitor cannot keep results');
  perform test.refuses('select * from public.quiz_answer_keys', 'nor read the answer keys');
  perform test.become(v_guest);
  perform test.refuses(format('select public.start_quiz_attempt(%L)', v_quiz), 'a guest cannot keep results either');
  perform test.refuses('select public.my_learning_evidence()', 'or have a growth board');
  perform test.become(v_one);
  perform test.equals((select count(*)::int from public.quiz_answer_keys), 0, 'a learner reads no answer keys');
  perform test.equals((select count(*)::int from public.quiz_questions), 0, 'nor the questions table, which holds explanations');
  perform test.become_owner();
  perform test.equals((select count(*)::int from public.quiz_attempts), 0, 'practising stored nothing');

  -- -------------------------------------------- one attempt, duplicates --
  perform test.become(v_one);
  v_attempt := (public.start_quiz_attempt(v_quiz) ->> 'attemptId')::uuid;
  perform test.equals((public.start_quiz_attempt(v_quiz) ->> 'attemptId')::uuid, v_attempt, 'starting twice is one attempt');
  r := public.answer_question(v_attempt, v_question, '["b"]');
  perform test.ok(not (r ->> 'correct')::boolean, 'a wrong answer is recorded');
  r := public.answer_question(v_attempt, v_question, '["a"]');
  perform test.ok((r ->> 'duplicate')::boolean and not (r ->> 'correct')::boolean and r -> 'answer' = '["b"]', 'changing it afterwards does not change the result');
  perform test.equals((select count(*)::int from public.quiz_responses), 1, 'and stores nothing more');
  perform test.equals(jsonb_array_length(public.start_quiz_attempt(v_quiz) -> 'answered'), 1, 'coming back shows what was already answered');
  perform test.refuses(format('select public.finish_quiz_attempt(%L)', v_attempt), 'an unfinished attempt cannot be scored');
  perform test.refuses(format('insert into public.quiz_responses (attempt_id, question_id, user_id, answer, is_correct, evidence) values (%L, %L, %L, ''["a"]'', true, ''first'')', v_attempt, v_question, v_one), 'a result cannot be written directly');
  perform test.refuses(format('update public.quiz_attempts set correct_count = 8 where id = %L', v_attempt), 'nor changed directly');

  -- ----------------------------------------------- other people's results --
  perform test.become(v_two);
  perform test.equals((select count(*)::int from public.quiz_attempts) + (select count(*)::int from public.quiz_responses) + (select count(*)::int from public.review_items), 0, 'another account sees none of it');
  perform test.refuses(format('select public.answer_question(%L, %L, ''["a"]'')', v_attempt, v_question), 'and cannot answer in it');
  perform test.refuses(format('select public.finish_quiz_attempt(%L)', v_attempt), 'or finish it');
  perform test.become(v_a);
  perform test.equals((select count(*)::int from public.quiz_attempts) + (select count(*)::int from public.quiz_responses), 0, 'neither does an administrator');

  -- ------------------------------------- a click-through is not evidence --
  r := pg_temp.take(v_two, v_quiz, 8, true);
  perform test.ok(not (r ->> 'counted')::boolean and r ->> 'notCountedReason' = 'too_fast', 'answering faster than anyone can read does not count');
  perform test.become(v_two);
  perform test.equals(jsonb_array_length(public.my_learning_evidence() -> 'subjects'), 0, 'and shows no subject at all');
  perform test.equals((select count(*)::int from public.review_items), 0, 'or schedules reviews');

  perform test.become(v_one);
  perform test.refuses('delete from public.quiz_attempts', 'an attempt cannot be deleted directly, only by a reset');
end;
$$;

do $$
declare
  v_one uuid; v_b uuid; v_a uuid; v_cat uuid; v_topic uuid; v_card uuid; v_quiz uuid; v_ver uuid; v_hard uuid;
  r jsonb; j jsonb; v_change uuid;
begin
  perform test.reset();
  v_a := test.create_user('gr-a@example.com'); v_b := test.create_user('gr-b@example.com'); v_one := test.create_user('gr-one@example.com');
  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_a, 'admin'), (v_a, 'moderator'), (v_b, 'moderator');
  perform test.become(v_a);
  v_cat := public.upsert_category('gr-maths', 'Growth maths', 'A category that exists only for this test.', 1, false);
  v_topic := public.upsert_topic(v_cat, 'gr-topic', 'Growth topic', 1);
  v_card := public.create_card('a-growth-test-card', v_topic, 'https://example.com/growth', 'Example', 'A card with a quiz on it',
    'A summary of this card that is comfortably longer than forty characters.', array['One thing worth taking away.'],
    'Try the thing it describes today.', 'article', 'beginner', 5, 50, false, null);
  perform set_config('t.card', v_card::text, true);
  v_ver := public.save_quiz_draft(v_card, pg_temp.quiz('a-growth-quiz', 5, 3));
  select quiz_id into v_quiz from public.quiz_versions where id = v_ver;
  perform test.become_service();
  perform public.record_link_check(v_card, true);
  perform test.become(v_b);
  perform public.approve_quiz_version(v_ver);
  perform test.review(v_card);
  perform public.moderate_content(v_card, 'approve');

  -- First, 3 of 8, all in the understanding part.
  r := pg_temp.take(v_one, v_quiz, 3);
  perform test.ok((r ->> 'counted')::boolean and (r ->> 'correct')::int = 3, 'an honest attempt counts');
  perform test.become(v_one);
  j := public.my_learning_evidence();
  perform test.equals(j #> '{subjects,0,understanding}', '{"n": 5, "correct": 3}'::jsonb, 'first answers about ideas are understanding');
  perform test.equals(j #> '{subjects,0,application}', '{"n": 3, "correct": 0}'::jsonb, 'first answers about using them are application');
  perform test.equals(j #> '{subjects,0,retention}', '{"n": 0, "correct": 0}'::jsonb, 'nothing is known yet about memory');
  perform test.equals(jsonb_array_length(j #> '{subjects,0,comparisons}'), 0, 'or improvement');
  perform test.equals((select max(box) from public.review_items where last_correct) * 10 + (select max(box) from public.review_items where not last_correct), 10, 'right answers wait longer than wrong ones');
  perform test.equals(jsonb_array_length(j -> 'dueReviews'), 0, 'and nothing is due yet');

  -- A minute later, everything right: practice, not proof.
  r := pg_temp.take(v_one, v_quiz, 8);
  perform test.become(v_one);
  perform test.equals(public.my_learning_evidence() #> '{subjects,0,understanding}', '{"n": 5, "correct": 3}'::jsonb, 'an immediate retake cannot raise understanding');
  perform test.equals(public.my_learning_evidence() #> '{subjects,0,retention}', '{"n": 0, "correct": 0}'::jsonb, 'or count as remembering');

  -- Forty days pass, then 7 of 8.
  perform pg_temp.age(v_one, '40 days');
  perform test.become(v_one);
  perform test.equals((public.my_learning_evidence() #>> '{dueReviews,0,ideas}')::int, 8, 'by then every idea is due for review');
  r := pg_temp.take(v_one, v_quiz, 7);
  perform test.become(v_one);
  j := public.my_learning_evidence();
  perform test.equals(j #> '{subjects,0,retention}', '{"n": 8, "correct": 7}'::jsonb, 'weeks later it does');
  perform test.equals(j #> '{subjects,0,comparisons,0}', '{"quiz": "Quiz a-growth-quiz", "total": 8, "before": 3, "after": 7}'::jsonb, 'and the same questions show improvement');

  -- ------------------------------------------------------- adaptation --
  perform test.equals((select level::text from public.user_topics where topic_id = v_topic), 'intermediate', 'seven of eight from memory moves the level up');
  select id into v_change from public.learning_adaptations where what = 'level';
  perform test.ok((select rule = 'ready_for_harder' and (evidence ->> 'answers')::int >= 5 from public.learning_adaptations where id = v_change), 'the change says which rule and what evidence');
  perform test.become(v_b);
  perform test.equals((select count(*)::int from public.learning_adaptations), 0, 'nobody else can see it');
  perform test.refuses(format('select public.undo_adaptation(%L)', v_change), 'or undo it');
  perform test.become(v_one);
  perform public.undo_adaptation(v_change);
  perform test.ok((select level = 'beginner' and level_overridden from public.user_topics where topic_id = v_topic), 'undoing it puts the level back, and it stays put');
  perform test.equals((public.export_my_data() #>> '{quiz_attempts,0,correct}')::int, 3, 'the export has every attempt');
  perform test.ok(jsonb_array_length(public.export_my_data() -> 'review_schedule') = 8 and jsonb_array_length(public.export_my_data() -> 'learning_adaptations') >= 1, 'the schedule and what VAI changed');

  -- A correction replaces the quiz without touching what was recorded.
  perform test.become(v_a);
  v_ver := public.save_quiz_draft(v_card, pg_temp.quiz('a-growth-quiz', 5, 3));
  perform test.refuses(format('select public.save_quiz_draft(%L, %L)', v_card, pg_temp.quiz('a-growth-quiz', 5, 3, 'advanced')), 'a quiz cannot quietly become harder');
  perform test.become(v_b);
  perform public.approve_quiz_version(v_ver);
  perform test.become_anonymous();
  perform test.equals((public.quizzes_for_card(v_card) #>> '{0,version}')::int, 2, 'the new version is the live one');
  perform test.become(v_one);
  perform test.equals((select count(*)::int from public.quiz_attempts), 3, 'old attempts are kept');

  -- Personalisation off means no changes.
  update public.preferences set personalisation_enabled = false;
  perform public.reset_learning(v_cat);
  perform test.equals((select count(*)::int from public.quiz_attempts) + (select count(*)::int from public.quiz_responses)
    + (select count(*)::int from public.review_items) + (select count(*)::int from public.learning_adaptations), 0, 'a reset forgets all of it');
  r := pg_temp.take(v_one, v_quiz, 8);
  perform test.become(v_one);
  perform test.equals((select count(*)::int from public.learning_adaptations), 0, 'with personalisation off, VAI changes nothing');

  -- Deleting the account takes the rest.
  perform test.become_owner();
  delete from auth.users where id = v_one;
  perform test.equals((select count(*)::int from public.quiz_attempts) + (select count(*)::int from public.quiz_responses) + (select count(*)::int from public.review_items), 0, 'deleting the account deletes its results');
end;
$$;
