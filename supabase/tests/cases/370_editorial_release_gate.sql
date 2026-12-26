-- Everything public has been reviewed: independently, in its exact version, and
-- by two people when it is high impact. Whoever asks, and however.
do $$
declare
  v_author uuid; v_a uuid; v_b uuid; v_admin uuid; v_user uuid;
  v_low uuid; v_high uuid; v_topic uuid; v_money uuid; v_topic2 uuid;
  v_card uuid; v_hi uuid; v_v1 uuid; v_v2 uuid; v_quiz uuid; v_quiz2 uuid; v_exp uuid;
  v_summary constant text := 'A summary of this card that is comfortably longer than forty characters.';
  v_publish text;
  v_questions jsonb;
begin
  perform test.reset();
  v_author := test.create_user('gate-author@example.com'); v_a := test.create_user('gate-a@example.com');
  v_b := test.create_user('gate-b@example.com'); v_admin := test.create_user('gate-admin@example.com');
  v_user := test.create_user('gate-user@example.com');
  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_author, 'moderator'), (v_a, 'moderator'), (v_b, 'moderator'),
    (v_admin, 'admin'), (v_admin, 'moderator');
  perform test.become(v_admin);
  v_low := public.upsert_category('gate-low', 'Gate low', 'An ordinary subject for this test.', 1, false);
  v_high := public.upsert_category('gate-high', 'Gate high', 'A high-impact subject for this test.', 2, true);
  v_topic := public.upsert_topic(v_low, 'gate-topic', 'A topic', 1);
  v_topic2 := public.upsert_topic(v_low, 'gate-moving', 'A moving topic', 2);
  v_money := public.upsert_topic(v_high, 'gate-money', 'A money topic', 1);

  -- ------------------------------------------------ an ordinary card --
  perform test.become(v_author);
  v_card := public.create_card('gate-ordinary-card', v_topic, 'https://example.com/gate-1', 'Example', 'An ordinary card here',
    v_summary, array['One thing worth taking away.'], 'Try the thing it describes today.');
  perform test.become_service();
  perform public.record_link_check(v_card, true);
  select current_version_id into v_v1 from public.content_items where id = v_card;
  v_publish := format('select public.moderate_content(%L, ''approve'')', v_card);

  perform test.become(v_admin);
  perform test.refuses(v_publish, 'an administrator cannot publish a card nobody has reviewed');
  perform test.become_service();
  perform test.refuses(format('update public.content_items set status = ''published'', reviewed_at = now(), published_at = now() where id = %L', v_card),
    'nor can the server key, directly');
  perform test.refuses(format('insert into public.content_items (slug, primary_topic_id, status, source_url, link_checked_at, reviewed_at, published_at)
    values (''gate-smuggled-card'', %L, ''published'', ''https://example.com/x'', now(), now(), now())', v_topic), 'nor can a card arrive already published');
  perform test.become(v_author);
  perform test.refuses(format('select public.record_editorial_decision(%L, %L, ''approve'', ''My own work is fine.'')', v_card, v_v1),
    'an author cannot approve their own version');

  perform test.become(v_a);
  perform public.record_editorial_decision(v_card, v_v1, 'approve', 'Read it against its source.');
  perform test.become(v_b);
  perform public.record_editorial_decision(v_card, v_v1, 'request_revision', 'The takeaway is not in the source.');
  perform test.refuses(v_publish, 'an open objection holds it back');
  perform public.record_editorial_decision(v_card, v_v1, 'approve', 'Found it on a second read.');
  perform public.moderate_content(v_card, 'approve');
  perform test.become_anonymous();
  perform test.equals((select count(*)::int from public.content_items where id = v_card), 1, 'a reviewed card is public');

  -- ------------------------------------------------ the exact version --
  perform test.become(v_a);
  v_v2 := public.add_card_version(v_card, 'An ordinary card, reworded', v_summary, array['Something nobody has reviewed.'],
    'Try the thing it describes today.', 'Example', null);
  perform test.become_anonymous();
  perform test.equals((select count(*)::int from public.content_items where id = v_card), 0, 'new words leave the public until they are reviewed');
  perform test.become(v_b);
  perform test.ok(not public.editorial_publication_eligible(v_card), 'the approvals of the old words do not carry over');
  perform test.refuses(v_publish, 'and it cannot simply be put back');
  perform test.become(v_a);
  perform test.refuses(format('select public.record_editorial_decision(%L, %L, ''approve'', ''My own edit is fine.'')', v_card, v_v2),
    'whoever edited it cannot approve the edit');
  perform test.become(v_b);
  perform public.record_editorial_decision(v_card, v_v2, 'approve', 'The new words are right too.');
  perform public.moderate_content(v_card, 'approve');
  perform test.become_service();
  update public.content_items set source_url = 'https://example.com/elsewhere' where id = v_card;
  perform test.equals((select status::text from public.content_items where id = v_card), 'pending', 'a changed source goes back to review');
  update public.content_items set source_url = 'https://example.com/gate-1' where id = v_card;
  perform test.become(v_b);
  perform public.moderate_content(v_card, 'approve');

  -- ---------------------------------- quizzes and explanations on it --
  v_questions := (select jsonb_agg(jsonb_build_object('concept', 'idea-' || i, 'purpose', 'understanding', 'kind', 'true_false',
      'stem', 'Is this statement number ' || i || ' true?', 'options', '[{"id":"t","text":"True"},{"id":"f","text":"False"}]'::jsonb,
      'answer', '["t"]'::jsonb, 'explanation', 'Because the source says so in plain words.',
      'source', jsonb_build_object('url', 'https://example.com/gate-1', 'title', 'Example', 'passage', 'A passage that supports it.')))
    from generate_series(1, 3) i);
  perform test.become(v_author);
  v_quiz := public.save_quiz_draft(v_card, jsonb_build_object('slug', 'gate-quiz-one', 'title', 'A quiz for the gate',
    'valueLevel', 'master', 'difficulty', 'beginner', 'reflection', null, 'aiAssisted', false, 'questions', v_questions));
  perform test.become(v_a);
  perform test.equals(public.approve_quiz_version(v_quiz), true, 'one independent approval is enough on an ordinary card');
  v_exp := public.add_level_explanation(v_v2, 'master', 'An explanation long enough for the forty character floor.', false);
  perform test.become(v_b);
  perform test.equals(public.approve_level_explanation(v_exp), true, 'and for an explanation');

  -- ------------------------------------- when it becomes high impact --
  perform test.become(v_admin);
  perform public.upsert_topic(v_high, 'gate-topic', 'A topic', 1, v_topic);
  perform test.become_service();
  perform test.ok((select is_high_impact and status = 'pending' from public.content_items where id = v_card),
    'moving a topic into a high-impact subject takes its once-reviewed cards back to review');
  perform test.ok((select approved_at is null from public.quiz_versions where id = v_quiz)
    and (select approved_at is null from public.level_explanations where id = v_exp), 'with their quizzes and explanations');
  perform test.become(v_admin);
  perform public.record_editorial_decision(v_card, v_v2, 'approve', 'A second independent look.');
  perform public.moderate_content(v_card, 'approve');
  perform test.equals(jsonb_array_length(public.quizzes_for_card(v_card)), 0, 'the quiz stays hidden after the card returns');
  perform test.become(v_a);
  perform test.refuses(format('select public.approve_quiz_version(%L)', v_quiz), 'the first reviewer cannot be the second');
  perform test.become(v_b);
  perform test.equals(public.approve_quiz_version(v_quiz), true, 'a second person makes it live again');
  perform test.equals(jsonb_array_length(public.quizzes_for_card(v_card)), 1, 'and it is back');

  -- ----------------------------------------- high impact from the start --
  perform test.become(v_author);
  v_hi := public.create_card('gate-money-card', v_money, 'https://example.com/gate-2', 'Example', 'A high-impact card here',
    v_summary, array['One thing worth taking away.'], 'Try the thing it describes today.');
  perform test.become_service();
  perform public.record_link_check(v_hi, true);
  select current_version_id into v_v1 from public.content_items where id = v_hi;
  v_publish := format('select public.moderate_content(%L, ''approve'')', v_hi);
  perform test.become(v_a);
  perform public.record_editorial_decision(v_hi, v_v1, 'approve', 'Read it against its source.');
  perform test.refuses(v_publish, 'one reviewer is not enough for high impact');
  perform test.become(v_b);
  perform public.record_editorial_decision(v_hi, v_v1, 'approve', 'Read it as well, separately.');
  perform public.moderate_content(v_hi, 'approve');
  perform test.become(v_author);
  v_quiz2 := public.save_quiz_draft(v_hi, jsonb_build_object('slug', 'gate-quiz-two', 'title', 'Another quiz for the gate',
    'valueLevel', 'master', 'difficulty', 'beginner', 'reflection', null, 'aiAssisted', false, 'questions', v_questions));
  perform test.become(v_a);
  perform test.equals(public.approve_quiz_version(v_quiz2), false, 'the first approval says one more is needed');
  perform test.equals(jsonb_array_length(public.quizzes_for_card(v_hi)), 0, 'and nothing is public yet');

  -- A whole subject reclassified.
  perform test.become(v_author);
  v_card := public.create_card('gate-moving-card', v_topic2, 'https://example.com/gate-3', 'Example', 'A card whose subject changes',
    v_summary, array['One thing worth taking away.'], 'Try the thing it describes today.');
  perform test.become_service();
  perform public.record_link_check(v_card, true);
  perform test.become(v_a);
  perform public.record_editorial_decision(v_card, (select current_version_id from public.content_items where id = v_card), 'approve', 'Read it against its source.');
  perform public.moderate_content(v_card, 'approve');
  perform test.become(v_admin);
  perform public.upsert_category('gate-low', 'Gate low', 'An ordinary subject for this test.', 1, true, v_low);
  perform test.equals((select status::text from public.content_items where id = v_card), 'pending', 'marking a subject high impact reaches its cards');

  -- ------------------------------------------------ the approval record --
  perform test.ok((select count(*) from public.learning_approvals) >= 4, 'staff can see who approved what');
  perform test.refuses(format('insert into public.learning_approvals (quiz_version_id, reviewer_id) values (%L, %L)', v_quiz2, v_b),
    'but nobody can write an approval by hand');
  perform test.become(v_user);
  perform test.equals((select count(*)::int from public.learning_approvals), 0, 'an ordinary account sees none of it');
end;
$$;
