-- Finance and health content needs a second pair of eyes.
do $$
declare
  v_author uuid;
  v_reviewer uuid;
  v_third uuid;
  v_version uuid;
  v_topic uuid;
  v_card uuid;
begin
  perform test.reset();
  v_author := test.create_user('fin-author@example.com');
  v_reviewer := test.create_user('fin-reviewer@example.com');
  v_third := test.create_user('fin-third@example.com');

  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_author, 'moderator'), (v_reviewer, 'moderator'), (v_third, 'moderator');
  insert into public.categories (id, slug, name, description, is_high_impact)
  values ('66666666-6666-4666-8666-666666666666', 'personal-finance', 'Personal Finance',
          'Understanding money well enough to make your own decisions.', true);
  v_topic := gen_random_uuid();
  insert into public.topics (id, category_id, slug, name)
  values (v_topic, '66666666-6666-4666-8666-666666666666', 'budgeting', 'Budgeting');

  perform test.become(v_author);
  v_card := public.create_card('first-monthly-budget', v_topic, 'https://example.com/budget',
    'Example Publisher', 'Building your first monthly budget',
    'A plain walkthrough of listing income, fixed costs and everything left over, and what to do with the remainder.',
    array['Fixed costs are easier to cut once they are written down.'],
    'List every fixed monthly cost before the end of the week.');

  -- The flag follows the category, so it cannot be forgotten.
  perform test.equals(
    (select is_high_impact from public.content_items where id = v_card), true,
    'a card in a high-impact category is marked high impact automatically');

  perform test.become_service();
  perform public.record_link_check(v_card, true);

  -- The author cannot wave their own work through.
  perform test.become(v_author);
  perform test.refuses(
    format('select public.moderate_content(%L, ''approve'')', v_card),
    'the author of high-impact content cannot approve it themselves');

  perform test.equals(
    (select status from public.content_items where id = v_card), 'draft'::public.content_status,
    'the card is still unpublished');

  -- One independent approval is not enough; two different people are.
  select current_version_id into v_version from public.content_items where id = v_card;
  perform test.refuses(
    format('select public.record_editorial_decision(%L, %L, ''approve'', ''Approving my own work here.'')', v_card, v_version),
    'the author cannot record an approval of their own version');
  perform test.become(v_reviewer);
  perform public.record_editorial_decision(v_card, v_version, 'approve', 'Compared it with the source.');
  perform test.refuses(format('select public.moderate_content(%L, ''approve'')', v_card),
    'one independent approval does not publish high-impact content');
  perform test.become(v_third);
  perform public.record_editorial_decision(v_card, v_version, 'approve', 'A second independent look.');
  perform test.become(v_reviewer);
  perform public.moderate_content(v_card, 'approve');

  perform test.equals(
    (select status from public.content_items where id = v_card), 'published'::public.content_status,
    'two independent reviewers release it');
  perform test.equals(
    (select reviewed_by from public.content_items where id = v_card), v_reviewer,
    'whoever published it is recorded');
end;
$$;

-- Ordinary content needs one reviewer, who is not its author.
do $$
declare
  v_mod uuid;
  v_other uuid;
  v_topic uuid;
  v_card uuid;
begin
  perform test.reset();
  v_mod := test.create_user('ord-mod@example.com');
  v_other := test.create_user('ord-other@example.com');

  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_mod, 'moderator'), (v_other, 'moderator');
  insert into public.categories (id, slug, name, description, is_high_impact)
  values ('77777777-7777-4777-8777-777777777777', 'productivity', 'Productivity',
          'Getting the things that matter done.', false);
  v_topic := gen_random_uuid();
  insert into public.topics (id, category_id, slug, name)
  values (v_topic, '77777777-7777-4777-8777-777777777777', 'planning', 'Planning');

  perform test.become(v_mod);
  v_card := public.create_card('planning-the-week', v_topic, 'https://example.com/planning',
    'Example Publisher', 'Planning a week in fifteen minutes',
    'A short routine for deciding what the week is actually for, rather than reacting to whatever arrives first.',
    array['Deciding in advance removes the daily argument with yourself.'],
    'Block fifteen minutes on Sunday evening.');

  perform test.become_service();
  perform public.record_link_check(v_card, true);

  perform test.become(v_mod);
  perform test.refuses(format('select public.moderate_content(%L, ''approve'')', v_card),
    'the author cannot publish ordinary content nobody has reviewed');
  perform test.become(v_other);
  perform public.record_editorial_decision(v_card, (select current_version_id from public.content_items where id = v_card),
    'approve', 'Read it against its source.');
  perform test.become(v_mod);
  perform public.moderate_content(v_card, 'approve');

  perform test.equals(
    (select status from public.content_items where id = v_card), 'published'::public.content_status,
    'one independent review releases ordinary content');
end;
$$;
