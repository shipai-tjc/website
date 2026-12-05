-- Deploy to the dedicated church project after the existing membership migration.
begin;
create schema if not exists shipai_internal;
revoke all on schema shipai_internal from public, anon, authenticated;

alter table public.tjc_cms_members add column user_id uuid unique references auth.users(id) on delete cascade;
update public.tjc_cms_members m set user_id = u.id from auth.users u
  where m.email = lower(u.email) and u.email_confirmed_at is not null;

create table shipai_internal.documents (
  key text primary key check (key in ('home','schedule','contact','news','history','testimonies')),
  revision integer not null default 0,
  state text not null default 'published' check (state in ('draft','review','published')),
  working jsonb,
  live jsonb,
  changed_by uuid,
  published_at timestamptz
);
insert into shipai_internal.documents(key)
values ('home'),('schedule'),('contact'),('news'),('history'),('testimonies');

create table shipai_internal.reviews (
  key text not null references shipai_internal.documents,
  revision integer not null,
  decision text not null check (decision in ('published','returned')),
  content jsonb not null,
  actor uuid not null,
  recorded_at timestamptz not null default now(),
  primary key (key, revision)
);

create table shipai_internal.daily_views (
  day date not null,
  page text not null,
  source text not null,
  views bigint not null default 1,
  primary key (day,page,source)
);

alter table shipai_internal.documents enable row level security;
alter table shipai_internal.reviews enable row level security;
alter table shipai_internal.daily_views enable row level security;

create function public.shipai_role() returns text
language sql stable security definer set search_path = ''
as $$
  select role from public.tjc_cms_members
  where active and user_id = auth.uid() and email = lower(auth.jwt()->>'email')
    and coalesce(auth.jwt()->>'is_anonymous', 'false') = 'false'
$$;

create function public.shipai_published(p_key text) returns jsonb
language sql stable security definer set search_path = ''
as $$
  select live from shipai_internal.documents where key = p_key
$$;

create function public.shipai_document(p_key text) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
  if public.shipai_role() is null then raise exception 'CMS_FORBIDDEN'; end if;
  select to_jsonb(d) - 'changed_by' into result from shipai_internal.documents d where key = p_key;
  return result;
end;
$$;

create function public.shipai_change(p_key text, p_revision integer, p_action text, p_content jsonb default null)
returns integer language plpgsql security definer set search_path = ''
as $$
declare
  target shipai_internal.documents%rowtype;
  actor_role text := public.shipai_role();
begin
  if actor_role is null then raise exception 'CMS_FORBIDDEN'; end if;
  select * into target from shipai_internal.documents where key = p_key for update;
  if not found then raise exception 'CMS_INVALID'; end if;
  if target.revision is distinct from p_revision then raise exception 'CMS_CONFLICT'; end if;

  case p_action
    when 'save' then
      if actor_role not in ('editor','admin') then raise exception 'CMS_FORBIDDEN'; end if;
      if target.state = 'review' then raise exception 'CMS_CONFLICT'; end if;
      if jsonb_typeof(p_content) is distinct from 'object' or octet_length(p_content::text) > 2000000
        or (p_key in ('news','testimonies') and jsonb_typeof(p_content->'items') is distinct from 'array')
        or (p_key = 'schedule' and (
          jsonb_typeof(p_content->'schedule') is distinct from 'array'
          or jsonb_typeof(p_content->'fellowship') is distinct from 'array'
          or jsonb_typeof(p_content->'religious-education') is distinct from 'array'
        )) then raise exception 'CMS_INVALID'; end if;
      target.working := p_content;
      target.state := 'draft';
    when 'submit' then
      if actor_role not in ('editor','admin') then raise exception 'CMS_FORBIDDEN'; end if;
      if target.state <> 'draft' then raise exception 'CMS_CONFLICT'; end if;
      target.state := 'review';
    when 'publish', 'return' then
      if actor_role not in ('reviewer','admin') then raise exception 'CMS_FORBIDDEN'; end if;
      if target.state <> 'review' then raise exception 'CMS_CONFLICT'; end if;
      if p_action = 'publish' then
        target.live := target.working;
        target.working := null;
        target.state := 'published';
        target.published_at := now();
      else
        target.state := 'draft';
      end if;
      insert into shipai_internal.reviews (key,revision,decision,content,actor)
      values (p_key, p_revision + 1,
        case when p_action = 'publish' then 'published' else 'returned' end,
        coalesce(target.working, target.live), auth.uid());
    else raise exception 'CMS_INVALID';
  end case;

  update shipai_internal.documents set revision = p_revision + 1, state = target.state,
    working = target.working, live = target.live, changed_by = auth.uid(), published_at = target.published_at
    where key = p_key;
  return p_revision + 1;
end;
$$;

create function public.shipai_record_view(p_key text, p_source text) returns void
language plpgsql security definer set search_path = ''
as $$
begin
  if p_key is null or p_key not in ('home','schedule','contact','history','testimonies','bible')
    or p_source is null or p_source not in ('direct','search','social','referral','internal') then
    raise exception 'CMS_INVALID';
  end if;
  insert into shipai_internal.daily_views(day,page,source)
    values ((now() at time zone 'Asia/Taipei')::date,p_key,p_source)
  on conflict (day,page,source) do update set views = shipai_internal.daily_views.views + 1;
end;
$$;

create function public.shipai_stats(p_days integer) returns jsonb
language plpgsql stable security definer set search_path = ''
as $$
declare result jsonb;
begin
  if public.shipai_role() is null then raise exception 'CMS_FORBIDDEN'; end if;
  if p_days is null or p_days not in (7, 30) then raise exception 'CMS_INVALID'; end if;
  select coalesce(jsonb_agg(to_jsonb(v) order by day), '[]'::jsonb) into result
    from shipai_internal.daily_views v
    where day > (now() at time zone 'Asia/Taipei')::date - p_days;
  return result;
end;
$$;

revoke execute on function public.shipai_role(), public.shipai_published(text),
  public.shipai_document(text), public.shipai_change(text,integer,text,jsonb),
  public.shipai_record_view(text,text), public.shipai_stats(integer) from public, anon, authenticated;
grant execute on function public.shipai_role(), public.shipai_document(text),
  public.shipai_change(text,integer,text,jsonb), public.shipai_stats(integer) to authenticated;
grant execute on function public.shipai_published(text), public.shipai_record_view(text,text) to anon, authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('shipai-cms-images','shipai-cms-images',true,5242880,array['image/jpeg','image/png','image/webp']);

create policy shipai_cms_editor_upload on storage.objects for insert to authenticated
with check (
  bucket_id = 'shipai-cms-images'
  and public.shipai_role() in ('editor','admin')
  and name ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$'
);
commit;
