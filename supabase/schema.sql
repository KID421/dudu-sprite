-- 業績小精靈雲端同步。在 Supabase 的 SQL Editor 貼上整份執行一次，可重複執行。
-- 每列是一位夥伴、一間門市或一筆每月業績；每個帳號只能讀寫自己的資料。
create table if not exists public.sprite_items (
  owner uuid not null default auth.uid() references auth.users (id) on delete cascade,
  key text not null check (length(key) <= 200),
  data jsonb,
  deleted boolean not null default false,
  server_at timestamptz not null default now(),
  primary key (owner, key)
);
create index if not exists sprite_items_changes on public.sprite_items (owner, server_at, key);

create or replace function public.sprite_items_touch() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.server_at := clock_timestamp();
  return new;
end $$;
drop trigger if exists sprite_items_touch on public.sprite_items;
create trigger sprite_items_touch before insert or update on public.sprite_items
  for each row execute function public.sprite_items_touch();

alter table public.sprite_items enable row level security;
revoke all on public.sprite_items from anon, authenticated;
grant select, insert, update on public.sprite_items to authenticated;

drop policy if exists "read own" on public.sprite_items;
drop policy if exists "add own" on public.sprite_items;
drop policy if exists "change own" on public.sprite_items;
create policy "read own" on public.sprite_items for select to authenticated using ((select auth.uid()) = owner);
create policy "add own" on public.sprite_items for insert to authenticated with check ((select auth.uid()) = owner);
create policy "change own" on public.sprite_items for update to authenticated
  using ((select auth.uid()) = owner) with check ((select auth.uid()) = owner);
