grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- Automatic linkage still requires exact amounts. Differences require owner review.
create or replace function private.salary_income_is_clear(p_title text,p_merchant text,p_employer text)
returns boolean language sql immutable parallel safe set search_path='' as $$
  select coalesce(concat_ws(' ',p_title,p_merchant) !~*
    '(^|[[:space:][:punct:]])(refund|reversal|loan|استرداد|مرتجع|عكس|قرض|سلفة)([[:space:][:punct:]]|$)'
    and (concat_ws(' ',p_title,p_merchant) ~*
      '(^|[[:space:][:punct:]])(salary|wps|payroll|wage|wages|راتب|راتبي|الراتب|رواتب|الرواتب|مرتب|مرتبي)([[:space:][:punct:]]|$)'
      or (char_length(btrim(p_employer))>=3 and
        position(lower(btrim(p_employer)) in lower(concat_ws(' ',p_title,p_merchant)))>0)),false)
$$;

reset role;
revoke masarifi_migration from current_user granted by current_user;
