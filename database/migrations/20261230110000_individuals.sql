-- Individuals and freelancers can issue documents and be billed, not only companies.
begin;
alter table public.tenants add column if not exists account_type text not null default 'company'
  check (account_type in ('individual', 'freelance', 'company'));
alter table public.clients add column if not exists client_type text not null default 'company'
  check (client_type in ('person', 'company'));
notify pgrst, 'reload schema';
commit;
