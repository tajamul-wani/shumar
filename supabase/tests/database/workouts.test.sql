-- Workout plan exercises: private to each user, validated by constraints, and capped at 200 rows.
begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

insert into auth.users (id, email)
values
  ('11111111-1111-1111-1111-111111111111', 'workout-a@test.local'),
  ('22222222-2222-2222-2222-222222222222', 'workout-b@test.local');

select has_table('public', 'workout_exercises', 'workout_exercises exists');
select ok((select relrowsecurity from pg_class where oid = 'public.workout_exercises'::regclass), 'RLS is on for workout_exercises');
select ok(not has_function_privilege('authenticated', 'public.check_workout_limits()', 'execute'),
          'signed-in people cannot call check_workout_limits()');

-- Signed-out visitor
set local role anon;
select throws_ok('select count(*) from public.workout_exercises', '42501', null, 'a visitor cannot read anyone''s workouts');
reset role;

-- User A
set local role authenticated;
select set_config('request.jwt.claims', '{"role": "authenticated", "sub": "11111111-1111-1111-1111-111111111111"}', true);

select lives_ok(
  $$insert into public.workout_exercises (id, day_label, exercise, sets, reps, notes, position)
    values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Day 1', 'Squats', 3, '8-10', '60 kg', 0)$$,
  'a signed-in user can add an exercise');
select results_eq(
  'select user_id from public.workout_exercises',
  array['11111111-1111-1111-1111-111111111111'::uuid],
  'the exercise belongs to the signed-in user, taken from the session');
select throws_ok(
  $$insert into public.workout_exercises (day_label, exercise, sets, reps)
    values ('Day 1', 'Squats', 0, '10')$$,
  '23514', null, 'zero sets is rejected');
select throws_ok(
  $$insert into public.workout_exercises (day_label, exercise, sets, reps)
    values (' Day 1', 'Squats', 3, '10')$$,
  '23514', null, 'day_label with leading space is rejected');
select throws_ok(
  $$insert into public.workout_exercises (user_id, day_label, exercise, sets, reps)
    values ('22222222-2222-2222-2222-222222222222', 'Day 1', 'Squats', 3, '10')$$,
  '42501', null, 'a user cannot insert an exercise as someone else');
select lives_ok(
  $$update public.workout_exercises set sets = 4 where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'$$,
  'a user can update their own exercise');
select is((select sets from public.workout_exercises where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'), 4,
          'sets update takes effect');

-- User B
select set_config('request.jwt.claims', '{"role": "authenticated", "sub": "22222222-2222-2222-2222-222222222222"}', true);

select results_eq('select count(*)::int from public.workout_exercises', array[0], 'user B cannot see user A''s workouts');
select is_empty('update public.workout_exercises set sets = 1 returning id', 'user B cannot update user A''s workouts');
select is_empty('delete from public.workout_exercises returning id', 'user B cannot delete user A''s workouts');

select * from finish();
rollback;
