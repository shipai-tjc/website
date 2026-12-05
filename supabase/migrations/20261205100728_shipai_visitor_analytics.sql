begin;

create table shipai_internal.visitor_views (
  day date not null,
  page text not null,
  source text not null,
  visitor uuid not null,
  views bigint not null default 1,
  primary key (day, page, source, visitor)
);
alter table shipai_internal.visitor_views enable row level security;

create function public.shipai_visitor_record(p_page text, p_source text, p_visitor uuid default null)
returns void language plpgsql security definer set search_path = ''
as $$
begin
  if p_page is null or p_page not in ('home','schedule','history','testimonies','contact','bible','privacy')
    or p_source is null or p_source not in ('direct','search','social','referral','internal') then
    raise exception 'CMS_INVALID';
  end if;

  insert into shipai_internal.visitor_views (day, page, source, visitor)
  values ((now() at time zone 'Asia/Taipei')::date, p_page, p_source,
    coalesce(p_visitor, '00000000-0000-0000-0000-000000000000'::uuid))
  on conflict (day, page, source, visitor)
  do update set views = shipai_internal.visitor_views.views + 1;
end;
$$;

create function public.shipai_visitor_report(p_days integer)
returns jsonb language plpgsql stable security definer set search_path = ''
as $$
declare report jsonb;
begin
  if public.shipai_role() is null then raise exception 'CMS_FORBIDDEN'; end if;
  if p_days is null or p_days not in (7, 30) then raise exception 'CMS_INVALID'; end if;

  with summary as (
    select page, source, coalesce(sum(views), 0) as views,
      count(distinct nullif(visitor, '00000000-0000-0000-0000-000000000000'::uuid)) as visitors
    from shipai_internal.visitor_views
    where day > (now() at time zone 'Asia/Taipei')::date - p_days
    group by grouping sets ((), (page), (source), (page, source))
  )
  select jsonb_build_object(
    'total', (select to_jsonb(s) - 'page' - 'source' from summary s where page is null and source is null),
    'pages', coalesce(jsonb_agg(to_jsonb(s) - 'source' order by page)
      filter (where page is not null and source is null), '[]'::jsonb),
    'sources', coalesce(jsonb_agg(to_jsonb(s) - 'page' order by source)
      filter (where page is null and source is not null), '[]'::jsonb),
    'page_sources', coalesce(jsonb_agg(to_jsonb(s) order by page, source)
      filter (where page is not null and source is not null), '[]'::jsonb)
  ) into report from summary s;

  return report;
end;
$$;

revoke execute on function public.shipai_visitor_record(text,text,uuid), public.shipai_visitor_report(integer)
  from public, anon, authenticated;
grant execute on function public.shipai_visitor_record(text,text,uuid) to anon, authenticated;
grant execute on function public.shipai_visitor_report(integer) to authenticated;

create extension if not exists pg_cron;
select cron.schedule(
  'shipai-visitor-retention',
  '10 17 * * *',
  $$delete from shipai_internal.visitor_views
    where day <= (now() at time zone 'Asia/Taipei')::date - 35$$
);

commit;
