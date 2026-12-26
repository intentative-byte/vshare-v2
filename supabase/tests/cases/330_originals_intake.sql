-- Originals: who can hand work in, what acceptance does, and everything that
-- stands between a first-party card and the public.
create or replace function pg_temp.manifest(p_id text, p_rev int, p_producer text, p_sha text, p_topic text default 'or-topic',
  p_cat text default 'or-cat', p_series jsonb default null, p_url text default 'https://www.gutenberg.org/ebooks/216')
returns jsonb language sql as $$
  select jsonb_build_object('manifestSha256', encode(sha256(convert_to(p_id || p_rev || p_producer || p_sha || p_topic || p_url, 'UTF8')), 'hex'),
    'manifest', jsonb_build_object('content_id', p_id, 'revision', p_rev, 'producer', p_producer, 'kind', 'video',
      'title', 'An original about small beginnings', 'summary', 'A summary of this original that is long enough to satisfy the forty character floor.',
      'value_learned', jsonb_build_array('Large things are easiest to shape while small.'), 'reflection', 'Write down one small thing to begin today.',
      'category', p_cat, 'topic', p_topic, 'level', 'beginner', 'language', 'en-GB', 'transcript', 'The words that are spoken.',
      'alt_text', 'A drawing of a small sprout beside a very large tree.', 'series', p_series,
      'sources', jsonb_build_array(jsonb_build_object('id', 's1', 'url', p_url, 'title', 'Tao Teh King', 'publisher', 'Project Gutenberg', 'author', 'Laozi')),
      'claims', '[]'::jsonb, 'no_factual_claims_reason', 'A reflection, not a factual account.', 'quotes', '[]'::jsonb,
      'credits', '{"created_by":"Dot Davinci","others":[]}'::jsonb, 'fiction', '{"is_fiction":false,"notice":null}'::jsonb,
      'rights', '{"confirmed":true,"confirmed_by":"Test","components":[]}'::jsonb, 'ai_disclosure', '{"used":true,"statement":"x","tools":[]}'::jsonb,
      'tags', '["a"]'::jsonb, 'audience', 'Adults', 'files', jsonb_build_object(
        'media', jsonb_build_object('mime', 'video/mp4', 'bytes', 1000, 'sha256', p_sha),
        'captions', jsonb_build_object('mime', 'text/vtt', 'bytes', 100, 'sha256', repeat('c', 64)), 'poster', null)));
$$;

-- Hands one item in as far as "queued" and returns the submission id.
create or replace function pg_temp.hand_in(p_token text, p_item jsonb) returns uuid language plpgsql as $$
declare r jsonb; v uuid;
begin
  r := public.intake_open_batch(p_token, 'key-' || gen_random_uuid(), repeat('0', 64), jsonb_build_array(p_item));
  if r #>> '{items,0,state}' = 'refused' then raise exception '%', r #>> '{items,0,reason}'; end if;
  v := (r #>> '{items,0,submissionId}')::uuid;
  perform public.intake_file_stored(p_token, v, 'media');
  perform public.intake_file_stored(p_token, v, 'captions');
  perform public.intake_complete(p_token, v);
  return v;
end; $$;

create or replace function pg_temp.accept_next(p_high boolean default false) returns text language plpgsql as $$
declare j jsonb := public.intake_claim(60);
begin
  return public.intake_finish((j ->> 'submissionId')::uuid, (j ->> 'leaseId')::uuid, 'accept', '{"failed":[]}', p_high,
    '{"width":720,"height":1280,"durationSeconds":29.35}');
end; $$;

do $$
declare
  v_admin uuid; v_mod uuid; v_dot uuid; v_user uuid;
  v_dot_p uuid; v_claude_p uuid;
  v_dot_t text; v_claude_t text; v_old_t text;
  v_cat uuid := gen_random_uuid(); v_hot uuid := gen_random_uuid();
  a constant text := repeat('a', 64); b constant text := repeat('b', 64); d constant text := repeat('d', 64); e constant text := repeat('e', 64);
  r jsonb; j jsonb; v_sub uuid; v_card uuid; v_v1 uuid; v_v2 uuid; v_media uuid; v_hi uuid; v_hv uuid; n int; t text;
begin
  perform test.reset();
  delete from public.producers;
  update public.release_controls set intake_enabled = false, publisher_enabled = false, emergency_stop = false;
  v_admin := test.create_user('or-admin@example.com');
  v_mod := test.create_user('or-mod@example.com');
  v_dot := test.create_user('or-dot@example.com');
  v_user := test.create_user('or-user@example.com');
  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_admin, 'admin'), (v_mod, 'moderator'), (v_dot, 'moderator');
  insert into public.categories (id, slug, name, description, is_high_impact) values
    (v_cat, 'or-cat', 'Originals test', 'An ordinary category for these tests.', false),
    (v_hot, 'or-hot', 'Originals money', 'A high-impact category for these tests.', true);
  insert into public.topics (category_id, slug, name) values (v_cat, 'or-topic', 'Originals topic'), (v_hot, 'or-money', 'Money topic');

  -- ------------------------------------------------ setting up ---------
  perform test.become_owner();
  perform test.ok((select not intake_enabled and not publisher_enabled and not emergency_stop from public.release_controls),
    'intake and the publisher are off by default');

  perform test.become(v_mod);
  perform test.refuses($q$select public.upsert_producer('x-producer', 'X')$q$, 'a moderator cannot create a producer');
  perform test.refuses($q$select public.set_release_controls(true, true, false)$q$, 'a moderator cannot open intake or the publisher');

  perform test.become(v_admin);
  v_dot_p := public.upsert_producer('dot', 'Dot Davinci', v_dot);
  v_claude_p := public.upsert_producer('claude', 'Claude');
  v_claude_t := public.issue_producer_credential(v_claude_p, 'claude service', 30);
  v_old_t := public.issue_producer_credential(v_claude_p, 'old one', 30);
  perform public.revoke_producer_credential((select id from public.producer_credentials where label = 'old one'));
  perform test.refuses(format('select public.issue_producer_credential(%L, %L, 91)', v_claude_p, 'too long'), 'a credential cannot outlive 90 days');
  perform test.refuses('select token_hash from public.producer_credentials', 'not even an administrator can read a credential hash');

  perform test.become(v_mod);
  perform test.equals((select count(*)::int from public.producer_credentials), 0, 'a moderator cannot list credentials');
  perform test.become(v_user);
  perform test.refuses('select public.open_studio_session()', 'an account that is not a producer gets no studio session');
  perform test.equals((select count(*)::int from public.producers), 0, 'an ordinary account sees no producers');
  perform test.become(v_dot);
  v_dot_t := public.open_studio_session();
  perform test.ok(v_dot_t ~ '^vsi_[0-9a-f]{64}$', 'the linked producer gets a studio session');

  -- ------------------------------------------------ credentials --------
  perform test.become_service();
  perform test.refuses(format('select public.intake_whoami(%L)', 'vsi_' || a), 'an unknown credential is refused');
  perform test.refuses(format('select public.intake_whoami(%L)', v_old_t), 'a revoked credential is refused');
  perform test.equals((select count(*)::int from public.producer_credentials where token_hash = v_claude_t), 0, 'the credential itself is not stored');
  perform test.refuses(format('select pg_temp.hand_in(%L, %L)', v_claude_t, pg_temp.manifest('claude-original-one', 1, 'claude', a)),
    'nothing is accepted while intake is off');
  perform test.become_owner();
  update public.producer_credentials set created_at = now() - interval '91 days', expires_at = now() - interval '1 day' where token_hash = app.token_hash(v_dot_t);
  perform test.become_service();
  perform test.refuses(format('select public.intake_whoami(%L)', v_dot_t), 'an expired credential is refused');
  perform test.become(v_dot);
  v_dot_t := public.open_studio_session();
  perform test.become(v_admin);
  perform public.set_release_controls(true, false, false);

  foreach t in array array['public.intake_whoami(''x'')', 'public.intake_claim(1)', 'public.run_publisher(1)', 'public.intake_expire()',
    'public.intake_finish(gen_random_uuid(), gen_random_uuid(), ''accept'')', 'public.intake_status(''x'')',
    'app.apply_moderation(gen_random_uuid(), gen_random_uuid(), ''approve'', null, null)', 'app.new_credential(gen_random_uuid(), ''xx'', ''1 day'', null)']
  loop
    perform test.become(v_admin);
    perform test.refuses('select ' || t, 'a signed-in person cannot call ' || split_part(t, '(', 1));
    perform test.become_anonymous();
    perform test.refuses('select ' || t, 'the public cannot call ' || split_part(t, '(', 1));
  end loop;

  -- ------------------------------------------------ handing in ---------
  perform test.become_service();
  r := public.intake_open_batch(v_claude_t, 'batch-key-1', b, jsonb_build_array(
    pg_temp.manifest('claude-original-one', 1, 'claude', a, p_series => '{"id":"wisdom-files","name":"Wisdom Files","episode":1}'),
    pg_temp.manifest('claude-original-two', 1, 'dot', b),
    pg_temp.manifest('claude-original-six', 1, 'claude', d, p_topic => 'no-such-topic')));
  perform test.equals(r #>> '{items,0,state}', 'receiving', 'a good item in a batch is opened');
  perform test.equals(r #>> '{items,1,state}', 'refused', 'a manifest naming another producer is refused');
  perform test.equals(r #>> '{items,2,state}', 'refused', 'an unknown topic is refused');
  v_sub := (r #>> '{items,0,submissionId}')::uuid;
  perform test.equals(public.intake_open_batch(v_claude_t, 'batch-key-1', b, '[]'), r, 'the same key replays the same answer');
  perform test.refuses(format('select public.intake_open_batch(%L, %L, %L, %L)', v_claude_t, 'batch-key-1', a, '[]'), 'a key cannot be reused for another batch');
  r := public.intake_open_batch(v_claude_t, 'batch-key-2', b, jsonb_build_array(
    pg_temp.manifest('claude-original-one', 1, 'claude', a, p_series => '{"id":"wisdom-files","name":"Wisdom Files","episode":1}')));
  perform test.ok((r #>> '{items,0,submissionId}')::uuid = v_sub and (r #>> '{items,0,duplicate}')::boolean, 'the same manifest again is the same submission');

  perform test.refuses(format('select pg_temp.hand_in(%L, %L)', v_claude_t, pg_temp.manifest('claude-original-two', 1, 'claude', a)), 'the same file under another id is refused');
  perform test.refuses(format('select pg_temp.hand_in(%L, %L)', v_claude_t,
    pg_temp.manifest('claude-original-two', 1, 'claude', b, p_series => '{"id":"wisdom-files","name":"Wisdom Files","episode":1}')), 'an episode number cannot be used twice');
  perform test.refuses(format('select pg_temp.hand_in(%L, %L)', v_dot_t,
    pg_temp.manifest('dot-original-one', 1, 'dot', b, p_series => '{"id":"wisdom-files","name":"Wisdom Files","episode":2}')), 'a producer cannot add to another producer''s series');
  perform test.refuses(format('select pg_temp.hand_in(%L, %L)', v_dot_t, pg_temp.manifest('claude-original-one', 2, 'dot', b)), 'a producer cannot revise another producer''s work');
  perform test.ok(public.intake_file_slot(v_dot_t, v_sub, 'media') is null, 'a producer cannot see another producer''s upload slot');
  perform test.equals(public.intake_status(v_dot_t), '[]'::jsonb, 'a producer cannot list another producer''s submissions');
  perform test.ok(public.intake_complete(v_dot_t, v_sub) is null, 'a producer cannot complete another producer''s submission');
  perform test.refuses(format('select public.intake_complete(%L, %L)', v_claude_t, v_sub), 'a submission cannot be completed without its files');
  perform public.intake_file_stored(v_claude_t, v_sub, 'media');
  perform public.intake_file_stored(v_claude_t, v_sub, 'captions');
  perform test.equals(public.intake_complete(v_claude_t, v_sub) ->> 'state', 'queued', 'a complete submission is queued');
  perform test.equals(public.intake_complete(v_claude_t, v_sub) ->> 'state', 'queued', 'completing twice is harmless');
  perform test.refuses(format('select public.intake_file_stored(%L, %L, %L)', v_claude_t, v_sub, 'media'), 'files cannot change after completion');

  -- ------------------------------------------------ the job ------------
  j := public.intake_claim(60);
  perform test.ok(public.intake_claim(60) is null, 'a claimed job is not handed out twice');
  perform test.equals(public.intake_finish(v_sub, gen_random_uuid(), 'accept'), 'lease_lost', 'a worker without the lease changes nothing');
  perform test.equals(public.intake_finish(v_sub, (j ->> 'leaseId')::uuid, 'retry', p_error => 'storage was away'), 'queued', 'a failed attempt is queued again');
  perform test.ok(public.intake_claim(60) is null, 'and waits before the next attempt');
  update public.intake_submissions set next_attempt_at = now() where id = v_sub;
  j := public.intake_claim(60);
  update public.intake_submissions set lease_until = now() - interval '1 second' where id = v_sub;
  r := public.intake_claim(60);
  perform test.ok(r ->> 'submissionId' = v_sub::text and r ->> 'leaseId' <> j ->> 'leaseId', 'a job whose worker died is picked up again');
  perform test.equals(public.intake_finish(v_sub, (j ->> 'leaseId')::uuid, 'accept'), 'lease_lost', 'the dead worker cannot finish it late');
  update public.intake_submissions set attempts = 5, lease_until = now() - interval '1 second' where id = v_sub;
  perform test.ok(public.intake_claim(60) is null, 'after five attempts the job stops');
  perform test.equals((select state::text from public.intake_submissions where id = v_sub), 'failed', 'and is reported as failed');
  perform test.become(v_user);
  perform test.refuses(format('select public.retry_submission(%L)', v_sub), 'an ordinary account cannot retry it');
  perform test.become(v_mod);
  perform public.retry_submission(v_sub);
  perform test.become_service();
  perform test.equals(pg_temp.accept_next(), 'in_review', 'a retried job can be accepted');

  -- --------------------------------------------- what acceptance did ----
  select content_id, content_version_id into v_card, v_v1 from public.intake_submissions where id = v_sub;
  perform test.ok((select status = 'draft' and origin = 'creator' and published_at is null and link_checked_at is null from public.content_items where id = v_card), 'acceptance creates a draft');
  perform test.equals((select count(*)::int from public.editorial_decisions where content_id = v_card), 0, 'and no approval');
  select id into v_media from public.first_party_media where content_version_id = v_v1;
  perform test.refuses(format('update public.first_party_media set sha256 = %L where id = %L', b, v_media), 'the file under review cannot be swapped');
  perform test.refuses(format('update public.first_party_media set transcript = %L where id = %L', 'x', v_media), 'nor its words');

  foreach t in array array['producers', 'producer_credentials', 'release_controls', 'intake_batches', 'intake_submissions', 'intake_files', 'release_approvals', 'first_party_media'] loop
    perform test.become(v_user);
    begin execute format('select count(*) from (select 1 from public.%I) x', t) into n; exception when insufficient_privilege then n := 0; end;
    perform test.equals(n, 0, 'an ordinary account reads nothing from ' || t);
    perform test.refuses(format('delete from public.%I', t), 'an ordinary account cannot delete from ' || t);
    perform test.become(v_admin);
    perform test.refuses(format('insert into public.%I default values', t), 'not even an administrator writes directly to ' || t);
    perform test.become_anonymous();
    begin execute format('select count(*) from (select 1 from public.%I) x', t) into n; exception when insufficient_privilege then n := 0; end;
    perform test.equals(n, 0, 'the public reads nothing from ' || t);
  end loop;
  perform test.become(v_mod);
  perform test.equals((select count(id)::int from public.first_party_media), 1, 'a reviewer can see the draft media');
  perform test.refuses('select storage_key from public.first_party_media', 'but not where it is kept');

  -- ------------------------------------------------ the gate -----------
  perform test.equals(public.first_party_release_blockers(v_card), array['source_link_not_checked', 'needs_independent_approval'], 'a new draft is blocked, with reasons');
  perform test.become_service();
  perform public.record_link_check(v_card, true);
  perform test.become(v_mod);
  perform test.refuses(format('select public.moderate_content(%L, %L)', v_card, 'approve'), 'the ordinary approve button cannot skip the ledger');
  perform public.record_editorial_decision(v_card, v_v1, 'approve', 'Watched it and compared the sources.');
  perform test.equals(public.first_party_release_blockers(v_card), '{}'::text[], 'one independent approval clears an ordinary card');
  perform test.become(v_dot);
  perform public.record_editorial_decision(v_card, v_v1, 'request_revision', 'The second caption is hard to follow.');
  perform test.equals(public.first_party_release_blockers(v_card), array['open_objection'], 'a reviewer''s objection blocks it');
  perform public.record_editorial_decision(v_card, v_v1, 'approve', 'On a second look it reads well.');
  perform test.equals(public.first_party_release_blockers(v_card), '{}'::text[], 'until that reviewer is satisfied');

  -- ------------------------------------------------ the publisher ------
  perform test.become(v_mod);
  perform test.refuses(format('select public.approve_release(%L, %L, %L)', v_card, v_v1, a), 'a moderator cannot approve a release');
  perform test.become(v_admin);
  perform test.refuses(format('select public.approve_release(%L, %L, %L)', v_card, v_v1, b), 'a release names the exact file');
  perform public.approve_release(v_card, v_v1, a);
  perform test.become_service();
  perform test.equals(public.run_publisher() ->> 'reason', 'publisher_disabled', 'the publisher does nothing while it is off');
  perform test.become(v_admin);
  perform public.set_release_controls(true, true, true);
  perform test.become_service();
  perform test.equals(public.run_publisher() ->> 'reason', 'emergency_stop', 'nor during an emergency stop');
  perform test.become(v_admin);
  perform public.set_release_controls(true, true, false);
  perform test.become_service();
  perform test.equals(public.run_publisher() #>> '{items,0,result}', 'released', 'it releases the approved revision');
  perform test.equals(jsonb_array_length(public.run_publisher() -> 'items'), 0, 'once');
  perform test.ok((select status = 'published' and reviewed_by = v_admin from public.content_items where id = v_card), 'the card is live, under the administrator who approved it');
  perform test.equals((select count(*)::int from public.audit_log where action = 'card.approve' and target_id = v_card::text and diff ->> 'via' like 'publisher:%'), 1, 'and the audit log says how');
  perform test.become_anonymous();
  perform test.equals((select count(id)::int from public.first_party_media), 1, 'now the public can see the media');
  perform test.refuses('select storage_key from public.first_party_media', 'but still not where it is kept');

  perform test.become(v_admin);
  perform public.set_release_controls(true, true, true);
  perform test.become_anonymous();
  perform test.equals((select count(id)::int from public.first_party_media), 0, 'an emergency stop ends public access at once');
  perform test.become(v_admin);
  perform public.set_release_controls(true, true, false);

  -- --------------------------------------- change invalidates approval --
  perform test.become_service();
  perform pg_temp.hand_in(v_claude_t, pg_temp.manifest('claude-original-one', 2, 'claude', d, p_series => '{"id":"wisdom-files","name":"Wisdom Files","episode":1}'));
  perform test.equals(pg_temp.accept_next(), 'in_review', 'a corrected file is a new revision');
  select current_version_id into v_v2 from public.content_items where id = v_card;
  perform test.ok(v_v2 <> v_v1 and (select status = 'pending' from public.content_items where id = v_card), 'which takes the live card down for review');
  perform test.become_anonymous();
  perform test.equals((select count(id)::int from public.first_party_media), 0, 'so the public sees neither the old file nor the new one');
  perform test.become(v_mod);
  perform test.equals(public.first_party_release_blockers(v_card), array['needs_independent_approval'], 'the old approval does not carry over');
  perform test.become_service();
  perform test.refuses(format('select pg_temp.hand_in(%L, %L)', v_claude_t, pg_temp.manifest('claude-original-one', 2, 'claude', e)), 'a revision number cannot be reused');
  perform test.become(v_mod);
  perform public.record_editorial_decision(v_card, v_v2, 'approve', 'The corrected file is right.');
  perform test.become(v_admin);
  perform public.approve_release(v_card, v_v2, d);
  perform test.become(v_mod);
  perform public.add_card_version(v_card, 'Different words for this card', 'A summary of this original that is long enough to satisfy the forty character floor.', array['Something else to take away.'], 'Do something else instead.', 'Project Gutenberg');
  perform test.ok('no_media_for_this_revision' = any (public.first_party_release_blockers(v_card)), 'editing the words alone also needs a new submission');
  perform test.become_service();
  perform test.equals(public.run_publisher() #>> '{items,0,result}', 'the approved revision or file is no longer current', 'and the publisher drops the stale release');

  -- ------------------------------------------ high impact, own work -----
  perform pg_temp.hand_in(v_dot_t, pg_temp.manifest('dot-original-money', 1, 'dot', b, 'or-money', 'or-hot'));
  perform pg_temp.accept_next();
  select id, current_version_id into v_hi, v_hv from public.content_items where slug = 'dot-original-money';
  perform public.record_link_check(v_hi, true);
  perform test.become(v_dot);
  perform test.refuses(format('select public.record_editorial_decision(%L, %L, ''approve'', ''Approving my own work here.'')', v_hi, v_hv), 'a producer cannot approve their own work');
  perform test.become(v_mod);
  perform public.record_editorial_decision(v_hi, v_hv, 'approve', 'An independent look at it.');
  perform test.ok(not public.editorial_publication_eligible(v_hi), 'one independent approval is not enough for high impact');
  perform test.equals(public.first_party_release_blockers(v_hi), array['needs_independent_approval'], 'and the gate says so');
  perform test.become(v_admin);
  perform public.record_editorial_decision(v_hi, v_hv, 'approve', 'A second independent look at it.');
  perform test.equals(public.first_party_release_blockers(v_hi), '{}'::text[], 'two independent people clear a high-impact card');
  perform public.approve_release(v_hi, v_hv, b);
  perform test.become_service();
  delete from public.user_roles where user_id = v_admin and role = 'admin';
  perform test.equals(public.run_publisher() #>> '{items,0,result}', 'the approving administrator no longer holds the role', 'a release does not outlive its approver''s role');
  insert into public.user_roles (user_id, role) values (v_admin, 'admin');
  perform test.become(v_admin);
  perform public.approve_release(v_hi, v_hv, b);
  perform test.become_service();
  perform public.run_publisher();

  -- ------------------------------------------------ taking it down -----
  select id into v_media from public.first_party_media where content_version_id = v_hv;
  perform test.become(v_user);
  perform test.refuses(format('select public.withdraw_original(%L, %L, true)', v_hi, 'nope'), 'an ordinary account cannot take a card down');
  perform test.become_anonymous();
  perform test.equals((select count(id)::int from public.first_party_media where id = v_media), 1, 'it is public before');
  perform test.become(v_mod);
  perform public.withdraw_original(v_hi, 'A faulty figure at the end.', true);
  perform test.become_anonymous();
  perform test.equals((select count(id)::int from public.first_party_media where id = v_media), 0, 'and not after');
  perform test.become_service();
  perform test.ok((select status = 'archived' from public.content_items where id = v_hi)
    and (select count(*) = 2 from public.editorial_decisions where content_id = v_hi)
    and exists (select 1 from public.first_party_media where id = v_media), 'the card, its decisions and its media record all remain');
  perform test.refuses(format('update public.first_party_media set revoked_at = null, revoked_reason = null where id = %L', v_media), 'a revocation is final');
  perform test.become(v_mod);
  perform public.moderate_content(v_hi, 'restore');
  perform test.refuses(format('select public.moderate_content(%L, %L)', v_hi, 'approve'), 'a revoked file cannot be published again');
  perform test.ok(public.editorial_ledger_valid(v_hi), 'the ledger is still intact');

  -- ------------------------------------------------ housekeeping -------
  perform test.become_service();
  r := public.intake_open_batch(v_claude_t, 'batch-key-9', b, jsonb_build_array(pg_temp.manifest('claude-original-nine', 1, 'claude', e)));
  v_sub := (r #>> '{items,0,submissionId}')::uuid;
  perform public.intake_file_stored(v_claude_t, v_sub, 'media');
  update public.intake_submissions set expires_at = now() - interval '1 minute' where id = v_sub;
  perform test.refuses(format('select public.intake_file_stored(%L, %L, %L)', v_claude_t, v_sub, 'captions'), 'an expired upload takes no more files');
  perform test.equals(cardinality(public.intake_expire()), 1, 'only the files that were stored are listed for deletion');
  r := public.intake_open_batch(v_claude_t, 'batch-key-10', b, jsonb_build_array(pg_temp.manifest('claude-original-nine', 1, 'claude', e)));
  perform test.equals(r #>> '{items,0,state}', 'receiving', 'an expired submission can be opened again');

  -- Ordinary link cards pass the same editorial gate.
  perform test.become(v_mod);
  v_card := public.create_card('an-ordinary-link-card', (select id from public.topics where slug = 'or-topic'), 'https://www.gutenberg.org/ebooks/216',
    'Project Gutenberg', 'An ordinary link card title', 'A summary of this card that is long enough to satisfy the forty character floor.', array['A takeaway.'], 'Do the suggested thing.');
  perform test.refuses(format('select public.create_card(%L, %L, %L, %L, %L, %L, array[%L], %L)', 'another-link-card', (select id from public.topics where slug = 'or-topic'),
    'https://www.gutenberg.org/ebooks/216', 'Project Gutenberg', 'An ordinary link card title', 'A summary of this card that is long enough to satisfy the forty character floor.', 'A takeaway.', 'Do the suggested thing.'),
    'two link cards still cannot share a source');
  perform test.become_service();
  perform public.record_link_check(v_card, true);
  perform test.become(v_mod);
  perform test.refuses(format('select public.moderate_content(%L, %L)', v_card, 'approve'), 'a link card nobody has reviewed cannot be published');
  perform test.review(v_card);
  perform public.moderate_content(v_card, 'approve');
  perform test.equals((select status::text from public.content_items where id = v_card), 'published', 'and one that has been reviewed can');
end;
$$;
