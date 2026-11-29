-- Separate 100 g and 100 ml label basis (and serving unit g/ml) on my_foods,
-- and extend daily_totals() to return dietary fiber and all tracked micronutrients for Trends.

-- 1. Separate g and ml on a person's own foods
alter table public.my_foods
  drop constraint my_foods_label_basis_check,
  add constraint my_foods_label_basis_check check (label_basis in ('100g', '100ml', 'serving')),
  add column serving_unit text not null default 'g' check (serving_unit in ('g', 'ml'));

-- 2. Extend daily_totals() with fiber and tracked micronutrients
drop function public.daily_totals(date, date);

create function public.daily_totals(from_date date, to_date date)
returns table (
  log_date date,
  kcal numeric,
  protein numeric,
  carbs numeric,
  fat numeric,
  sodium_mg numeric,
  fiber_g numeric,
  calcium_mg numeric,
  magnesium_mg numeric,
  vitamin_d_mcg numeric,
  iron_mg numeric,
  potassium_mg numeric,
  zinc_mg numeric,
  vitamin_b12_mcg numeric,
  vitamin_c_mg numeric,
  vitamin_a_mcg numeric,
  folate_mcg numeric,
  foods integer
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    l.log_date,
    sum(l.kcal),
    sum(l.protein),
    sum(l.carbs),
    sum(l.fat),
    sum(l.sodium_mg),
    sum(l.fiber_g),
    sum(l.calcium_mg),
    sum(l.magnesium_mg),
    sum(l.vitamin_d_mcg),
    sum(l.iron_mg),
    sum(l.potassium_mg),
    sum(l.zinc_mg),
    sum(l.vitamin_b12_mcg),
    sum(l.vitamin_c_mg),
    sum(l.vitamin_a_mcg),
    sum(l.folate_mcg),
    count(*)::integer
  from public.user_logs l
  where l.user_id = (select auth.uid())
    and l.log_date between from_date and to_date
    and to_date - from_date between 0 and 62
  group by l.log_date
  order by l.log_date;
$$;

comment on function public.daily_totals(date, date) is
  'The signed-in person''s calories, macros, fiber, micronutrients and food count for each day in a range of at most 63 days.';

revoke all on function public.daily_totals(date, date) from public, anon, authenticated;
grant execute on function public.daily_totals(date, date) to authenticated;
