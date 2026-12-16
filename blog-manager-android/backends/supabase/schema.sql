-- 升卿博客 · 文档型存储（把 CloudBase 那套 documents API 搬到 Postgres）
-- 一张表存所有集合，data 是 JSONB 文档；下面是 find/update/delete 的解释器和 docapi 入口。

create table if not exists public.docs (
  coll    text  not null,
  id      text  not null,
  data    jsonb not null,
  created bigint not null default (extract(epoch from now()) * 1000)::bigint,
  primary key (coll, id)
);
create index if not exists docs_coll_idx on public.docs (coll);
create index if not exists docs_data_idx on public.docs using gin (data jsonb_path_ops);

-- 过滤器匹配：支持等值、$ne、$in、$gt/$gte/$lt/$lte、$exists、顶层 $or
create or replace function public.doc_match(d jsonb, f jsonb) returns boolean
language plpgsql immutable as $$
declare k text; v jsonb;
begin
  if f is null or jsonb_typeof(f) <> 'object' or f = '{}'::jsonb then
    return true;
  end if;
  for k, v in select key, value from jsonb_each(f) loop
    if k = '$or' then
      if jsonb_typeof(v) <> 'array' then return false; end if;
      if not exists (select 1 from jsonb_array_elements(v) e where public.doc_match(d, e)) then
        return false;
      end if;
    elsif jsonb_typeof(v) = 'object' and (
        v ? '$ne' or v ? '$in' or v ? '$gt' or v ? '$gte' or v ? '$lt' or v ? '$lte' or v ? '$exists') then
      if v ? '$ne' and (d -> k) is not distinct from (v -> '$ne') then return false; end if;
      if v ? '$in' and not exists (
          select 1 from jsonb_array_elements(v -> '$in') x where x = (d -> k)) then
        return false;
      end if;
      if v ? '$exists' and ((d ? k) <> ((v ->> '$exists')::boolean)) then return false; end if;
      if v ? '$gt' and not ((d ->> k)::numeric > (v ->> '$gt')::numeric) then return false; end if;
      if v ? '$gte' and not ((d ->> k)::numeric >= (v ->> '$gte')::numeric) then return false; end if;
      if v ? '$lt' and not ((d ->> k)::numeric < (v ->> '$lt')::numeric) then return false; end if;
      if v ? '$lte' and not ((d ->> k)::numeric <= (v ->> '$lte')::numeric) then return false; end if;
    else
      if (d -> k) is distinct from v then return false; end if;
    end if;
  end loop;
  return true;
end $$;

-- find：按 sort（字段: 1 升 / -1 降）排序后取一页
create or replace function public.doc_find(
  p_coll text, p_filter jsonb default '{}'::jsonb, p_sort jsonb default null,
  p_limit int default 100, p_skip int default 0
) returns jsonb language plpgsql stable as $$
declare ord text := ''; k text; v jsonb; sql text;
begin
  if p_sort is not null and jsonb_typeof(p_sort) = 'object' then
    for k, v in select key, value from jsonb_each(p_sort) loop
      if ord <> '' then ord := ord || ', '; end if;
      ord := ord || format('(data ->> %L)::numeric %s', k,
              case when (v::text) in ('-1', '-1.0') then 'desc' else 'asc' end);
    end loop;
  end if;
  if ord = '' then ord := 'created desc'; end if;

  sql := format(
    'select coalesce(jsonb_agg(data), ''[]''::jsonb) from (
       select data, created from public.docs
        where coll = %L and public.doc_match(data, %L::jsonb)
        order by %s limit %s offset %s) t',
    p_coll, p_filter, ord, greatest(p_limit, 0), greatest(p_skip, 0));
  execute sql into v;
  return coalesce(v, '[]'::jsonb);
end $$;

-- 插入：返回新文档 id（和 CloudBase 的 insertedIds 对齐）
create or replace function public.doc_insert(p_coll text, p_docs jsonb)
returns jsonb language plpgsql as $$
declare doc jsonb; nid text; ids jsonb := '[]'::jsonb; nowms bigint;
begin
  nowms := (extract(epoch from now()) * 1000)::bigint;
  for doc in select * from jsonb_array_elements(p_docs) loop
    nid := coalesce(nullif(doc ->> '_id', ''), replace(gen_random_uuid()::text, '-', ''));
    doc := jsonb_set(doc, '{_id}', to_jsonb(nid), true);
    insert into public.docs (coll, id, data, created) values (p_coll, nid, doc, nowms)
      on conflict (coll, id) do update set data = excluded.data;
    ids := ids || jsonb_build_array(nid);
  end loop;
  return ids;
end $$;

-- 更新：u 里支持 $set 与 $inc
create or replace function public.doc_update(p_coll text, p_q jsonb, p_u jsonb, p_multi boolean)
returns void language plpgsql as $$
declare r record; k text; v jsonb; nv jsonb;
begin
  for r in select id, data from public.docs
            where coll = p_coll and public.doc_match(data, coalesce(p_q, '{}'::jsonb))
            limit case when p_multi then 100000 else 1 end loop
    nv := r.data;
    if p_u ? '$set' then
      for k, v in select key, value from jsonb_each(p_u -> '$set') loop
        nv := jsonb_set(nv, array[k], v, true);
      end loop;
    end if;
    if p_u ? '$inc' then
      for k, v in select key, value from jsonb_each(p_u -> '$inc') loop
        nv := jsonb_set(nv, array[k],
          to_jsonb(coalesce((nv ->> k)::numeric, 0) + (v #>> '{}')::numeric), true);
      end loop;
    end if;
    update public.docs set data = nv where coll = p_coll and id = r.id;
  end loop;
end $$;

-- 删除
create or replace function public.doc_delete(p_coll text, p_q jsonb, p_multi boolean)
returns void language plpgsql as $$
declare ids text[];
begin
  select array_agg(id) into ids from (
    select id from public.docs
     where coll = p_coll and public.doc_match(data, coalesce(p_q, '{}'::jsonb))
     limit case when p_multi then 100000 else 1 end) t;
  if ids is not null then
    delete from public.docs where coll = p_coll and id = any(ids);
  end if;
end $$;

-- 单一入口：模拟 CloudBase 的 documents 接口
create or replace function public.docapi(p_path text, p_body jsonb)
returns jsonb language plpgsql as $$
declare
  cmd jsonb; out_list jsonb := '[]'::jsonb; rows jsonb; ids jsonb;
  coll text; up jsonb; del jsonb; item jsonb;
begin
  if p_path = '/commands' or p_path like '/commands%' then
    for cmd in select * from jsonb_array_elements(coalesce(p_body -> 'commands', '[]'::jsonb)) loop
      if cmd ? 'find' then
        rows := public.doc_find(cmd ->> 'find', coalesce(cmd -> 'filter', '{}'::jsonb),
                  cmd -> 'sort', coalesce((cmd ->> 'limit')::int, 100),
                  coalesce((cmd ->> 'skip')::int, 0));
        out_list := out_list || jsonb_build_array(
          jsonb_build_array(jsonb_build_object('cursor', jsonb_build_object('firstBatch', rows))));
      elsif cmd ? 'insert' then
        ids := public.doc_insert(cmd ->> 'insert', coalesce(cmd -> 'documents', '[]'::jsonb));
        out_list := out_list || jsonb_build_array(
          jsonb_build_array(jsonb_build_object('cursor', jsonb_build_object('insertedIds', ids))));
      elsif cmd ? 'update' then
        for up in select * from jsonb_array_elements(coalesce(cmd -> 'updates', '[]'::jsonb)) loop
          perform public.doc_update(cmd ->> 'update', up -> 'q', up -> 'u',
                    coalesce((up ->> 'multi')::boolean, false));
        end loop;
        out_list := out_list || jsonb_build_array(jsonb_build_array(jsonb_build_object('updated', 1)));
      elsif cmd ? 'delete' then
        for del in select * from jsonb_array_elements(coalesce(cmd -> 'deletes', '[]'::jsonb)) loop
          perform public.doc_delete(cmd ->> 'delete', del -> 'q',
                    coalesce((del ->> 'multi')::boolean, false));
        end loop;
        out_list := out_list || jsonb_build_array(jsonb_build_array(jsonb_build_object('deleted', 1)));
      end if;
    end loop;
    return jsonb_build_object('list', out_list);
  end if;

  -- /collections
  if p_path = '/collections' then
    return jsonb_build_object('ok', true);
  end if;

  -- /collections/<coll>/documents
  if p_path like '/collections/%/documents' then
    coll := split_part(p_path, '/', 3);
    item := coalesce(p_body -> 'data', '[]'::jsonb);
    if jsonb_typeof(item) <> 'array' then item := jsonb_build_array(item); end if;
    ids := public.doc_insert(coll, item);
    return jsonb_build_object('insertedIds', ids);
  end if;

  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.docapi(text, jsonb) from public, anon, authenticated;
