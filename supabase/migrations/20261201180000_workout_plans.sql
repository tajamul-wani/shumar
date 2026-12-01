-- Personal workout plan exercises (SHU-45).
-- Each person owns their own rows via row-level security, capped at 200 exercises per user.

create table public.workout_exercises (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day_label text not null check (
    char_length(day_label) between 1 and 40
    and day_label = btrim(day_label)
    and day_label !~ '[\n\r\t]'
  ),
  exercise text not null check (
    char_length(exercise) between 1 and 80
    and exercise = btrim(exercise)
    and exercise !~ '[\n\r\t]'
  ),
  sets integer not null check (sets between 1 and 50),
  reps text not null check (
    char_length(reps) between 1 and 30
    and reps = btrim(reps)
    and reps !~ '[\n\r\t]'
  ),
  notes text check (
    notes is null or (
      char_length(notes) between 1 and 120
      and notes = btrim(notes)
      and notes !~ '[\n\r\t]'
    )
  ),
  position integer not null default 0 check (position >= 0),
  created_at timestamptz not null default now()
);

comment on table public.workout_exercises is
  'Each signed-in person''s workout plan exercises (day, exercise, sets, reps, notes). Protected by RLS.';

create index workout_exercises_user_id_idx
  on public.workout_exercises (user_id, position, created_at);

create function public.check_workout_limits()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if (select count(*) from public.workout_exercises where user_id = new.user_id) >= 200 then
    raise exception 'You have 200 exercises in your workout plan. Remove one to add another.'
      using errcode = 'SH006';
  end if;
  return new;
end;
$$;

revoke all on function public.check_workout_limits() from public, anon, authenticated;

create trigger workout_exercises_limit
  before insert on public.workout_exercises
  for each row
  execute function public.check_workout_limits();

alter table public.workout_exercises enable row level security;

revoke all on public.workout_exercises from anon, authenticated;
grant select, insert, update, delete on public.workout_exercises to authenticated;

create policy "own workouts: select"
  on public.workout_exercises for select to authenticated
  using ((select auth.uid()) = user_id);

create policy "own workouts: insert"
  on public.workout_exercises for insert to authenticated
  with check ((select auth.uid()) = user_id);

create policy "own workouts: update"
  on public.workout_exercises for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own workouts: delete"
  on public.workout_exercises for delete to authenticated
  using ((select auth.uid()) = user_id);
