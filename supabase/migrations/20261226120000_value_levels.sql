-- More to learn, for more people.
--
-- Adds subjects, a reviewed age label for each revision of a card, and a plain
-- explanation of it at each level. Nothing existing is changed: no category,
-- topic or card is altered, and a card nobody has assessed says so.

-- ------------------------------------------------------------ subjects --

insert into public.categories (slug, name, description, sort_order, is_high_impact) values
  ('mathematics', 'Mathematics', 'Numbers, shapes and reasoning, from counting to proof, with the why as well as the how.', 8, false),
  ('english-and-languages', 'English and Languages', 'Reading, writing and speaking well, in English and in other languages.', 9, false),
  ('science', 'Science', 'How the natural world works, and how anyone could check.', 10, false),
  ('engineering', 'Engineering', 'How things are designed, built, tested and made to last.', 11, false),
  ('sport', 'Sport', 'The skills, rules, tactics and history of sport, for playing and for watching.', 12, true),
  ('cooking', 'Cooking', 'Feeding yourself and other people well, safely and without waste.', 13, true),
  ('history', 'History', 'What happened, how we know, and what people still disagree about.', 14, false),
  ('culture-and-society', 'Culture and Society', 'How people live, believe, celebrate and organise themselves around the world.', 15, false),
  ('arts', 'Arts', 'Making and understanding pictures, music, stories, film and performance.', 16, false),
  ('trades-and-making', 'Trades and Making', 'Practical skills with tools, materials and buildings, and knowing when to call a professional.', 17, true),
  ('life-skills', 'Life Skills', 'The everyday things nobody quite teaches you.', 18, false)
on conflict (slug) do nothing;

insert into public.topics (category_id, slug, name, sort_order)
select c.id, t.slug, t.name, t.sort_order
from (values
  ('mathematics', 'number-sense', 'Number sense', 0),
  ('mathematics', 'measurement-and-estimation', 'Measurement and estimation', 1),
  ('mathematics', 'algebra-and-patterns', 'Algebra and patterns', 2),
  ('mathematics', 'geometry-and-space', 'Geometry and space', 3),
  ('mathematics', 'probability-and-statistics', 'Probability and statistics', 4),
  ('mathematics', 'logic-and-proof', 'Logic and proof', 5),
  ('english-and-languages', 'reading-skills', 'Reading skills', 0),
  ('english-and-languages', 'grammar-and-punctuation', 'Grammar and punctuation', 1),
  ('english-and-languages', 'vocabulary', 'Vocabulary', 2),
  ('english-and-languages', 'creative-writing', 'Creative writing', 3),
  ('english-and-languages', 'learning-a-language', 'Learning a language', 4),
  ('science', 'physics', 'Physics', 0),
  ('science', 'chemistry', 'Chemistry', 1),
  ('science', 'biology', 'Biology', 2),
  ('science', 'earth-and-environment', 'Earth and environment', 3),
  ('science', 'astronomy-and-space', 'Astronomy and space', 4),
  ('science', 'how-science-works', 'How science works', 5),
  ('engineering', 'design-and-testing', 'Design and testing', 0),
  ('engineering', 'structures-and-materials', 'Structures and materials', 1),
  ('engineering', 'machines-and-mechanisms', 'Machines and mechanisms', 2),
  ('engineering', 'electronics-and-circuits', 'Electronics and circuits', 3),
  ('engineering', 'energy-systems', 'Energy systems', 4),
  ('sport', 'training-and-technique', 'Training and technique', 0),
  ('sport', 'rules-and-tactics', 'Rules and tactics', 1),
  ('sport', 'teamwork-in-sport', 'Teamwork in sport', 2),
  ('sport', 'history-of-sport', 'History of sport', 3),
  ('cooking', 'kitchen-basics', 'Kitchen basics', 0),
  ('cooking', 'food-safety', 'Food safety', 1),
  ('cooking', 'everyday-meals', 'Everyday meals', 2),
  ('cooking', 'baking', 'Baking', 3),
  ('cooking', 'food-science', 'The science of cooking', 4),
  ('history', 'ancient-worlds', 'Ancient worlds', 0),
  ('history', 'people-and-ideas', 'People and ideas', 1),
  ('history', 'social-history', 'Everyday life in the past', 2),
  ('history', 'modern-history', 'Modern history', 3),
  ('history', 'working-with-evidence', 'Working with evidence', 4),
  ('culture-and-society', 'world-cultures', 'World cultures', 0),
  ('culture-and-society', 'philosophy-and-ethics', 'Philosophy and ethics', 1),
  ('culture-and-society', 'religions-and-beliefs', 'Religions and beliefs', 2),
  ('culture-and-society', 'citizenship', 'Citizenship', 3),
  ('culture-and-society', 'geography-and-places', 'Geography and places', 4),
  ('arts', 'drawing-and-painting', 'Drawing and painting', 0),
  ('arts', 'music', 'Music', 1),
  ('arts', 'photography-and-film', 'Photography and film', 2),
  ('arts', 'design-and-craft', 'Design and craft', 3),
  ('arts', 'literature-and-theatre', 'Literature and theatre', 4),
  ('trades-and-making', 'tools-and-safety', 'Tools and safety', 0),
  ('trades-and-making', 'woodwork', 'Woodwork', 1),
  ('trades-and-making', 'home-repair', 'Home repair', 2),
  ('trades-and-making', 'growing-and-gardening', 'Growing and gardening', 3),
  ('trades-and-making', 'sewing-and-mending', 'Sewing and mending', 4),
  ('life-skills', 'everyday-admin', 'Everyday admin', 0),
  ('life-skills', 'problem-solving', 'Problem solving', 1),
  ('life-skills', 'resilience', 'Resilience', 2),
  ('life-skills', 'relationships-and-boundaries', 'Relationships and boundaries', 3),
  ('life-skills', 'travel-and-getting-around', 'Travel and getting around', 4)
) as t (category, slug, name, sort_order)
join public.categories c on c.slug = t.category
on conflict (slug) do nothing;

-- -------------------------------------------------------- value levels --

-- Who a card suits, by age. How hard it is stays where it was, in
-- content_items.level: a gentle card can suit adults, and a demanding one can
-- suit a twelve-year-old.
create type public.value_level as enum ('discover', 'explore', 'grow', 'apply', 'master');

comment on type public.value_level is
  'Discover 5-8, Explore 9-12, Grow 13-15, Apply 16-17, Master 18+. The youngest age a card suits.';

-- One label per revision, so changed words are assessed again.
create table public.content_value_levels (
  content_version_id uuid primary key references public.content_versions (id) on delete cascade,
  content_id uuid not null references public.content_items (id) on delete cascade,
  value_level public.value_level not null,
  rationale text not null check (char_length(btrim(rationale)) between 10 and 500),
  set_by uuid references auth.users (id) on delete set null,
  set_at timestamptz not null default now()
);

create index content_value_levels_content_idx on public.content_value_levels (content_id);

create table public.level_explanations (
  id uuid primary key default gen_random_uuid(),
  content_version_id uuid not null references public.content_versions (id) on delete cascade,
  content_id uuid not null references public.content_items (id) on delete cascade,
  value_level public.value_level not null,
  body text not null check (char_length(btrim(body)) between 40 and 2000),
  is_ai_assisted boolean not null,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  approved_by uuid references auth.users (id) on delete set null,
  approved_at timestamptz,
  retired_at timestamptz
);

create unique index level_explanations_one_live
  on public.level_explanations (content_version_id, value_level)
  where approved_at is not null and retired_at is null;
create index level_explanations_content_idx on public.level_explanations (content_id);

alter table public.content_value_levels enable row level security;
alter table public.level_explanations enable row level security;

revoke all on public.content_value_levels, public.level_explanations from anon, authenticated;

create policy content_value_levels_select on public.content_value_levels for select to anon, authenticated
  using (app.can_read_content(content_id));
create policy level_explanations_select_live on public.level_explanations for select to anon, authenticated
  using (approved_at is not null and retired_at is null and app.can_read_content(content_id));
create policy level_explanations_select_staff on public.level_explanations for select to authenticated
  using (app.is_staff());

-- Who assessed something is for staff; the label and its reason are public.
grant select (content_version_id, content_id, value_level, rationale, set_at)
  on public.content_value_levels to anon, authenticated;
grant select (id, content_version_id, content_id, value_level, body, is_ai_assisted, created_at, approved_at, retired_at)
  on public.level_explanations to anon, authenticated;

create function app.require_staff(p_what text) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not app.is_staff() then
    raise exception '%: staff access required', p_what;
  end if;
end;
$$;

create function public.set_value_level(p_content_version_id uuid, p_level public.value_level, p_rationale text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_content uuid;
  v_before public.value_level;
begin
  perform app.require_staff('set_value_level');
  select content_id into v_content from public.content_versions where id = p_content_version_id;
  if v_content is null then
    raise exception 'set_value_level: unknown revision';
  end if;
  select value_level into v_before from public.content_value_levels where content_version_id = p_content_version_id;

  insert into public.content_value_levels (content_version_id, content_id, value_level, rationale, set_by)
  values (p_content_version_id, v_content, p_level, btrim(p_rationale), app.current_user_id())
  on conflict (content_version_id) do update
  set value_level = excluded.value_level, rationale = excluded.rationale, set_by = excluded.set_by, set_at = now();

  perform app.audit('content.value_level', 'content_item', v_content::text,
    jsonb_build_object('version', p_content_version_id, 'from', v_before, 'to', p_level, 'rationale', btrim(p_rationale)));
end;
$$;

create function public.add_level_explanation(
  p_content_version_id uuid, p_level public.value_level, p_body text, p_is_ai_assisted boolean
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_content uuid;
  v_id uuid;
begin
  perform app.require_staff('add_level_explanation');
  select content_id into v_content from public.content_versions where id = p_content_version_id;
  if v_content is null then
    raise exception 'add_level_explanation: unknown revision';
  end if;
  insert into public.level_explanations (content_version_id, content_id, value_level, body, is_ai_assisted, created_by)
  values (p_content_version_id, v_content, p_level, btrim(p_body), p_is_ai_assisted, app.current_user_id())
  returning id into v_id;
  perform app.audit('content.explanation_drafted', 'level_explanation', v_id::text,
    jsonb_build_object('content', v_content, 'level', p_level));
  return v_id;
end;
$$;

create function public.approve_level_explanation(p_id uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v public.level_explanations;
begin
  perform app.require_staff('approve_level_explanation');
  select * into v from public.level_explanations where id = p_id for update;
  if v.id is null then
    raise exception 'approve_level_explanation: unknown explanation';
  end if;
  if v.approved_at is not null then
    return;
  end if;
  if v.created_by is not distinct from app.current_user_id() then
    raise exception 'conflict: Someone other than the author has to approve this.';
  end if;
  update public.level_explanations set retired_at = now()
  where content_version_id = v.content_version_id and value_level = v.value_level
    and approved_at is not null and retired_at is null;
  update public.level_explanations set approved_at = now(), approved_by = app.current_user_id() where id = p_id;
  perform app.audit('content.explanation_approved', 'level_explanation', p_id::text,
    jsonb_build_object('content', v.content_id, 'level', v.value_level));
end;
$$;

do $$
declare f text;
begin
  foreach f in array array[
    'public.set_value_level(uuid, public.value_level, text)',
    'public.add_level_explanation(uuid, public.value_level, text, boolean)',
    'public.approve_level_explanation(uuid)'
  ] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end;
$$;
