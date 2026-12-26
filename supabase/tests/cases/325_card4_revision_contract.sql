-- The Card 4 revision, as a contract: a new source, a corrected claim, and
-- nothing approved, checked or published on the way. Local fixtures only.
-- docs/VSHARES_PHASE10_20_CARD4_REVISION_PACKAGE.md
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
  v_old constant text := 'https://ico.org.uk/for-the-public/your-right-to-get-copies-of-your-data/';
  v_new constant text := 'https://www.gov.uk/data-protection/find-out-what-data-an-organisation-has-about-you';
  v_title constant text := 'How to ask an organisation what it knows about you';
  v_summary constant text :=
    'The UK government''s short guide to asking an organisation what personal data it holds about you: who to write to, how quickly it has to reply, and when it can take longer. Useful whether you are asking for yourself or building a product that has to answer.';
  v_claims constant text[] := array[
    'You can ask any organisation for a copy of the personal data it holds about you.',
    'An organisation must give you a copy of your data within one month of your request, or up to three months if the request is complex.'];
  v_step constant text := 'Pick one service you use and find its route for making a data request.';
  v_call text;
begin
  perform test.reset();
  v_mod := test.create_user('c4-mod@example.com');
  v_rev := test.create_user('c4-rev@example.com');
  v_user := test.create_user('c4-user@example.com');
  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_mod, 'moderator'), (v_rev, 'moderator');
  insert into public.categories (id, slug, name, description)
  values (v_cat, 'c4-category', 'C4 category', 'A category for the Card 4 contract.');
  insert into public.topics (id, category_id, slug, name) values (v_topic, v_cat, 'c4-topic', 'C4 topic');

  perform test.become(v_mod);
  v_card := public.create_card('asking-for-your-own-data', v_topic, v_old, 'Information Commissioner''s Office',
    v_title, 'The UK data protection regulator''s explanation of the right of access: what you can ask for and how.',
    array['You can ask any organisation for a copy of the personal data it holds about you.',
          'A request does not have to use any particular wording or form.'], v_step);
  v_other := public.create_card('another-draft-card', v_topic, 'https://www.gov.uk/another', 'GOV.UK',
    'Another draft that must not move', v_summary, array['Something else entirely here.'], 'Write one line about it.');
  select current_version_id into v_v1 from public.content_items where id = v_card;
  perform test.become(v_rev);
  perform public.record_editorial_decision(v_card, v_v1, 'approve', 'An approval of the old source.');
  perform test.become(v_mod);
  perform test.become_service();
  perform public.record_link_check(v_card, true);

  v_call := format('select public.revise_card_source(%L, %L, %L, %L, %L::text[], %L, ''GOV.UK'')',
    v_card, v_new, v_title, v_summary, v_claims, v_step);
  perform test.become(v_user);
  perform test.refuses(v_call, 'an ordinary account cannot change a source');
  perform test.become_anonymous();
  perform test.refuses(v_call, 'a visitor cannot change a source');

  perform test.become(v_mod);
  v_v2 := public.revise_card_source(v_card, v_new, v_title, v_summary, v_claims, v_step, 'GOV.UK');
  perform test.ok(not public.editorial_publication_eligible(v_card), 'the approval of the old source stops counting');
  perform test.ok(public.editorial_ledger_valid(v_card), 'the decision ledger is intact');
  perform test.refuses(v_call, 'the same source twice is refused');
  perform test.refuses(format('select public.revise_card_source(%L, %L, %L, %L, %L::text[], %L, ''GOV.UK'')',
    v_card, 'http://example.com', v_title, v_summary, v_claims, v_step), 'an insecure link is refused');

  perform test.become_service();
  perform test.ok((select source_url = v_new and link_checked_at is null and published_at is null and status = 'draft'
    and current_version_id = v_v2 from public.content_items where id = v_card),
    'a draft with the new source, an unchecked link and the new version');
  perform test.equals((select count(*)::int from public.content_versions where content_id = v_card), 2,
    'exactly one new version, and none left by the refused call');
  perform test.ok((select takeaways[2] like 'A request does not%' from public.content_versions where id = v_v1),
    'version 1 is untouched');
  perform test.ok((select takeaways = v_claims from public.content_versions where id = v_v2), 'the claims are stored exactly');
  perform test.equals((select count(*)::int from public.content_versions where content_id = v_other), 1, 'the other draft did not move');
  perform test.equals((select count(*)::int from public.audit_log where action = 'card.source' and target_id = v_card::text), 1,
    'the change of link is on the audit trail');

  update public.content_items set status = 'archived' where id = v_card;
  perform test.become(v_mod);
  perform test.refuses(format('select public.revise_card_source(%L, %L, %L, %L, %L::text[], %L, ''ICO'')',
    v_card, v_old, v_title, v_summary, v_claims, v_step), 'only an unpublished draft or submission can change its source');
end;
$$;
