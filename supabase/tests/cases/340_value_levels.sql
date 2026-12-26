-- Subjects, age labels and explanations: who may write them, that an author
-- cannot approve their own, and that the public sees only what is live.
do $$
declare
  v_a uuid; v_b uuid; v_user uuid; v_cat uuid; v_topic uuid; v_card uuid; v_ver uuid; v_exp uuid; v_exp2 uuid;
begin
  perform test.reset();
  v_a := test.create_user('vl-a@example.com'); v_b := test.create_user('vl-b@example.com'); v_user := test.create_user('vl-u@example.com');
  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_a, 'admin'), (v_a, 'moderator'), (v_b, 'moderator');
  perform test.become(v_a);
  v_cat := public.upsert_category('vl-maths', 'Maths test', 'A category that exists only for this test.', 1, false);
  v_topic := public.upsert_topic(v_cat, 'vl-topic', 'A topic', 1);
  v_card := public.create_card('a-levels-test-card', v_topic, 'https://example.com/levels', 'Example', 'A card about levels here',
    'A summary of this card that is comfortably longer than forty characters.', array['One thing worth taking away.'],
    'Try the thing it describes today.', 'article', 'advanced', 5, 50, false, null);
  select current_version_id into v_ver from public.content_items where id = v_card;

  perform test.become(v_user);
  perform test.refuses(format('select public.set_value_level(%L, ''explore'', ''Short words and one idea.'')', v_ver), 'an ordinary account cannot label a card for children');
  perform test.refuses(format('insert into public.content_value_levels (content_version_id, content_id, value_level, rationale) values (%L, %L, ''explore'', ''Directly inserted.'')', v_ver, v_card), 'nor write a label directly');
  perform test.refuses(format('select public.add_level_explanation(%L, ''explore'', repeat(''word '', 20), false)', v_ver), 'nor add an explanation');

  perform test.become(v_a);
  perform test.refuses(format('select public.set_value_level(%L, ''explore'', ''ok'')', v_ver), 'a label needs a real reason');
  perform test.refuses(format('select public.set_value_level(%L, ''explore'', ''Short words and one idea.'')', v_ver), 'nor can its author judge who it suits');
  perform test.become(v_b);
  perform public.set_value_level(v_ver, 'explore', 'Short words and one idea at a time.');
  perform test.equals((select level::text from public.content_items where id = v_card), 'advanced', 'labelling an age does not change how hard the card is');
  perform test.become(v_a);
  perform test.ok(exists (select 1 from public.audit_log where action = 'content.value_level' and target_id = v_card::text), 'the label is audited');
  v_exp := public.add_level_explanation(v_ver, 'explore', 'An explanation in short words that anyone of about nine could follow.', true);
  perform test.refuses(format('select public.approve_level_explanation(%L)', v_exp), 'an author cannot approve their own explanation');

  perform test.become(v_user);
  perform test.equals((select count(*)::int from public.content_value_levels), 0, 'a label on an unpublished card is not public');

  perform test.become(v_b);
  perform public.approve_level_explanation(v_exp);
  perform test.become_service();
  perform public.record_link_check(v_card, true);
  perform test.become(v_b);
  perform test.review(v_card);
  perform public.moderate_content(v_card, 'approve');
  v_exp2 := public.add_level_explanation(v_ver, 'explore', 'A better explanation in short words, still waiting for somebody to check it.', false);

  perform test.become(v_user);
  perform test.equals((select value_level::text from public.content_value_levels where content_version_id = v_ver), 'explore', 'the label is public with its card');
  perform test.equals((select count(*)::int from public.level_explanations), 1, 'only the approved explanation is public');
  perform test.refuses('select approved_by from public.level_explanations', 'who approved it is not');
  perform test.refuses('select set_by from public.content_value_levels', 'nor who labelled it');

  perform test.become(v_a);
  perform public.approve_level_explanation(v_exp2);
  perform test.become(v_user);
  perform test.equals((select id from public.level_explanations), v_exp2, 'approving a better one replaces the old one');

  -- New words have to be assessed again.
  perform test.become(v_a);
  perform public.add_card_version(v_card, 'A card about levels, again', 'A changed summary of this card, still longer than forty characters.',
    array['One thing worth taking away.'], 'Try the thing it describes today.', 'Example', null);
  perform test.become(v_user);
  perform test.ok(not exists (select 1 from public.content_value_levels l join public.content_items c on c.current_version_id = l.content_version_id
    where c.id = v_card), 'a new revision starts with no label');
end;
$$;
