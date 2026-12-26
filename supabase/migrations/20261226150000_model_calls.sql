-- The record and the spending limit for calls to a hosted AI model.
--
-- Nothing calls a model today. When one is switched on, a call must first
-- reserve its worst-case cost against the day's budget, in one place, so any
-- number of servers together cannot spend more than the limit. What came back
-- is kept with the verdict of the evidence checks. No row says who a learner
-- is: calls are made for staff drafting, and hold no personal data.

create table public.model_calls (
  id uuid primary key default gen_random_uuid(),
  feature text not null check (feature ~ '^[a-z_]{3,40}$'),
  provider text not null check (provider ~ '^[a-z_]{3,40}$'),
  model text not null check (char_length(model) between 3 and 80),
  prompt_version text not null check (char_length(prompt_version) between 1 and 40),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  status text not null default 'reserved' check (status in ('reserved', 'accepted', 'rejected', 'failed')),
  -- Until it is settled a call counts at its worst case, and stays there if
  -- the reply was lost, because the provider may still have charged for it.
  cost_usd numeric(10, 6) not null check (cost_usd >= 0),
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  response text check (char_length(response) <= 20000),
  reasons text[] not null default '{}',
  created_at timestamptz not null default now(),
  settled_at timestamptz
);
create index model_calls_created_idx on public.model_calls (created_at);

alter table public.model_calls enable row level security;
revoke all on public.model_calls from public, anon, authenticated;
create policy model_calls_select_admin on public.model_calls for select to authenticated
  using (public.has_role('admin'));
grant select on public.model_calls to authenticated;

create function public.reserve_model_call(
  p_feature text, p_provider text, p_model text, p_prompt_version text,
  p_request_sha256 text, p_worst_case_usd numeric, p_daily_budget_usd numeric
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  -- One at a time, or two calls could both see the last of the budget.
  perform pg_advisory_xact_lock(hashtextextended('model_calls_budget', 0));
  if p_worst_case_usd is null or p_daily_budget_usd is null or p_worst_case_usd <= 0
     or p_worst_case_usd + coalesce((
       select sum(cost_usd) from public.model_calls
       where created_at >= date_trunc('day', now() at time zone 'utc') at time zone 'utc'), 0) > p_daily_budget_usd then
    return null;
  end if;
  insert into public.model_calls (feature, provider, model, prompt_version, request_sha256, cost_usd)
  values (p_feature, p_provider, p_model, p_prompt_version, p_request_sha256, p_worst_case_usd)
  returning id into v_id;
  return v_id;
end;
$$;

create function public.settle_model_call(
  p_id uuid, p_status text, p_cost_usd numeric, p_input_tokens integer, p_output_tokens integer,
  p_response text, p_reasons text[]
) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('accepted', 'rejected', 'failed') then
    raise exception 'invalid: Unknown outcome.';
  end if;
  update public.model_calls
  set status = p_status, cost_usd = coalesce(p_cost_usd, cost_usd), input_tokens = p_input_tokens,
      output_tokens = p_output_tokens, response = left(p_response, 20000),
      reasons = coalesce(p_reasons, '{}'), settled_at = now()
  where id = p_id and settled_at is null;
  if not found then
    raise exception 'conflict: That call is already settled.';
  end if;
end;
$$;

revoke all on function public.reserve_model_call(text, text, text, text, text, numeric, numeric) from public, anon, authenticated;
revoke all on function public.settle_model_call(uuid, text, numeric, integer, integer, text, text[]) from public, anon, authenticated;
grant execute on function public.reserve_model_call(text, text, text, text, text, numeric, numeric) to service_role;
grant execute on function public.settle_model_call(uuid, text, numeric, integer, integer, text, text[]) to service_role;
