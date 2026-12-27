-- The spending limit and the privacy of AI call records.
do $$
declare
  v_admin uuid; v_mod uuid; v_user uuid; v_other uuid;
  v_id uuid; v_second uuid;
  h constant text := repeat('a', 64);
begin
  perform test.reset();
  v_admin := test.create_user('mc-admin@example.com');
  v_mod := test.create_user('mc-mod@example.com');
  v_user := test.create_user('mc-user@example.com');
  v_other := test.create_user('mc-other@example.com');
  perform test.become_service();
  insert into public.user_roles (user_id, role) values (v_admin, 'admin'), (v_mod, 'moderator');

  perform test.ok(public.reserve_model_call('explain_card', 'anthropic', 'a-model', '1', h, 0.10, 0) is null,
    'a budget of zero, the default, allows nothing');
  perform test.ok(public.reserve_model_call('explain_card', 'anthropic', 'a-model', '1', h, 0.10, null) is null,
    'a missing budget allows nothing');
  v_id := public.reserve_model_call('explain_card', 'anthropic', 'a-model', '1', h, 0.10, 0.25);
  v_second := public.reserve_model_call('explain_card', 'anthropic', 'a-model', '1', h, 0.10, 0.25);
  perform test.ok(v_id is not null and v_second is not null, 'calls within the budget are allowed');
  perform test.ok(public.reserve_model_call('explain_card', 'anthropic', 'a-model', '1', h, 0.10, 0.25) is null,
    'unsettled calls count at their worst case, so the third is refused');

  perform public.settle_model_call(v_id, 'accepted', 0.02, 900, 300, 'The reply.', '{}');
  perform test.ok(public.reserve_model_call('explain_card', 'anthropic', 'a-model', '1', h, 0.10, 0.25) is not null,
    'the unspent part of a settled call is given back');
  perform public.settle_model_call(v_second, 'failed', null, null, null, null, array['timeout']);
  perform test.equals((select cost_usd from public.model_calls where id = v_second), 0.10,
    'a lost reply keeps its worst-case cost');
  perform test.refuses(format('select public.settle_model_call(%L, %L, 0, 0, 0, null, null)', v_id, 'accepted'),
    'a call is settled once');
  update public.model_calls set created_at = now() - interval '2 days';
  perform test.ok(public.reserve_model_call('explain_card', 'anthropic', 'a-model', '1', h, 0.10, 0.25) is not null,
    'the budget is per day');

  perform test.become(v_admin);
  perform test.ok((select count(*) from public.model_calls) >= 4, 'an administrator can audit every call');
  perform test.refuses('insert into public.model_calls (feature, provider, model, prompt_version, request_sha256, cost_usd) values (''explain_card'', ''x_provider'', ''model'', ''1'', repeat(''a'', 64), 0)',
    'and cannot write to the record');
  perform test.become(v_mod);
  perform test.equals((select count(*)::int from public.model_calls), 0, 'a moderator cannot read it');
  perform test.become(v_user);
  perform test.equals((select count(*)::int from public.model_calls), 0, 'one person cannot read it');
  perform test.refuses(format('select public.reserve_model_call(%L, %L, %L, %L, %L, 0.01, 100)', 'explain_card', 'anthropic', 'a-model', '1', h),
    'nobody signed in can reserve a call');
  perform test.become(v_other);
  perform test.equals((select count(*)::int from public.model_calls), 0, 'nor can another person');
  perform test.become_anonymous();
  perform test.refuses('select count(*) from public.model_calls', 'nor somebody signed out');
end;
$$;
