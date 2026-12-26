-- The Card 7 correction, as a contract.
--
-- Claim 2 of `setting-up-a-business-uk` is wrong for limited companies: GOV.UK
-- says a company must be registered BEFORE it trades. This proves what saving
-- the prepared correction through the ordinary "New version" step does, and
-- that it does nothing else. It runs on local fixtures only.
-- docs/VSHARES_PHASE10_19_CARD7_REVISION.md
do $$
declare
  v_mod uuid;
  v_rev uuid;
  v_user uuid;
  v_topic uuid := gen_random_uuid();
  v_cat uuid := gen_random_uuid();
  v_card uuid;
  v_other uuid;
  v_v1 uuid;
  v_v2 uuid;
  v_other_v uuid;
  v_new constant text :=
    'When you must register depends on your business structure: a sole trader can start trading before registering for Self Assessment, but a limited company must be registered before it starts trading.';
  v_summary constant text :=
    'The official starting point for setting up in the UK: choosing a structure, registering, and the records you have to keep. It answers the administrative questions that are easy to get wrong and expensive to fix later.';
  v_args text;
begin
  perform test.reset();
  v_mod := test.create_user('c7-mod@example.com');
  v_rev := test.create_user('c7-rev@example.com');
  v_user := test.create_user('c7-user@example.com');

  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_mod, 'moderator'), (v_rev, 'moderator');
  insert into public.categories (id, slug, name, description)
  values (v_cat, 'c7-category', 'C7 category', 'A category for the Card 7 contract.');
  insert into public.topics (id, category_id, slug, name) values (v_topic, v_cat, 'c7-topic', 'C7 topic');

  perform test.become(v_mod);
  v_card := public.create_card('setting-up-a-business-uk', v_topic, 'https://www.gov.uk/set-up-business',
    'GOV.UK', 'The actual steps to set up a business in the UK', v_summary,
    array['The legal structure you choose changes your tax and your personal liability.',
          'Registration deadlines start from when you begin trading, not when you incorporate.'],
    'Decide whether you would be a sole trader or a limited company, and write down why.');
  v_other := public.create_card('another-draft-original', v_topic, 'https://www.gov.uk/another',
    'GOV.UK', 'Another draft that must not move', v_summary, array['Something else entirely here.'],
    'Write one line about it.');
  select current_version_id into v_v1 from public.content_items where id = v_card;
  select current_version_id into v_other_v from public.content_items where id = v_other;
  perform test.become(v_rev);
  perform public.record_editorial_decision(v_card, v_v1, 'approve', 'An approval of the uncorrected text.');
  perform test.become(v_mod);
  perform test.ok(public.editorial_publication_eligible(v_card), 'the uncorrected revision had been approved');

  v_v2 := public.add_card_version(v_card, 'The actual steps to set up a business in the UK', v_summary,
    array['The legal structure you choose changes your tax and your personal liability.', v_new],
    'Decide whether you would be a sole trader or a limited company, and write down why.', 'GOV.UK', null);

  perform test.ok(not public.editorial_publication_eligible(v_card),
    'the correction invalidates the earlier approval');

  perform test.become_service();
  perform test.equals((select count(*)::int from public.content_versions where content_id = v_card), 2,
    'exactly one new version exists');
  perform test.ok((select takeaways[2] like 'Registration deadlines%' from public.content_versions where id = v_v1),
    'version 1 is untouched');
  perform test.equals((select takeaways[2] from public.content_versions where id = v_v2), v_new,
    'the corrected claim is stored exactly');
  perform test.equals((select current_version_id from public.content_items where id = v_card), v_v2,
    'the card points at the corrected version');
  perform test.equals((select status::text from public.content_items where id = v_card), 'draft',
    'the card is still a draft');
  perform test.ok((select link_checked_at is null and published_at is null from public.content_items where id = v_card),
    'no link check or publication was recorded');
  perform test.equals((select current_version_id from public.content_items where id = v_other), v_other_v,
    'the other card did not move');
  perform test.equals((select count(*)::int from public.moderation_actions where content_id = v_card and action = 'edit'), 1,
    'the edit is on the card''s own trail');

  v_args := format('select public.add_card_version(%L, %L, %L, array[%L], %L, %L)', v_card,
    'The actual steps to set up a business in the UK', v_summary, v_new, 'Decide which one you would be.', 'GOV.UK');
  perform test.become(v_mod);
  perform test.ok(public.editorial_ledger_valid(v_card), 'the decision ledger is intact');
  perform test.become(v_user);
  perform test.refuses(v_args, 'an account without a staff role cannot save the correction');
end;
$$;
