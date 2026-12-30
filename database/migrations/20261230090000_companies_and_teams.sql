-- Companies become first-class: identity on tenants, several members with roles,
-- and one account can belong to several companies. Additive: the former columns
-- on profiles are kept, so a previous server version can still read them.
begin;

alter table public.tenants
  add column if not exists tagline text,
  add column if not exists logo_url text,
  add column if not exists logo_owner_id uuid,
  add column if not exists manager_name text,
  add column if not exists address text,
  add column if not exists city text,
  add column if not exists state text,
  add column if not exists national_id text,
  add column if not exists rccm text,
  add column if not exists nif text,
  add column if not exists phone text,
  add column if not exists website text,
  add column if not exists updated_at timestamptz not null default now();

-- The oldest profile of each company provides its identity.
with source as (
  select distinct on (tenant_id) * from public.profiles
  where tenant_id is not null order by tenant_id, created_at, id
)
update public.tenants t set
  name = coalesce(nullif(trim(s.company), ''), t.name),
  tagline = s.tagline, logo_url = s.logo_url,
  logo_owner_id = case when s.logo_url is null then null else s.id end,
  manager_name = s.manager_name, address = s.address, city = s.city, state = s.state,
  national_id = s.national_id, rccm = s.rccm, nif = s.nif, phone = s.phone, website = s.website
from source s where s.tenant_id = t.id;

create table public.memberships (
  user_id uuid not null references auth.users(id) on delete cascade,
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  role text not null check (role in ('owner', 'manager', 'viewer')),
  email text not null,
  created_at timestamptz not null default now(),
  primary key (user_id, tenant_id)
);
create index memberships_tenant_idx on public.memberships(tenant_id);
insert into public.memberships(user_id, tenant_id, role, email)
  select id, tenant_id, 'owner', email from public.profiles where tenant_id is not null;

create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  email text not null check (email = lower(email) and length(email) <= 254),
  role text not null check (role in ('manager', 'viewer')),
  invited_by uuid not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz
);
create unique index invitations_pending_key on public.invitations(tenant_id, email) where accepted_at is null;
create index invitations_email_idx on public.invitations(email) where accepted_at is null;

alter table public.memberships enable row level security;
alter table public.invitations enable row level security;
revoke all on public.memberships, public.invitations from public, anon, authenticated;
grant select on public.memberships to authenticated;
grant all on public.memberships, public.invitations to service_role;
create policy memberships_read_self on public.memberships for select to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists tenants_read_own on public.tenants;
create policy tenants_read_own on public.tenants for select to authenticated
  using (id in (select tenant_id from public.memberships where user_id = (select auth.uid())));
drop policy if exists clients_read_own on public.clients;
create policy clients_read_own on public.clients for select to authenticated
  using (tenant_id in (select tenant_id from public.memberships where user_id = (select auth.uid())));
drop policy if exists catalog_read_own on public.catalog_items;
create policy catalog_read_own on public.catalog_items for select to authenticated
  using (tenant_id in (select tenant_id from public.memberships where user_id = (select auth.uid())));
drop policy if exists invoices_read_own on public.invoices;
create policy invoices_read_own on public.invoices for select to authenticated
  using (tenant_id in (select tenant_id from public.memberships where user_id = (select auth.uid())));
drop policy if exists invoice_payments_read_own on public.invoice_payments;
create policy invoice_payments_read_own on public.invoice_payments for select to authenticated
  using (tenant_id in (select tenant_id from public.memberships where user_id = (select auth.uid())));
drop policy if exists quotes_read_own on public.quotes;
create policy quotes_read_own on public.quotes for select to authenticated
  using (tenant_id in (select tenant_id from public.memberships where user_id = (select auth.uid())));

create function public.kadi_can_write(p_actor_id uuid, p_tenant_id uuid)
returns boolean language sql stable security invoker set search_path = '' as $$
  select exists (select 1 from public.memberships
    where user_id = p_actor_id and tenant_id = p_tenant_id and role in ('owner', 'manager'));
$$;

create function public.create_kadi_company(p_user_id uuid, p_email text, p_name text)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare company uuid; clean text := trim(coalesce(p_name, ''));
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0::bigint));
  if length(clean) = 0 or length(clean) > 160 or length(coalesce(p_email, '')) = 0 then
    raise exception using errcode = 'PT400', message = 'Nom d’entreprise invalide (160 caractères max).';
  end if;
  if (select count(*) from public.memberships where user_id = p_user_id and role = 'owner') >= 10 then
    raise exception using errcode = 'PT409', message = 'Un compte peut gérer au maximum 10 entreprises.';
  end if;
  insert into public.tenants(name) values (clean) returning id into company;
  insert into public.profiles(id, tenant_id, email, company) values (p_user_id, company, lower(p_email), clean)
    on conflict (id) do update set tenant_id = coalesce(public.profiles.tenant_id, excluded.tenant_id);
  insert into public.memberships(user_id, tenant_id, role, email) values (p_user_id, company, 'owner', lower(p_email));
  return company;
end $$;

-- Changes a role (or removes the member when p_role is null). The tenant row is
-- locked so two concurrent changes can never leave a company without an owner.
create function public.set_kadi_member(p_actor_id uuid, p_tenant_id uuid, p_user_id uuid, p_role text)
returns void language plpgsql security invoker set search_path = '' as $$
declare current_role_name text;
begin
  perform 1 from public.tenants where id = p_tenant_id for update;
  if p_actor_id <> p_user_id or p_role is not null then
    if not exists (select 1 from public.memberships where user_id = p_actor_id and tenant_id = p_tenant_id and role = 'owner') then
      raise exception using errcode = 'PT403', message = 'Seul un propriétaire peut gérer l’équipe.';
    end if;
  end if;
  select role into current_role_name from public.memberships where user_id = p_user_id and tenant_id = p_tenant_id;
  if current_role_name is null then raise exception using errcode = 'PT404', message = 'Membre introuvable.'; end if;
  if p_role is not null and p_role not in ('owner', 'manager', 'viewer') then
    raise exception using errcode = 'PT400', message = 'Rôle invalide.';
  end if;
  if current_role_name = 'owner' and p_role is distinct from 'owner' and
     (select count(*) from public.memberships where tenant_id = p_tenant_id and role = 'owner') = 1 then
    raise exception using errcode = 'PT409', message = 'Une entreprise doit garder au moins un propriétaire.';
  end if;
  if p_role is null then
    delete from public.memberships where user_id = p_user_id and tenant_id = p_tenant_id;
    update public.profiles set tenant_id = (select m.tenant_id from public.memberships m where m.user_id = p_user_id order by m.created_at limit 1)
      where id = p_user_id and tenant_id = p_tenant_id;
  else
    update public.memberships set role = p_role where user_id = p_user_id and tenant_id = p_tenant_id;
  end if;
end $$;

-- p_email is the confirmed address of the signed-in account, supplied by the server.
create function public.accept_kadi_invitation(p_user_id uuid, p_email text, p_invitation_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare invite public.invitations;
begin
  select * into invite from public.invitations where id = p_invitation_id and email = lower(p_email) for update;
  if not found or invite.accepted_at is not null or invite.expires_at < now() then
    raise exception using errcode = 'PT404', message = 'Invitation introuvable ou expirée.';
  end if;
  insert into public.profiles(id, tenant_id, email) values (p_user_id, invite.tenant_id, lower(p_email))
    on conflict (id) do update set tenant_id = coalesce(public.profiles.tenant_id, excluded.tenant_id);
  insert into public.memberships(user_id, tenant_id, role, email) values (p_user_id, invite.tenant_id, invite.role, lower(p_email))
    on conflict (user_id, tenant_id) do nothing;
  update public.invitations set accepted_at = now() where id = invite.id;
  return invite.tenant_id;
end $$;

-- Kept for the previous server version; it now records the ownership too.
create or replace function public.provision_kadi_profile(p_user_id uuid, p_company text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare tenant uuid; user_email text;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_user_id::text, 0::bigint));
  select tenant_id into tenant from public.profiles where id = p_user_id;
  if tenant is not null then return tenant; end if;
  select email into user_email from auth.users where id = p_user_id;
  if user_email is null or length(trim(coalesce(p_company, ''))) = 0 or length(p_company) > 160 then
    raise exception 'Invalid user or company';
  end if;
  return public.create_kadi_company(p_user_id, user_email, p_company);
end $$;

create or replace function public.record_kadi_payment(p_tenant_id uuid, p_invoice_id uuid, p_payment_id uuid,
  p_amount numeric, p_paid_on date, p_method text, p_reference text, p_actor_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare bill public.invoices; previous public.invoice_payments;
begin
  if not public.kadi_can_write(p_actor_id, p_tenant_id) then
    raise exception using errcode = 'PT403', message = 'Accès refusé.';
  end if;
  select * into bill from public.invoices where id = p_invoice_id and tenant_id = p_tenant_id for update;
  if not found then raise exception using errcode = 'PT404', message = 'Facture introuvable.'; end if;
  select * into previous from public.invoice_payments where id = p_payment_id;
  if found then
    if previous.tenant_id = p_tenant_id and previous.invoice_id = p_invoice_id and previous.amount = p_amount
      and previous.paid_on = p_paid_on and previous.method = p_method and previous.reference is not distinct from p_reference then
      return previous.id;
    end if;
    raise exception using errcode = 'PT409', message = 'Cette clé de versement a déjà été utilisée pour une autre saisie.';
  end if;
  insert into public.invoice_payments(id, tenant_id, invoice_id, amount, currency, paid_on, method, reference, recorded_by)
  values (p_payment_id, p_tenant_id, p_invoice_id, p_amount, bill.currency, p_paid_on, p_method, p_reference, p_actor_id);
  return p_payment_id;
end $$;

create or replace function public.void_kadi_payment(p_tenant_id uuid, p_invoice_id uuid, p_payment_id uuid,
  p_reason text, p_actor_id uuid)
returns uuid language plpgsql security invoker set search_path = '' as $$
declare receipt public.invoice_payments;
begin
  if not public.kadi_can_write(p_actor_id, p_tenant_id) then
    raise exception using errcode = 'PT403', message = 'Accès refusé.';
  end if;
  perform 1 from public.invoices where id = p_invoice_id and tenant_id = p_tenant_id for update;
  if not found then raise exception using errcode = 'PT404', message = 'Facture introuvable.'; end if;
  select * into receipt from public.invoice_payments
    where id = p_payment_id and invoice_id = p_invoice_id and tenant_id = p_tenant_id for update;
  if not found then raise exception using errcode = 'PT404', message = 'Versement introuvable.'; end if;
  if receipt.voided_at is not null then return receipt.id; end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 500 then
    raise exception using errcode = 'PT400', message = 'Un motif de 3 à 500 caractères est requis.';
  end if;
  update public.invoice_payments set voided_at = current_timestamp, voided_by = p_actor_id, void_reason = trim(p_reason)
    where id = receipt.id;
  return receipt.id;
end $$;

create or replace function public.convert_kadi_quote(p_tenant_id uuid,p_quote_id uuid,p_expected_version integer,p_operation_id uuid,
  p_invoice_number text,p_issue_date date,p_due_date date,p_po_reference text,p_payment jsonb,
  p_client_snapshot jsonb,p_issuer_snapshot jsonb,p_actor_id uuid)
returns uuid language plpgsql security invoker set search_path='' as $$
declare q public.quotes; spec jsonb; invoice_id uuid;
begin
  if not public.kadi_can_write(p_actor_id, p_tenant_id) then
    raise exception using errcode='PT403',message='Accès refusé.';
  end if;
  select * into q from public.quotes where id=p_quote_id and tenant_id=p_tenant_id for update;
  if not found then raise exception using errcode='PT404',message='Devis introuvable.'; end if;
  spec:=jsonb_build_object('version',p_expected_version,'issue_date',p_issue_date,'due_date',p_due_date,
    'po_reference',nullif(trim(p_po_reference),''),'payment',p_payment);
  if q.status='converted' then
    if q.conversion_key=p_operation_id and q.conversion_payload=spec then return q.converted_invoice_id; end if;
    raise exception using errcode='PT409',message='Ce devis a déjà été converti en facture.';
  end if;
  if p_expected_version is null or q.version<>p_expected_version then
    raise exception using errcode='PT409',message='Le devis a changé. Rechargez-le avant la conversion.';
  end if;
  if nullif(trim(p_po_reference),'') is null and p_payment is null then
    raise exception using errcode='PT400',message='Un acompte reçu ou une référence PO est obligatoire.';
  end if;
  if p_operation_id is null or p_issue_date is null or p_invoice_number is null or length(p_invoice_number)>80
    or (p_due_date is not null and p_due_date<p_issue_date) or length(trim(p_po_reference))>160 then
    raise exception using errcode='PT400',message='Informations de conversion invalides.';
  end if;
  if not exists(select 1 from public.clients where id=q.client_id and tenant_id=p_tenant_id)
    or jsonb_typeof(p_client_snapshot) is distinct from 'object' or jsonb_typeof(p_issuer_snapshot) is distinct from 'object'
    or (p_client_snapshot->>'id') is distinct from q.client_id::text then
    raise exception using errcode='PT400',message='Informations client ou entreprise invalides.';
  end if;
  invoice_id:=p_operation_id;
  insert into public.invoices(id,tenant_id,client_id,invoice_number,status,issue_date,due_date,notes,items,currency,
    subtotal_amount,tax_rate,tax_amount,total_amount,discount_type,discount_value,line_discount_amount,discount_amount,
    client_snapshot,issuer_snapshot,issued_at,quote_id,quote_number,po_reference)
  values(invoice_id,q.tenant_id,q.client_id,p_invoice_number,'sent',p_issue_date,p_due_date,q.notes,q.items,q.currency,
    q.subtotal_amount,q.tax_rate,q.tax_amount,q.total_amount,q.discount_type,q.discount_value,q.line_discount_amount,q.discount_amount,
    p_client_snapshot,p_issuer_snapshot,now(),q.id,q.quote_number,nullif(trim(p_po_reference),''));
  if p_payment is not null then
    perform public.record_kadi_payment(p_tenant_id,invoice_id,(p_payment->>'idempotency_key')::uuid,
      (p_payment->>'amount')::numeric,(p_payment->>'paid_on')::date,p_payment->>'method',p_payment->>'reference',p_actor_id);
  end if;
  update public.quotes set status='converted',converted_invoice_id=invoice_id,converted_at=now(),converted_by=p_actor_id,
    conversion_key=p_operation_id,conversion_payload=spec,client_snapshot=p_client_snapshot,issuer_snapshot=p_issuer_snapshot where id=q.id;
  return invoice_id;
end $$;

revoke all on function public.kadi_can_write(uuid, uuid), public.create_kadi_company(uuid, text, text),
  public.set_kadi_member(uuid, uuid, uuid, text), public.accept_kadi_invitation(uuid, text, uuid)
  from public, anon, authenticated;
grant execute on function public.kadi_can_write(uuid, uuid), public.create_kadi_company(uuid, text, text),
  public.set_kadi_member(uuid, uuid, uuid, text), public.accept_kadi_invitation(uuid, text, uuid) to service_role;

notify pgrst, 'reload schema';
commit;
