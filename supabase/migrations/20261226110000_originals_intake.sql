-- VSHARES Originals: first-party media, from a producer's upload to release.
--
--   producer -> submission + files -> checks -> draft card + immutable media row
--            -> human review (existing ledger) -> release approval -> publisher
--
-- What this file guarantees, whatever the application does:
--   * A producer credential can hand work in and read its own status. Nothing
--     else: it is not an account, holds no role and reaches no table.
--   * Accepting a submission only ever creates a DRAFT revision.
--   * Media is bound to one immutable card revision and one set of hashes, so
--     an approval covers exactly those bytes and that text. Any change is a new
--     revision, which has no approvals.
--   * A first-party card cannot become published, by any route, unless
--     app.release_blockers() is empty. A trigger enforces it, so the moderation
--     button and the automated publisher meet the same gate.
--   * Intake and the publisher are off until an administrator turns them on.
--
-- Additive: no existing row is changed.

create type public.intake_state as enum
  ('receiving', 'queued', 'checking', 'in_review', 'quarantined', 'failed', 'expired');
create type public.original_kind as enum ('video', 'image');

-- ----------------------------------------------------------- producers --

create table public.producers (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 2 and 40),
  display_name text not null check (char_length(btrim(display_name)) between 2 and 80),
  -- The person behind the producer, when there is one. They may use the studio
  -- page, and their own approval never counts towards their own work.
  user_id uuid unique references auth.users (id) on delete set null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.producer_credentials (
  id uuid primary key default gen_random_uuid(),
  producer_id uuid not null references public.producers (id) on delete cascade,
  label text not null check (char_length(btrim(label)) between 2 and 80),
  -- SHA-256 of the token. The token itself is shown once and never stored.
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null,
  revoked_at timestamptz,
  last_used_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint credential_short_lived check (expires_at <= created_at + interval '90 days')
);

create index producer_credentials_producer_idx on public.producer_credentials (producer_id);

-- ------------------------------------------------------------ controls --

create table public.release_controls (
  only_row boolean primary key default true check (only_row),
  intake_enabled boolean not null default false,
  publisher_enabled boolean not null default false,
  -- Stops the publisher, manual release and public media access at once.
  emergency_stop boolean not null default false,
  updated_by uuid references auth.users (id) on delete set null,
  updated_at timestamptz not null default now()
);

insert into public.release_controls default values;

-- --------------------------------------------------------- submissions --

create table public.intake_batches (
  id uuid primary key default gen_random_uuid(),
  producer_id uuid not null references public.producers (id) on delete cascade,
  idempotency_key text not null check (idempotency_key ~ '^[A-Za-z0-9._:-]{8,100}$'),
  request_sha256 text not null check (request_sha256 ~ '^[0-9a-f]{64}$'),
  response jsonb,
  created_at timestamptz not null default now(),
  unique (producer_id, idempotency_key)
);

create table public.intake_submissions (
  id uuid primary key default gen_random_uuid(),
  batch_id uuid not null references public.intake_batches (id) on delete cascade,
  producer_id uuid not null references public.producers (id) on delete cascade,
  content_key text not null check (content_key ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(content_key) between 8 and 90),
  revision integer not null check (revision between 1 and 10000),
  manifest jsonb not null,
  manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  media_sha256 text not null check (media_sha256 ~ '^[0-9a-f]{64}$'),
  series_id text,
  episode integer,
  state public.intake_state not null default 'receiving',
  -- The job: one row is one unit of work, claimed under a lease so a worker
  -- that dies hands it back.
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_id uuid,
  lease_until timestamptz,
  last_error text check (last_error is null or char_length(last_error) <= 500),
  report jsonb,
  content_id uuid references public.content_items (id) on delete set null,
  content_version_id uuid references public.content_versions (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  unique (content_key, manifest_sha256)
);

create trigger intake_submissions_set_updated_at
before update on public.intake_submissions
for each row execute function app.set_updated_at();

create index intake_submissions_batch_idx on public.intake_submissions (batch_id);
create index intake_submissions_producer_idx on public.intake_submissions (producer_id, created_at desc);
create index intake_submissions_work_idx on public.intake_submissions (next_attempt_at)
where state in ('queued', 'checking');
create index intake_submissions_content_idx on public.intake_submissions (content_id);
create index intake_submissions_media_idx on public.intake_submissions (media_sha256);

create table public.intake_files (
  submission_id uuid not null references public.intake_submissions (id) on delete cascade,
  role text not null check (role in ('media', 'captions', 'poster')),
  mime text not null,
  bytes bigint not null check (bytes between 1 and 52428800),
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  storage_key text not null unique,
  stored_at timestamptz,
  primary key (submission_id, role)
);

-- ----------------------------------------------------- published media --

create table public.first_party_media (
  id uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.content_items (id) on delete cascade,
  content_version_id uuid not null unique references public.content_versions (id) on delete cascade,
  submission_id uuid references public.intake_submissions (id) on delete set null,
  producer_id uuid references public.producers (id) on delete set null,
  kind public.original_kind not null,
  storage_key text not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  mime text not null check (mime in ('video/mp4', 'image/png', 'image/jpeg', 'image/webp')),
  bytes bigint not null check (bytes > 0),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  duration_seconds numeric(8, 3),
  captions_key text,
  captions_sha256 text,
  poster_key text,
  poster_sha256 text,
  poster_mime text,
  alt_text text not null check (char_length(btrim(alt_text)) between 20 and 1000),
  transcript text not null,
  language text not null,
  series_name text,
  episode integer,
  -- What the public is told: credits, quotes, rights, AI use, fiction, sources.
  disclosure jsonb not null,
  manifest_sha256 text not null check (manifest_sha256 ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now(),
  revoked_at timestamptz,
  revoked_by uuid references auth.users (id) on delete set null,
  revoked_reason text check (revoked_reason is null or char_length(btrim(revoked_reason)) between 3 and 500),
  constraint first_party_video_is_accessible check (
    kind <> 'video' or (duration_seconds > 0 and captions_key is not null and captions_sha256 is not null)
  ),
  constraint first_party_revocation_is_explained check ((revoked_at is null) = (revoked_reason is null))
);

create index first_party_media_content_idx on public.first_party_media (content_id);

-- The bytes and words under review never change. The one permitted change is a
-- single, final revocation (and clearing a deleted account's name).
create or replace function app.first_party_media_immutable()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_fixed constant text[] := array['revoked_at', 'revoked_by', 'revoked_reason', 'submission_id', 'producer_id'];
begin
  if to_jsonb(new) - v_fixed is distinct from to_jsonb(old) - v_fixed then
    raise exception 'first_party_media is immutable: submit a new revision';
  end if;
  if old.revoked_at is not null
     and (new.revoked_at is distinct from old.revoked_at or new.revoked_reason is distinct from old.revoked_reason) then
    raise exception 'first_party_media: a revocation is final';
  end if;
  if (new.submission_id is distinct from old.submission_id and new.submission_id is not null)
     or (new.producer_id is distinct from old.producer_id and new.producer_id is not null) then
    raise exception 'first_party_media is immutable: submit a new revision';
  end if;
  return new;
end;
$$;

create trigger first_party_media_no_change
before update on public.first_party_media
for each row execute function app.first_party_media_immutable();

-- Two episodes may teach from the same source, so the one-card-per-link rule
-- applies to cards about other people's resources, not to our own work.
drop index public.content_items_source_url_idx;
create unique index content_items_source_url_idx
on public.content_items (lower(source_url))
where status in ('draft', 'pending', 'published') and origin <> 'creator';

-- --------------------------------------------------- release approvals --

-- The explicit release scope: an administrator names one card, one revision
-- and one file hash. The publisher can release nothing that is not listed here.
create table public.release_approvals (
  id uuid primary key default gen_random_uuid(),
  content_id uuid not null references public.content_items (id) on delete cascade,
  content_version_id uuid not null references public.content_versions (id) on delete cascade,
  media_sha256 text not null check (media_sha256 ~ '^[0-9a-f]{64}$'),
  approved_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  cancelled_at timestamptz,
  released_at timestamptz,
  last_result text check (last_result is null or char_length(last_result) <= 500),
  constraint release_approval_expires check (expires_at <= created_at + interval '30 days')
);

create unique index release_approvals_one_open
on public.release_approvals (content_version_id)
where cancelled_at is null and released_at is null;
create index release_approvals_content_idx on public.release_approvals (content_id);

-- ------------------------------------------------------------ the gate --

-- Everything standing between a first-party card and the public. Empty means
-- it may be released. The names are stable: the interface and tests use them.
create or replace function app.release_blockers(
  p_content_id uuid, p_version_id uuid, p_link_checked_at timestamptz
)
returns text[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_media public.first_party_media;
  v_high boolean;
  v_author uuid;
  v_producer_user uuid;
  v_out text[] := '{}';
begin
  if (select emergency_stop from public.release_controls) then
    v_out := v_out || 'emergency_stop'::text;
  end if;

  select * into v_media from public.first_party_media where content_version_id = p_version_id;
  if v_media.id is null then
    return v_out || 'no_media_for_this_revision'::text;
  end if;
  if v_media.revoked_at is not null then
    v_out := v_out || 'media_revoked'::text;
  end if;
  if (v_media.disclosure -> 'rights' ->> 'confirmed') is distinct from 'true' then
    v_out := v_out || 'rights_not_confirmed'::text;
  end if;
  if p_link_checked_at is null then
    v_out := v_out || 'source_link_not_checked'::text;
  end if;

  select is_high_impact, submitted_by into v_high, v_author from public.content_items where id = p_content_id;
  select user_id into v_producer_user from public.producers where id = v_media.producer_id;

  -- The existing quorum, counting only people who did not make the work.
  if (
    select count(distinct d.reviewer_id) from public.editorial_decisions d
    where d.content_version_id = p_version_id and d.decision = 'approve'
      and d.reviewer_id is distinct from v_author
      and d.reviewer_id is distinct from v_producer_user
  ) < (case when v_high then 2 else 1 end) then
    v_out := v_out || 'needs_independent_approval'::text;
  end if;

  -- A reviewer whose latest word on this revision is not "approve" objects.
  if exists (
    select 1 from (
      select distinct on (d.reviewer_id) d.decision
      from public.editorial_decisions d
      where d.content_version_id = p_version_id
      order by d.reviewer_id, d.seq desc
    ) latest where latest.decision <> 'approve'
  ) then
    v_out := v_out || 'open_objection'::text;
  end if;

  if not app.editorial_ledger_intact(p_content_id) then
    v_out := v_out || 'ledger_broken'::text;
  end if;

  return v_out;
end;
$$;

create or replace function app.guard_first_party_release()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_blockers text[];
begin
  -- Ordinary link cards are untouched by this rule.
  if new.origin <> 'creator'
     and not exists (select 1 from public.first_party_media where content_id = new.id) then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'published' and new.status = 'published'
     and new.current_version_id is distinct from old.current_version_id then
    -- The words or the file changed under a live card: it leaves the public
    -- until the new revision has been reviewed.
    new.status := 'pending';
    new.published_at := null;
    return new;
  end if;

  if new.status = 'published' and (tg_op = 'INSERT' or old.status <> 'published') then
    v_blockers := app.release_blockers(new.id, new.current_version_id, new.link_checked_at);
    if cardinality(v_blockers) > 0 then
      raise exception 'first-party release blocked: %', array_to_string(v_blockers, ', ');
    end if;
  end if;

  return new;
end;
$$;

create trigger content_items_first_party_gate
before insert or update on public.content_items
for each row execute function app.guard_first_party_release();

-- What the public may play: the current revision of a published card, not
-- revoked, with no emergency stop. Changing any of those ends access at once.
create or replace function app.media_is_public(p_content_id uuid, p_version_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.content_items c
    where c.id = p_content_id and c.status = 'published' and c.current_version_id = p_version_id
  ) and not (select emergency_stop from public.release_controls);
$$;

-- ------------------------------------------------- shared moderation --

-- The body of moderate_content, taking the responsible person as a parameter,
-- so the publisher runs the same governed step rather than a copy of it.
-- Behaviour for moderators is unchanged.
create or replace function app.apply_moderation(
  p_actor uuid, p_content_id uuid, p_action public.moderation_action, p_reason text, p_via text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.content_items;
begin
  select * into v_item from public.content_items where id = p_content_id for update;

  if v_item.id is null then
    raise exception 'moderate_content: no such card';
  end if;

  if p_action = 'approve' then
    if v_item.current_version_id is null then
      raise exception 'moderate_content: a card needs a version before it can be published';
    end if;
    -- Finance, health and legal content is never approved by the person who
    -- wrote or submitted it.
    if v_item.is_high_impact and v_item.submitted_by is not distinct from p_actor then
      raise exception 'moderate_content: high-impact content needs a reviewer who did not submit it';
    end if;
    if v_item.link_checked_at is null then
      raise exception 'moderate_content: the source link has not been checked (run the link checker first)';
    end if;
    update public.content_items
    set status = 'published', reviewed_by = p_actor, reviewed_at = now(),
        published_at = coalesce(published_at, now()), rejection_reason = null
    where id = p_content_id;
  elsif p_action = 'reject' then
    if p_reason is null then
      raise exception 'moderate_content: a rejection needs a reason';
    end if;
    update public.content_items
    set status = 'rejected', reviewed_by = p_actor, reviewed_at = now(), rejection_reason = p_reason
    where id = p_content_id;
  elsif p_action = 'archive' then
    if p_reason is null then
      raise exception 'moderate_content: archiving needs a reason';
    end if;
    update public.content_items
    set status = 'archived', reviewed_by = p_actor, reviewed_at = now()
    where id = p_content_id;
  elsif p_action = 'restore' then
    update public.content_items
    set status = 'pending', rejection_reason = null, published_at = null
    where id = p_content_id;
  else
    raise exception 'moderate_content: % is not a status change', p_action;
  end if;

  insert into public.moderation_actions (content_id, actor_id, action, reason)
  values (p_content_id, p_actor, p_action, p_reason);

  perform app.audit('card.' || p_action::text, 'content_item', p_content_id::text,
    jsonb_build_object('reason', p_reason)
    || case when p_via is null then '{}'::jsonb else jsonb_build_object('via', p_via) end);
end;
$$;

create or replace function public.moderate_content(
  p_content_id uuid, p_action public.moderation_action, p_reason text default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_staff() then
    raise exception 'moderate_content: moderator access required';
  end if;
  perform app.apply_moderation(app.current_user_id(), p_content_id, p_action, p_reason, null);
end;
$$;

-- --------------------------------------------------- producer functions --
-- Executable by the server only, and each one authenticates the token itself:
-- the application cannot act for a producer without presenting a live one.

create or replace function app.token_hash(p_token text)
returns text
language sql
immutable
set search_path = ''
as $$
  select encode(sha256(convert_to(coalesce(p_token, ''), 'UTF8')), 'hex');
$$;

create or replace function app.producer_for_token(p_token text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer uuid;
begin
  update public.producer_credentials c
  set last_used_at = now()
  from public.producers p
  where c.token_hash = app.token_hash(p_token) and c.revoked_at is null and c.expires_at > now()
    and p.id = c.producer_id and p.active
  returning p.id into v_producer;

  if v_producer is null then
    raise exception 'intake: credential not accepted';
  end if;
  return v_producer;
end;
$$;

create or replace function app.new_credential(
  p_producer uuid, p_label text, p_lifetime interval, p_by uuid
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  -- Two version-4 UUIDs from the server's strong random source: 244 bits.
  v_token text := 'vsi_' || replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
begin
  insert into public.producer_credentials (producer_id, label, token_hash, expires_at, created_by)
  values (p_producer, p_label, app.token_hash(v_token), now() + p_lifetime, p_by);
  return v_token;
end;
$$;

create or replace function public.intake_whoami(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer uuid := app.producer_for_token(p_token);
begin
  return (select jsonb_build_object('producerId', p.id, 'producer', p.slug,
      'intakeEnabled', c.intake_enabled and not c.emergency_stop)
    from public.producers p, public.release_controls c where p.id = v_producer);
end;
$$;

create or replace function app.submission_json(p_id uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'submissionId', s.id, 'contentId', s.content_key, 'revision', s.revision, 'state', s.state,
    'manifestSha256', s.manifest_sha256, 'attempts', s.attempts, 'lastError', s.last_error,
    'report', s.report, 'expiresAt', s.expires_at, 'createdAt', s.created_at,
    'files', (select jsonb_object_agg(f.role, jsonb_build_object('stored', f.stored_at is not null, 'bytes', f.bytes, 'sha256', f.sha256))
              from public.intake_files f where f.submission_id = s.id))
  from public.intake_submissions s where s.id = p_id;
$$;

-- Opens one item. Raises a message starting "conflict:" for anything the
-- producer has to resolve.
create or replace function app.intake_open_item(p_producer uuid, p_batch uuid, p_item jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  m jsonb := p_item -> 'manifest';
  v_key text := m ->> 'content_id';
  v_sha text := p_item ->> 'manifestSha256';
  v_media_sha text := m #>> '{files,media,sha256}';
  v_series text := m #>> '{series,id}';
  v_episode integer := (m #>> '{series,episode}')::integer;
  v_id uuid;
  v_role text;
  v_file jsonb;
begin
  if (m ->> 'producer') is distinct from (select slug from public.producers where id = p_producer) then
    raise exception 'conflict: the manifest names a different producer from this credential';
  end if;

  -- One decision at a time per item, per file and per series.
  perform pg_advisory_xact_lock(hashtext('vshares.intake'), hashtext(v_key));
  perform pg_advisory_xact_lock(hashtext('vshares.intake.media'), hashtext(v_media_sha));
  if v_series is not null then
    perform pg_advisory_xact_lock(hashtext('vshares.intake.series'), hashtext(v_series));
  end if;

  if not exists (
    select 1 from public.topics t join public.categories c on c.id = t.category_id
    where t.slug = m ->> 'topic' and c.slug = m ->> 'category' and t.archived_at is null and c.archived_at is null
  ) then
    raise exception 'conflict: no live topic "%" in category "%"', m ->> 'topic', m ->> 'category';
  end if;

  -- The same manifest again is the same submission, unless it ran out of time.
  select id into v_id from public.intake_submissions where content_key = v_key and manifest_sha256 = v_sha;
  if v_id is not null then
    if (select producer_id from public.intake_submissions where id = v_id) <> p_producer then
      raise exception 'conflict: this content_id belongs to another producer';
    end if;
    if (select state from public.intake_submissions where id = v_id) = 'expired' then
      update public.intake_submissions
      set state = 'receiving', batch_id = p_batch, attempts = 0, report = null, last_error = null,
          expires_at = now() + interval '24 hours'
      where id = v_id;
      return app.submission_json(v_id) || '{"duplicate": false}'::jsonb;
    end if;
    return app.submission_json(v_id) || '{"duplicate": true}'::jsonb;
  end if;

  if exists (select 1 from public.intake_submissions where content_key = v_key and producer_id <> p_producer) then
    raise exception 'conflict: this content_id belongs to another producer';
  end if;
  if exists (select 1 from public.content_items where slug = v_key and origin <> 'creator') then
    raise exception 'conflict: this content_id is already used by a catalogue card';
  end if;
  if exists (
    select 1 from public.intake_submissions
    where content_key = v_key and revision >= (m ->> 'revision')::integer
      and state in ('receiving', 'queued', 'checking', 'in_review')
  ) then
    raise exception 'conflict: raise "revision" above the one already submitted for this content_id';
  end if;
  if exists (
    select 1 from public.intake_submissions
    where media_sha256 = v_media_sha and content_key <> v_key and state <> 'expired'
  ) then
    raise exception 'conflict: this exact media file was already submitted under another content_id';
  end if;
  if v_series is not null and exists (
    select 1 from public.intake_submissions
    where series_id = v_series and content_key <> v_key and state <> 'expired'
      and (producer_id <> p_producer or episode = v_episode)
  ) then
    raise exception 'conflict: that series belongs to another producer, or that episode number is taken';
  end if;

  insert into public.intake_submissions (
    batch_id, producer_id, content_key, revision, manifest, manifest_sha256, media_sha256, series_id, episode
  )
  values (p_batch, p_producer, v_key, (m ->> 'revision')::integer, m, v_sha, v_media_sha, v_series, v_episode)
  returning id into v_id;

  for v_role, v_file in select key, value from jsonb_each(m -> 'files') where jsonb_typeof(value) = 'object' loop
    insert into public.intake_files (submission_id, role, mime, bytes, sha256, storage_key)
    values (v_id, v_role, v_file ->> 'mime', (v_file ->> 'bytes')::bigint, v_file ->> 'sha256',
      'intake/' || v_id || '/' || v_role || '-' || (v_file ->> 'sha256'));
  end loop;

  perform app.audit('intake.submitted', 'intake_submission', v_id::text,
    jsonb_build_object('content_id', v_key, 'revision', m -> 'revision', 'producer', m -> 'producer', 'manifest_sha256', v_sha));
  return app.submission_json(v_id) || '{"duplicate": false}'::jsonb;
end;
$$;

create or replace function public.intake_open_batch(
  p_token text, p_idempotency_key text, p_request_sha256 text, p_items jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer uuid := app.producer_for_token(p_token);
  v_batch public.intake_batches;
  v_item jsonb;
  v_results jsonb := '[]'::jsonb;
begin
  if not (select intake_enabled and not emergency_stop from public.release_controls) then
    raise exception 'intake: closed';
  end if;

  perform pg_advisory_xact_lock(hashtext('vshares.intake.batch'), hashtext(v_producer::text || p_idempotency_key));
  select * into v_batch from public.intake_batches
  where producer_id = v_producer and idempotency_key = p_idempotency_key;

  if v_batch.id is not null then
    if v_batch.request_sha256 <> p_request_sha256 then
      raise exception 'conflict: this idempotency key was used for a different batch';
    end if;
    return v_batch.response;
  end if;

  insert into public.intake_batches (producer_id, idempotency_key, request_sha256)
  values (v_producer, p_idempotency_key, p_request_sha256) returning * into v_batch;

  -- One bad item does not sink the rest of the batch.
  for v_item in select value from jsonb_array_elements(p_items) loop
    begin
      v_results := v_results || jsonb_build_array(app.intake_open_item(v_producer, v_batch.id, v_item));
    exception when raise_exception then
      if sqlerrm not like 'conflict: %' then
        raise;
      end if;
      v_results := v_results || jsonb_build_array(jsonb_build_object(
        'contentId', v_item #>> '{manifest,content_id}', 'state', 'refused', 'reason', substr(sqlerrm, 11)));
    end;
  end loop;

  update public.intake_batches
  set response = jsonb_build_object('batchId', id, 'items', v_results)
  where id = v_batch.id returning * into v_batch;
  return v_batch.response;
end;
$$;

create or replace function public.intake_file_slot(p_token text, p_submission_id uuid, p_role text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer uuid := app.producer_for_token(p_token);
begin
  return (
    select jsonb_build_object('mime', f.mime, 'bytes', f.bytes, 'sha256', f.sha256, 'storageKey', f.storage_key,
      'stored', f.stored_at is not null,
      'open', s.state = 'receiving' and s.expires_at > now()
        and (select intake_enabled and not emergency_stop from public.release_controls))
    from public.intake_files f join public.intake_submissions s on s.id = f.submission_id
    where f.submission_id = p_submission_id and f.role = p_role and s.producer_id = v_producer
  );
end;
$$;

create or replace function public.intake_file_stored(p_token text, p_submission_id uuid, p_role text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer uuid := app.producer_for_token(p_token);
begin
  update public.intake_files f set stored_at = coalesce(f.stored_at, now())
  from public.intake_submissions s
  where f.submission_id = p_submission_id and f.role = p_role
    and s.id = f.submission_id and s.producer_id = v_producer and s.state = 'receiving' and s.expires_at > now();
  if not found then
    raise exception 'conflict: this submission is no longer receiving files';
  end if;
end;
$$;

create or replace function public.intake_complete(p_token text, p_submission_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer uuid := app.producer_for_token(p_token);
  v_sub public.intake_submissions;
begin
  select * into v_sub from public.intake_submissions
  where id = p_submission_id and producer_id = v_producer for update;
  if v_sub.id is null then
    return null;
  end if;
  if v_sub.state = 'receiving' then
    if v_sub.expires_at <= now() then
      raise exception 'conflict: this submission has expired; submit the batch again';
    end if;
    if exists (select 1 from public.intake_files where submission_id = v_sub.id and stored_at is null) then
      raise exception 'conflict: upload every file named in the manifest first';
    end if;
    update public.intake_submissions set state = 'queued', next_attempt_at = now() where id = v_sub.id;
  end if;
  -- Any later state: completing twice is harmless and reports where it is.
  return app.submission_json(v_sub.id);
end;
$$;

create or replace function public.intake_status(p_token text, p_submission_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer uuid := app.producer_for_token(p_token);
begin
  return (
    select coalesce(jsonb_agg(app.submission_json(s.id) order by s.created_at desc), '[]'::jsonb)
    from (select id, created_at from public.intake_submissions
          where producer_id = v_producer and (p_submission_id is null or id = p_submission_id)
          order by created_at desc limit 50) s
  );
end;
$$;

-- The studio page. The signed-in person linked to a producer gets a one-hour
-- credential, and from there uses exactly the same interface as everyone else.
create or replace function public.open_studio_session()
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_producer uuid;
begin
  select id into v_producer from public.producers
  where user_id = app.current_user_id() and active and not app.is_guest();
  if v_producer is null then
    raise exception 'open_studio_session: this account is not linked to a producer';
  end if;
  delete from public.producer_credentials
  where producer_id = v_producer and label = 'studio session' and expires_at < now();
  return app.new_credential(v_producer, 'studio session', interval '1 hour', app.current_user_id());
end;
$$;

create or replace function public.my_producer()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object('slug', slug, 'displayName', display_name)
  from public.producers where user_id = app.current_user_id() and active and not app.is_guest();
$$;

-- ----------------------------------------------------- worker functions --

create or replace function public.intake_claim(p_lease_seconds integer default 300)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub public.intake_submissions;
begin
  if (select emergency_stop from public.release_controls) then
    return null;
  end if;

  -- A worker that died five times on the same item is not going to manage it.
  update public.intake_submissions
  set state = 'failed', lease_id = null, lease_until = null,
      last_error = coalesce(last_error, 'the checking job stopped without finishing')
  where state = 'checking' and lease_until < now() and attempts >= 5;

  update public.intake_submissions s
  set state = 'checking', attempts = attempts + 1, lease_id = gen_random_uuid(),
      lease_until = now() + make_interval(secs => greatest(p_lease_seconds, 1))
  where s.id = (
    select id from public.intake_submissions
    where (state = 'queued' and next_attempt_at <= now()) or (state = 'checking' and lease_until < now())
    order by next_attempt_at, created_at limit 1 for update skip locked
  )
  returning * into v_sub;
  if v_sub.id is null then
    return null;
  end if;

  return jsonb_build_object(
    'submissionId', v_sub.id, 'leaseId', v_sub.lease_id, 'attempt', v_sub.attempts, 'manifest', v_sub.manifest,
    'files', (select jsonb_object_agg(role, jsonb_build_object('storageKey', storage_key, 'bytes', bytes, 'sha256', sha256))
              from public.intake_files where submission_id = v_sub.id),
    'otherTitles', (select coalesce(jsonb_agg(v.title), '[]'::jsonb)
      from public.content_items c join public.content_versions v on v.id = c.current_version_id
      where c.slug <> v_sub.content_key and c.status in ('draft', 'pending', 'published')));
end;
$$;

create or replace function app.accept_submission(p_sub public.intake_submissions, p_high_impact boolean, p_measured jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  m jsonb := p_sub.manifest;
  v_author uuid;
  v_topic uuid;
  v_category_high boolean;
  v_item public.content_items;
  v_version uuid;
  v_no integer;
  v_source jsonb := m -> 'sources' -> 0;
  v_minutes integer;
begin
  perform pg_advisory_xact_lock(hashtext('vshares.intake'), hashtext(p_sub.content_key));

  if exists (select 1 from public.intake_submissions
             where content_key = p_sub.content_key and state = 'in_review' and revision >= p_sub.revision) then
    raise exception 'conflict: a newer revision has already been accepted';
  end if;

  select user_id into v_author from public.producers where id = p_sub.producer_id;
  select t.id, c.is_high_impact into v_topic, v_category_high
  from public.topics t join public.categories c on c.id = t.category_id
  where t.slug = m ->> 'topic' and c.slug = m ->> 'category';
  if v_topic is null then
    raise exception 'conflict: the topic no longer exists';
  end if;

  v_minutes := greatest(1, ceil(coalesce((p_measured ->> 'durationSeconds')::numeric, 60) / 60))::integer;
  select * into v_item from public.content_items where slug = p_sub.content_key for update;

  if v_item.id is null then
    insert into public.content_items (
      slug, kind, origin, status, primary_topic_id, format, level, estimated_minutes,
      source_url, is_ai_assisted, is_high_impact, submitted_by
    )
    values (
      p_sub.content_key, case when m ->> 'kind' = 'video' then 'video' else 'article' end::public.content_kind,
      'creator', 'draft', v_topic,
      case when m ->> 'kind' = 'video' then 'video' else 'article' end::public.content_format,
      (m ->> 'level')::public.content_level, v_minutes, v_source ->> 'url',
      (m #>> '{ai_disclosure,used}')::boolean, v_category_high or p_high_impact, v_author
    )
    returning * into v_item;
  elsif v_item.origin <> 'creator' then
    raise exception 'conflict: this content_id is already used by a catalogue card';
  end if;

  select coalesce(max(version_no), 0) + 1 into v_no from public.content_versions where content_id = v_item.id;
  insert into public.content_versions (
    content_id, version_no, title, summary, takeaways, next_step, source_name, source_author, created_by
  )
  values (
    v_item.id, v_no, m ->> 'title', m ->> 'summary',
    array(select jsonb_array_elements_text(m -> 'value_learned')), m ->> 'reflection',
    v_source ->> 'publisher', v_source ->> 'author', v_author
  )
  returning id into v_version;

  insert into public.first_party_media (
    content_id, content_version_id, submission_id, producer_id, kind, storage_key, sha256, mime, bytes,
    width, height, duration_seconds, captions_key, captions_sha256, poster_key, poster_sha256, poster_mime,
    alt_text, transcript, language, series_name, episode, disclosure, manifest_sha256
  )
  select v_item.id, v_version, p_sub.id, p_sub.producer_id, (m ->> 'kind')::public.original_kind,
    f.storage_key, f.sha256, f.mime, f.bytes,
    (p_measured ->> 'width')::integer, (p_measured ->> 'height')::integer, (p_measured ->> 'durationSeconds')::numeric,
    c.storage_key, c.sha256, p.storage_key, p.sha256, p.mime,
    m ->> 'alt_text', m ->> 'transcript', m ->> 'language', m #>> '{series,name}', p_sub.episode,
    jsonb_build_object('credits', m -> 'credits', 'quotes', m -> 'quotes', 'rights', m -> 'rights',
      'ai', m -> 'ai_disclosure', 'fiction', m -> 'fiction', 'sources', m -> 'sources', 'claims', m -> 'claims',
      'noClaimsReason', m -> 'no_factual_claims_reason', 'tags', m -> 'tags', 'audience', m -> 'audience'),
    p_sub.manifest_sha256
  from public.intake_files f
  left join public.intake_files c on c.submission_id = f.submission_id and c.role = 'captions'
  left join public.intake_files p on p.submission_id = f.submission_id and p.role = 'poster'
  where f.submission_id = p_sub.id and f.role = 'media';

  -- A new revision of a live card takes it out of public (the trigger), and a
  -- withdrawn or rejected one returns to the review queue. A new source has
  -- not been checked.
  update public.content_items
  set current_version_id = v_version, primary_topic_id = v_topic, estimated_minutes = v_minutes,
      level = (m ->> 'level')::public.content_level,
      is_ai_assisted = (m #>> '{ai_disclosure,used}')::boolean,
      is_high_impact = is_high_impact or v_category_high or p_high_impact,
      link_checked_at = case when source_url = v_source ->> 'url' then link_checked_at end,
      source_url = v_source ->> 'url',
      status = case when status in ('rejected', 'archived') then 'pending' else status end,
      published_at = case when status = 'published' then published_at end,
      rejection_reason = null
  where id = v_item.id;

  insert into public.moderation_actions (content_id, actor_id, action)
  values (v_item.id, v_author, case when v_no = 1 then 'submit' else 'edit' end::public.moderation_action);

  update public.intake_submissions
  set state = 'in_review', content_id = v_item.id, content_version_id = v_version
  where id = p_sub.id;

  perform app.audit('intake.accepted', 'intake_submission', p_sub.id::text,
    jsonb_build_object('content_id', v_item.id, 'version_no', v_no, 'media_sha256', p_sub.media_sha256));
end;
$$;

create or replace function public.intake_finish(
  p_submission_id uuid, p_lease_id uuid, p_outcome text, p_report jsonb default null,
  p_high_impact boolean default false, p_measured jsonb default null, p_error text default null
)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_sub public.intake_submissions;
begin
  select * into v_sub from public.intake_submissions where id = p_submission_id for update;
  -- A worker whose lease passed to someone else has nothing left to say.
  if v_sub.id is null or v_sub.state <> 'checking' or v_sub.lease_id is distinct from p_lease_id then
    return 'lease_lost';
  end if;

  update public.intake_submissions
  set lease_id = null, lease_until = null, report = coalesce(p_report, report), last_error = left(p_error, 500)
  where id = v_sub.id;

  if p_outcome = 'accept' then
    begin
      perform app.accept_submission(v_sub, p_high_impact, p_measured);
    exception when raise_exception then
      if sqlerrm not like 'conflict: %' then
        raise;
      end if;
      update public.intake_submissions set state = 'quarantined', last_error = substr(sqlerrm, 11) where id = v_sub.id;
    end;
  elsif p_outcome = 'quarantine' then
    update public.intake_submissions set state = 'quarantined' where id = v_sub.id;
    perform app.audit('intake.quarantined', 'intake_submission', v_sub.id::text,
      jsonb_build_object('failed', p_report -> 'failed'));
  elsif p_outcome = 'retry' then
    update public.intake_submissions
    set state = case when attempts >= 5 then 'failed' else 'queued' end::public.intake_state,
        next_attempt_at = now() + make_interval(secs => 30 * power(2, attempts - 1))
    where id = v_sub.id;
  else
    raise exception 'intake_finish: unknown outcome %', p_outcome;
  end if;

  return (select state::text from public.intake_submissions where id = v_sub.id);
end;
$$;

-- Unfinished uploads go after a day and refused ones after thirty. Returns the
-- stored objects to delete; the row, its manifest and its report stay.
create or replace function public.intake_expire()
returns text[]
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_keys text[];
begin
  with gone as (
    update public.intake_submissions set state = 'expired'
    where (state = 'receiving' and expires_at < now())
       or (state in ('quarantined', 'failed') and updated_at < now() - interval '30 days')
    returning id
  ), cleared as (
    update public.intake_files f set stored_at = null
    from gone where f.submission_id = gone.id and f.stored_at is not null
    returning f.storage_key
  )
  select coalesce(array_agg(storage_key), '{}') into v_keys from cleared;
  return v_keys;
end;
$$;

-- The publisher. Off by default. Releases only revisions an administrator has
-- named, through the shared moderation step, and takes one per category in
-- turn so no subject crowds out the others.
create or replace function public.run_publisher(p_limit integer default 5)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_controls public.release_controls;
  r record;
  v_item public.content_items;
  v_results jsonb := '[]'::jsonb;
  v_result text;
  v_done integer := 0;
begin
  select * into v_controls from public.release_controls;
  if v_controls.emergency_stop then
    return jsonb_build_object('ran', false, 'reason', 'emergency_stop', 'items', v_results);
  end if;
  if not v_controls.publisher_enabled then
    return jsonb_build_object('ran', false, 'reason', 'publisher_disabled', 'items', v_results);
  end if;
  -- One run at a time.
  if not pg_try_advisory_xact_lock(hashtext('vshares.publisher')) then
    return jsonb_build_object('ran', false, 'reason', 'already_running', 'items', v_results);
  end if;

  for r in
    select a.*, row_number() over (partition by t.category_id order by a.created_at) as turn
    from public.release_approvals a
    join public.content_items c on c.id = a.content_id
    join public.topics t on t.id = c.primary_topic_id
    where a.cancelled_at is null and a.released_at is null and a.expires_at > now()
    order by turn, a.created_at
  loop
    exit when v_done >= p_limit;
    v_result := null;
    select * into v_item from public.content_items where id = r.content_id for update;

    if v_item.current_version_id is distinct from r.content_version_id
       or not exists (select 1 from public.first_party_media
                      where content_version_id = r.content_version_id and sha256 = r.media_sha256) then
      v_result := 'the approved revision or file is no longer current';
      update public.release_approvals set cancelled_at = now() where id = r.id;
    elsif r.approved_by is null
       or not exists (select 1 from public.user_roles where user_id = r.approved_by and role = 'admin') then
      v_result := 'the approving administrator no longer holds the role';
      update public.release_approvals set cancelled_at = now() where id = r.id;
    elsif v_item.status not in ('draft', 'pending') then
      v_result := 'the card is ' || v_item.status::text;
    else
      begin
        perform app.apply_moderation(r.approved_by, r.content_id, 'approve', null, 'publisher:' || r.id::text);
        update public.release_approvals set released_at = now() where id = r.id;
        v_result := 'released';
        v_done := v_done + 1;
      exception when raise_exception or check_violation then
        v_result := left(sqlerrm, 500);
      end;
    end if;

    update public.release_approvals set last_result = v_result where id = r.id;
    v_results := v_results || jsonb_build_array(jsonb_build_object('contentId', v_item.slug, 'result', v_result));
  end loop;

  return jsonb_build_object('ran', true, 'items', v_results);
end;
$$;

-- ------------------------------------------------------ staff functions --

create or replace function public.first_party_release_blockers(p_content_id uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select case when app.is_staff() then
    (select app.release_blockers(c.id, c.current_version_id, c.link_checked_at)
     from public.content_items c where c.id = p_content_id)
  end;
$$;

create or replace function public.retry_submission(p_submission_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_staff() then
    raise exception 'retry_submission: moderator access required';
  end if;
  update public.intake_submissions
  set state = 'queued', attempts = 0, next_attempt_at = now(), last_error = null
  where id = p_submission_id and state in ('quarantined', 'failed');
  if not found then
    raise exception 'retry_submission: only a quarantined or failed submission can be retried';
  end if;
  perform app.audit('intake.retried', 'intake_submission', p_submission_id::text);
end;
$$;

-- Takes a card down and, when asked, ends access to its file for good. The
-- card, its revisions, decisions and media record all stay.
create or replace function public.withdraw_original(p_content_id uuid, p_reason text, p_revoke_media boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not app.is_staff() then
    raise exception 'withdraw_original: moderator access required';
  end if;
  if not exists (select 1 from public.first_party_media where content_id = p_content_id) then
    raise exception 'withdraw_original: not a first-party card';
  end if;
  if (select status from public.content_items where id = p_content_id) <> 'archived' then
    perform app.apply_moderation(app.current_user_id(), p_content_id, 'archive', p_reason, null);
  end if;
  update public.release_approvals set cancelled_at = now()
  where content_id = p_content_id and cancelled_at is null and released_at is null;
  if p_revoke_media then
    update public.first_party_media
    set revoked_at = now(), revoked_by = app.current_user_id(), revoked_reason = p_reason
    where content_id = p_content_id and revoked_at is null;
    perform app.audit('media.revoked', 'content_item', p_content_id::text, jsonb_build_object('reason', p_reason));
  end if;
end;
$$;

create or replace function app.require_admin(p_what text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.has_role('admin') then
    raise exception '%: administrator access required', p_what;
  end if;
end;
$$;

create or replace function public.upsert_producer(
  p_slug text, p_display_name text, p_user_id uuid default null, p_active boolean default true
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform app.require_admin('upsert_producer');
  insert into public.producers (slug, display_name, user_id, active)
  values (p_slug, p_display_name, p_user_id, p_active)
  on conflict (slug) do update
  set display_name = excluded.display_name, user_id = excluded.user_id, active = excluded.active
  returning id into v_id;
  perform app.audit('producer.upsert', 'producer', v_id::text,
    jsonb_build_object('slug', p_slug, 'active', p_active, 'linked', p_user_id is not null));
  return v_id;
end;
$$;

create or replace function public.issue_producer_credential(p_producer_id uuid, p_label text, p_days integer)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_token text;
begin
  perform app.require_admin('issue_producer_credential');
  if p_days not between 1 and 90 then
    raise exception 'issue_producer_credential: a credential lasts between 1 and 90 days';
  end if;
  v_token := app.new_credential(p_producer_id, p_label, make_interval(days => p_days), app.current_user_id());
  perform app.audit('producer.credential_issued', 'producer', p_producer_id::text,
    jsonb_build_object('label', p_label, 'days', p_days));
  return v_token;
end;
$$;

create or replace function public.revoke_producer_credential(p_credential_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_admin('revoke_producer_credential');
  update public.producer_credentials set revoked_at = coalesce(revoked_at, now()) where id = p_credential_id;
  perform app.audit('producer.credential_revoked', 'producer_credential', p_credential_id::text);
end;
$$;

create or replace function public.set_release_controls(
  p_intake_enabled boolean, p_publisher_enabled boolean, p_emergency_stop boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_admin('set_release_controls');
  update public.release_controls
  set intake_enabled = p_intake_enabled, publisher_enabled = p_publisher_enabled,
      emergency_stop = p_emergency_stop, updated_by = app.current_user_id(), updated_at = now()
  where only_row; -- the hosted API refuses an update with no condition
  perform app.audit('release.controls', 'release_controls', null, jsonb_build_object(
    'intake', p_intake_enabled, 'publisher', p_publisher_enabled, 'emergency_stop', p_emergency_stop));
end;
$$;

create or replace function public.approve_release(
  p_content_id uuid, p_content_version_id uuid, p_media_sha256 text, p_days integer default 7
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_item public.content_items;
  v_blockers text[];
  v_id uuid;
begin
  perform app.require_admin('approve_release');
  select * into v_item from public.content_items where id = p_content_id for update;
  if v_item.current_version_id is distinct from p_content_version_id
     or not exists (select 1 from public.first_party_media
                    where content_version_id = p_content_version_id and sha256 = p_media_sha256) then
    raise exception 'conflict: that revision or file is no longer the current one';
  end if;
  v_blockers := app.release_blockers(v_item.id, v_item.current_version_id, v_item.link_checked_at);
  if cardinality(v_blockers) > 0 then
    raise exception 'conflict: %', array_to_string(v_blockers, ', ');
  end if;
  if p_days not between 1 and 30 then
    raise exception 'approve_release: an approval lasts between 1 and 30 days';
  end if;
  update public.release_approvals set cancelled_at = now()
  where content_version_id = p_content_version_id and cancelled_at is null and released_at is null and expires_at <= now();
  insert into public.release_approvals (content_id, content_version_id, media_sha256, approved_by, expires_at)
  values (p_content_id, p_content_version_id, p_media_sha256, app.current_user_id(), now() + make_interval(days => p_days))
  returning id into v_id;
  perform app.audit('release.approved', 'content_item', p_content_id::text,
    jsonb_build_object('version', p_content_version_id, 'media_sha256', p_media_sha256));
  return v_id;
end;
$$;

create or replace function public.cancel_release(p_content_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app.require_admin('cancel_release');
  update public.release_approvals set cancelled_at = now()
  where content_id = p_content_id and cancelled_at is null and released_at is null;
  perform app.audit('release.cancelled', 'content_item', p_content_id::text);
end;
$$;

-- ------------------------------------------------------------ security --

alter table public.producers enable row level security;
alter table public.producer_credentials enable row level security;
alter table public.release_controls enable row level security;
alter table public.intake_batches enable row level security;
alter table public.intake_submissions enable row level security;
alter table public.intake_files enable row level security;
alter table public.first_party_media enable row level security;
alter table public.release_approvals enable row level security;

-- The platform grants new tables to its API roles by default. Take that back,
-- then give each role only the columns it needs. Nothing here is writable
-- except through the functions above.
revoke all on public.producers, public.producer_credentials, public.release_controls, public.intake_batches,
  public.intake_submissions, public.intake_files, public.first_party_media, public.release_approvals
from anon, authenticated;

create policy producers_select_staff on public.producers for select to authenticated using (app.is_staff());
create policy producer_credentials_select_admin on public.producer_credentials
  for select to authenticated using (public.has_role('admin'));
create policy release_controls_select_staff on public.release_controls for select to authenticated using (app.is_staff());
create policy intake_submissions_select_staff on public.intake_submissions
  for select to authenticated using (app.is_staff());
create policy release_approvals_select_staff on public.release_approvals
  for select to authenticated using (app.is_staff());
create policy first_party_media_select_public on public.first_party_media
  for select to anon, authenticated
  using (revoked_at is null and app.media_is_public(content_id, content_version_id));
create policy first_party_media_select_staff on public.first_party_media
  for select to authenticated using (app.is_staff());

grant select on public.producers, public.release_controls, public.intake_submissions, public.release_approvals
to authenticated;
-- Not token_hash.
grant select (id, producer_id, label, expires_at, revoked_at, last_used_at, created_at)
on public.producer_credentials to authenticated;
-- Not the storage keys: only the server ever needs them.
grant select (id, content_id, content_version_id, kind, sha256, mime, bytes, width, height, duration_seconds,
  captions_sha256, poster_sha256, poster_mime, alt_text, transcript, language, series_name, episode, disclosure,
  manifest_sha256, created_at, revoked_at)
on public.first_party_media to anon, authenticated;

do $$
declare
  f regprocedure;
begin
  -- Internal helpers: nobody calls them directly.
  foreach f in array array[
    'app.first_party_media_immutable()', 'app.release_blockers(uuid, uuid, timestamptz)',
    'app.guard_first_party_release()', 'app.token_hash(text)', 'app.producer_for_token(text)',
    'app.apply_moderation(uuid, uuid, public.moderation_action, text, text)',
    'app.new_credential(uuid, text, interval, uuid)', 'app.submission_json(uuid)',
    'app.intake_open_item(uuid, uuid, jsonb)', 'app.require_admin(text)',
    'app.accept_submission(public.intake_submissions, boolean, jsonb)'
  ]::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated, service_role', f);
  end loop;

  -- The server, on behalf of a producer or the scheduled job.
  foreach f in array array[
    'public.intake_whoami(text)', 'public.intake_open_batch(text, text, text, jsonb)',
    'public.intake_file_slot(text, uuid, text)', 'public.intake_file_stored(text, uuid, text)',
    'public.intake_complete(text, uuid)', 'public.intake_status(text, uuid)', 'public.intake_claim(integer)',
    'public.intake_finish(uuid, uuid, text, jsonb, boolean, jsonb, text)', 'public.intake_expire()',
    'public.run_publisher(integer)'
  ]::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;

  -- Signed-in people. Each function checks the role it needs.
  foreach f in array array[
    'public.open_studio_session()', 'public.my_producer()', 'public.first_party_release_blockers(uuid)',
    'public.retry_submission(uuid)', 'public.withdraw_original(uuid, text, boolean)',
    'public.upsert_producer(text, text, uuid, boolean)', 'public.issue_producer_credential(uuid, text, integer)',
    'public.revoke_producer_credential(uuid)', 'public.set_release_controls(boolean, boolean, boolean)',
    'public.approve_release(uuid, uuid, text, integer)', 'public.cancel_release(uuid)',
    'public.moderate_content(uuid, public.moderation_action, text)'
  ]::regprocedure[] loop
    execute format('revoke all on function %s from public, anon, service_role', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;

-- Policies call this one.
revoke all on function app.media_is_public(uuid, uuid) from public;
grant execute on function app.media_is_public(uuid, uuid) to anon, authenticated;

comment on table public.first_party_media is
  'Our own video and artwork. One immutable row per card revision; the file is private and served only through the application.';
comment on table public.release_approvals is
  'Explicit release scope: one card, one revision, one file hash, one administrator, with an expiry.';
