-- Trip To Osaka · Supabase 스키마
-- Supabase 대시보드 → SQL Editor 에 전체를 붙여넣고 Run 하세요. (여러 번 실행해도 안전)

-- ============ 프로필 (아이디) ============
create table if not exists public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique check (username ~ '^[a-z0-9_]{3,20}$'),
  display_name text,
  created_at timestamptz not null default now()
);

-- 회원가입 시 아이디를 프로필로 복사
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    lower(new.raw_user_meta_data ->> 'username'),
    coalesce(new.raw_user_meta_data ->> 'display_name', new.raw_user_meta_data ->> 'username')
  );
  return new;
end $$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ============ 친구 ============
create table if not exists public.friendships (
  requester uuid not null references public.profiles (id) on delete cascade,
  addressee uuid not null references public.profiles (id) on delete cascade,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester, addressee),
  check (requester <> addressee)
);

create or replace function public.are_friends(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from friendships
    where status = 'accepted'
      and ((requester = a and addressee = b) or (requester = b and addressee = a))
  );
$$;

-- ============ 여행(일정) ============
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  title text not null default '오사카 여행',
  data jsonb not null default '{}'::jsonb,
  version integer not null default 1,
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);

create table if not exists public.trip_members (
  trip_id uuid not null references public.trips (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'editor' check (role in ('owner', 'editor')),
  added_at timestamptz not null default now(),
  primary key (trip_id, user_id)
);

create or replace function public.is_trip_member(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trip_members where trip_id = t and user_id = auth.uid());
$$;

create or replace function public.is_trip_owner(t uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from trips where id = t and owner_id = auth.uid());
$$;

-- 여행을 만들면 만든 사람을 owner 멤버로 등록
create or replace function public.handle_new_trip() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into trip_members (trip_id, user_id, role) values (new.id, new.owner_id, 'owner');
  return new;
end $$;

drop trigger if exists on_trip_created on public.trips;
create trigger on_trip_created after insert on public.trips
  for each row execute function public.handle_new_trip();

-- ============ 첨부 파일 (티켓 PDF·사진) ============
create table if not exists public.trip_files (
  id uuid primary key,
  trip_id uuid not null references public.trips (id) on delete cascade,
  path text not null,
  name text not null,
  mime text,
  size bigint,
  uploaded_by uuid default auth.uid() references public.profiles (id) on delete set null,
  created_at timestamptz not null default now()
);

-- ============ 접근 권한 (RLS) ============
alter table public.profiles enable row level security;
alter table public.friendships enable row level security;
alter table public.trips enable row level security;
alter table public.trip_members enable row level security;
alter table public.trip_files enable row level security;

drop policy if exists "profiles readable" on public.profiles;
create policy "profiles readable" on public.profiles for select to authenticated using (true);
drop policy if exists "profiles self update" on public.profiles;
create policy "profiles self update" on public.profiles for update to authenticated using (id = auth.uid());

drop policy if exists "friendships mine" on public.friendships;
create policy "friendships mine" on public.friendships for select to authenticated
  using (requester = auth.uid() or addressee = auth.uid());
drop policy if exists "friendships request" on public.friendships;
create policy "friendships request" on public.friendships for insert to authenticated
  with check (requester = auth.uid() and status = 'pending');
drop policy if exists "friendships accept" on public.friendships;
create policy "friendships accept" on public.friendships for update to authenticated
  using (addressee = auth.uid()) with check (addressee = auth.uid());
drop policy if exists "friendships remove" on public.friendships;
create policy "friendships remove" on public.friendships for delete to authenticated
  using (requester = auth.uid() or addressee = auth.uid());

drop policy if exists "trips member read" on public.trips;
create policy "trips member read" on public.trips for select to authenticated using (public.is_trip_member(id) or owner_id = auth.uid());
drop policy if exists "trips create" on public.trips;
create policy "trips create" on public.trips for insert to authenticated with check (owner_id = auth.uid());
drop policy if exists "trips member edit" on public.trips;
create policy "trips member edit" on public.trips for update to authenticated using (public.is_trip_member(id));
drop policy if exists "trips owner delete" on public.trips;
create policy "trips owner delete" on public.trips for delete to authenticated using (owner_id = auth.uid());

drop policy if exists "members read" on public.trip_members;
create policy "members read" on public.trip_members for select to authenticated using (public.is_trip_member(trip_id));
-- 여행 주인만, 그리고 수락된 친구만 멤버로 추가 가능
drop policy if exists "members add friend" on public.trip_members;
create policy "members add friend" on public.trip_members for insert to authenticated
  with check (public.is_trip_owner(trip_id) and role = 'editor' and public.are_friends(auth.uid(), user_id));
-- 주인은 멤버를 내보낼 수 있고, 멤버는 스스로 나갈 수 있음 (주인 자신은 제외)
drop policy if exists "members remove" on public.trip_members;
create policy "members remove" on public.trip_members for delete to authenticated
  using (role <> 'owner' and (public.is_trip_owner(trip_id) or user_id = auth.uid()));

drop policy if exists "files member all" on public.trip_files;
create policy "files member all" on public.trip_files for all to authenticated
  using (public.is_trip_member(trip_id)) with check (public.is_trip_member(trip_id));

-- ============ 파일 저장소 ============
insert into storage.buckets (id, name, public, file_size_limit)
values ('trip-files', 'trip-files', false, 52428800)
on conflict (id) do nothing;

-- 경로: {trip_id}/{file_id}-{파일명}  → 그 여행의 멤버만 접근
drop policy if exists "trip files read" on storage.objects;
create policy "trip files read" on storage.objects for select to authenticated
  using (bucket_id = 'trip-files' and public.is_trip_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "trip files upload" on storage.objects;
create policy "trip files upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'trip-files' and public.is_trip_member(((storage.foldername(name))[1])::uuid));
drop policy if exists "trip files delete" on storage.objects;
create policy "trip files delete" on storage.objects for delete to authenticated
  using (bucket_id = 'trip-files' and public.is_trip_member(((storage.foldername(name))[1])::uuid));

-- ============ 실시간 동기화 ============
do $$ begin
  alter publication supabase_realtime add table public.trips;
exception when duplicate_object then null; end $$;
alter table public.trips replica identity full;

-- ============ 테이블 접근 권한 ============
-- 최근 만든 Supabase 프로젝트는 SQL로 만든 테이블에 자동으로 권한을 주지 않아
-- "permission denied for table ..." 오류가 납니다. 로그인한 사용자에게 권한을 주고,
-- 실제로 무엇을 보고 고칠 수 있는지는 위의 RLS 규칙이 정합니다.
grant usage on schema public to authenticated;
grant select, insert, update, delete on
  public.profiles, public.friendships, public.trips, public.trip_members, public.trip_files
  to authenticated;
grant execute on function public.are_friends(uuid, uuid), public.is_trip_member(uuid), public.is_trip_owner(uuid)
  to authenticated;

-- 권한 문제로 프로필이 안 만들어진 기존 계정 보정
insert into public.profiles (id, username, display_name)
select u.id,
       lower(coalesce(u.raw_user_meta_data->>'username', split_part(u.email, '@', 1))),
       coalesce(u.raw_user_meta_data->>'display_name', u.raw_user_meta_data->>'username', split_part(u.email, '@', 1))
from auth.users u
where not exists (select 1 from public.profiles p where p.id = u.id)
on conflict do nothing;
