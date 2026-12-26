-- Correcting a card's source link.
--
-- A new version could change the words and the publisher's name, but nothing
-- could change the link, so a card whose source page had moved could not be
-- repaired. An approval belongs to a version, and the link is on the card, so
-- the two change together: a new version (which leaves earlier approvals
-- behind) and a link nobody has checked yet. Only cards the public cannot see.
create function public.revise_card_source(
  p_content_id uuid, p_source_url text, p_title text, p_summary text, p_takeaways text[],
  p_next_step text, p_source_name text, p_source_author text default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_item public.content_items;
  v_version uuid;
begin
  if not app.is_staff() then
    raise exception 'revise_card_source: moderator access required';
  end if;
  select * into v_item from public.content_items where id = p_content_id for update;
  if v_item.id is null then
    raise exception 'revise_card_source: no such card';
  elsif v_item.origin = 'creator' then
    raise exception 'revise_card_source: an original changes through intake, as a new revision';
  elsif v_item.status not in ('draft', 'pending') then
    raise exception 'revise_card_source: only a card the public cannot see can change its source';
  elsif v_item.source_url = p_source_url then
    raise exception 'revise_card_source: that is already the source';
  end if;

  v_version := public.add_card_version(p_content_id, p_title, p_summary, p_takeaways, p_next_step,
    p_source_name, p_source_author);
  update public.content_items set source_url = p_source_url, link_checked_at = null where id = p_content_id;
  perform app.audit('card.source', 'content_item', p_content_id::text,
    jsonb_build_object('from', v_item.source_url, 'to', p_source_url, 'version_id', v_version));
  return v_version;
end;
$$;

revoke all on function public.revise_card_source(uuid, text, text, text, text[], text, text, text) from public, anon;
grant execute on function public.revise_card_source(uuid, text, text, text, text[], text, text, text) to authenticated;
