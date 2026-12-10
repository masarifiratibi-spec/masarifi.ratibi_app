grant masarifi_migration to current_user with set true, inherit false;
set local role masarifi_migration;

-- T56: ready-made obligation types for a domestic worker's and a driver's salary.
alter table public.obligations drop constraint obligations_type_check;
alter table public.obligations add constraint obligations_type_check check(type in (
  'bill','installment','other','car_installment','personal_loan','buy_now_pay_later',
  'credit_card_installment','rent','utility','subscription','debt',
  'domestic_worker_salary','driver_salary','custom'
));

reset role;
revoke masarifi_migration from current_user granted by current_user;
