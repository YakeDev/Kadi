-- Continuous numbering per company and year, authorship history, and
-- cancellation by credit note. Issued numbers already in use are never rewritten.
begin;

alter table public.invoices
  add column if not exists created_by uuid,
  add column if not exists issued_by uuid,
  add column if not exists cancelled_at timestamptz,
  add column if not exists cancelled_by uuid,
  add column if not exists cancel_reason text check (length(trim(cancel_reason)) between 3 and 500),
  add column if not exists credit_note_number text;
alter table public.quotes add column if not exists created_by uuid;

-- Drafts receive their definitive number when issued.
update public.invoices set invoice_number = regexp_replace(invoice_number, '^FAC-', 'BRO-')
  where status = 'draft' and invoice_number like 'FAC-%';

alter table public.invoices drop constraint if exists invoices_invoice_number_key;
alter table public.quotes drop constraint if exists quotes_quote_number_key;
create unique index invoices_company_number_key on public.invoices(tenant_id, invoice_number);
create unique index quotes_company_number_key on public.quotes(tenant_id, quote_number);
create unique index invoices_company_credit_note_key on public.invoices(tenant_id, credit_note_number)
  where credit_note_number is not null;

create table public.document_counters (
  tenant_id uuid not null references public.tenants(id) on delete cascade,
  kind text not null check (kind in ('FAC', 'DEV', 'AV')),
  year integer not null,
  last_value integer not null check (last_value > 0),
  primary key (tenant_id, kind, year)
);
alter table public.document_counters enable row level security;
revoke all on public.document_counters from public, anon, authenticated;
grant all on public.document_counters to service_role;

-- The counter row is locked until commit: a rolled back document leaves no gap.
create function public.next_kadi_number(p_tenant_id uuid, p_kind text, p_year integer)
returns text language plpgsql security invoker set search_path = '' as $$
declare n integer;
begin
  insert into public.document_counters as c (tenant_id, kind, year, last_value)
    values (p_tenant_id, p_kind, p_year, 1)
    on conflict (tenant_id, kind, year) do update set last_value = c.last_value + 1
    returning last_value into n;
  return p_kind || '-' || p_year || '-' || case when n < 10000 then lpad(n::text, 4, '0') else n::text end;
end $$;

create function public.number_kadi_invoice()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.status <> 'draft' and new.invoice_number like 'BRO-%' and (TG_OP = 'INSERT' or old.status = 'draft') then
    new.invoice_number := public.next_kadi_number(new.tenant_id, 'FAC', extract(year from new.issue_date)::integer);
  end if;
  return new;
end $$;
-- Runs after guard_kadi_invoice (trigger names are applied in alphabetical order).
create trigger number_kadi_invoice before insert or update on public.invoices
  for each row execute function public.number_kadi_invoice();

create function public.number_kadi_quote()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if new.quote_number like 'AUTO-%' then
    new.quote_number := public.next_kadi_number(new.tenant_id, 'DEV', extract(year from new.issue_date)::integer);
  end if;
  return new;
end $$;
create trigger number_kadi_quote before insert on public.quotes
  for each row execute function public.number_kadi_quote();

create function public.cancel_kadi_invoice(p_tenant_id uuid, p_invoice_id uuid, p_actor_id uuid, p_reason text)
returns text language plpgsql security invoker set search_path = '' as $$
declare bill public.invoices; number text;
begin
  if not public.kadi_can_write(p_actor_id, p_tenant_id) then
    raise exception using errcode = 'PT403', message = 'Accès refusé.';
  end if;
  if p_reason is null or length(trim(p_reason)) not between 3 and 500 then
    raise exception using errcode = 'PT400', message = 'Indiquez le motif de l’annulation (3 à 500 caractères).';
  end if;
  select * into bill from public.invoices where id = p_invoice_id and tenant_id = p_tenant_id for update;
  if not found then raise exception using errcode = 'PT404', message = 'Facture introuvable.'; end if;
  if bill.cancelled_at is not null then return bill.credit_note_number; end if;
  if bill.status = 'draft' then
    raise exception using errcode = 'PT409', message = 'Un brouillon se supprime, il ne s’annule pas.';
  end if;
  if bill.paid_amount <> 0 or bill.status = 'paid' then
    raise exception using errcode = 'PT409', message = 'Annulez d’abord les versements enregistrés sur cette facture.';
  end if;
  number := public.next_kadi_number(p_tenant_id, 'AV',
    extract(year from (current_timestamp at time zone 'Africa/Lubumbashi'))::integer);
  update public.invoices set cancelled_at = now(), cancelled_by = p_actor_id,
    cancel_reason = trim(p_reason), credit_note_number = number where id = bill.id;
  return number;
end $$;

create or replace function public.guard_kadi_invoice()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  if TG_OP = 'DELETE' then
    if old.status <> 'draft' then raise exception using errcode = '23514', message = 'Issued invoice is immutable'; end if;
    return old;
  end if;
  if TG_OP = 'INSERT' and new.paid_amount <> 0 then
    raise exception using errcode = '23514', message = 'Payments must be recorded in the ledger';
  end if;
  if TG_OP = 'UPDATE' then
    if new.paid_amount is distinct from old.paid_amount and pg_trigger_depth() < 2 then
      raise exception using errcode = '23514', message = 'Payments must be recorded in the ledger';
    end if;
    if old.cancelled_at is not null then
      raise exception using errcode = 'PT409', message = 'Une facture annulée ne peut plus changer.';
    end if;
    if new.cancelled_at is not null and (old.status = 'draft' or new.status <> old.status or old.paid_amount <> 0 or
       new.cancel_reason is null or new.credit_note_number is null) then
      raise exception using errcode = 'PT409', message = 'Cette facture ne peut pas être annulée.';
    end if;
    if old.status <> 'draft' then
      if (to_jsonb(new) - 'status' - 'paid_at' - 'version' - 'paid_amount' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason' - 'credit_note_number') is distinct from
         (to_jsonb(old) - 'status' - 'paid_at' - 'version' - 'paid_amount' - 'cancelled_at' - 'cancelled_by' - 'cancel_reason' - 'credit_note_number') then
        raise exception using errcode = '23514', message = 'Issued invoice is immutable';
      end if;
      if not (
        (old.status = 'paid' and new.status = 'paid') or
        (old.status in ('sent', 'overdue', 'partially_paid') and new.status in ('sent', 'overdue', 'partially_paid', 'paid')) or
        (old.status = 'paid' and new.status in ('sent', 'overdue', 'partially_paid') and pg_trigger_depth() >= 2)
      ) then raise exception using errcode = '23514', message = 'Invalid invoice status transition'; end if;
      if old.status = 'paid' and new.paid_at is distinct from old.paid_at and pg_trigger_depth() < 2 then
        raise exception using errcode = '23514', message = 'Payment date is immutable';
      end if;
    end if;
    new.version := old.version + 1;
  end if;
  if new.cancelled_at is null and (new.cancel_reason is not null or new.credit_note_number is not null) or
     new.cancelled_at is not null and new.status = 'draft' then
    raise exception using errcode = '23514', message = 'Invalid cancellation';
  end if;
  if new.paid_amount > 0 and new.paid_amount < new.total_amount and new.status not in ('partially_paid', 'paid') then
    raise exception using errcode = '23514', message = 'Partial settlement must retain its partial status';
  end if;
  if new.status <> 'draft' and (TG_OP = 'INSERT' or old.status = 'draft') then
    if new.client_snapshot is null or jsonb_typeof(new.client_snapshot) <> 'object' or
       new.issuer_snapshot is null or jsonb_typeof(new.issuer_snapshot) <> 'object' or
       new.issued_at is null or new.client_id is null or new.issue_date is null or jsonb_array_length(new.items) = 0 then
      raise exception using errcode = '23514', message = 'Issuing an invoice requires complete snapshots';
    end if;
  end if;
  if new.status = 'paid' and (TG_OP = 'INSERT' or old.status <> 'paid') and new.paid_at is null then
    raise exception using errcode = '23514', message = 'Payment date required';
  end if;
  return new;
end $$;

create or replace function public.guard_kadi_payment()
returns trigger language plpgsql security invoker set search_path = '' as $$
declare bill public.invoices;
begin
  if TG_OP = 'DELETE' then
    raise exception using errcode = '23514', message = 'Payment history cannot be deleted';
  end if;
  if TG_OP = 'UPDATE' then
    if (to_jsonb(new) - 'voided_at' - 'voided_by' - 'void_reason') is distinct from
       (to_jsonb(old) - 'voided_at' - 'voided_by' - 'void_reason') or
       old.voided_at is not null or new.voided_at is null then
      raise exception using errcode = '23514', message = 'Payment history is immutable; void it with a reason';
    end if;
  end if;
  -- Serialize every receipt and correction on its invoice, including direct server writes.
  select * into bill from public.invoices where id = new.invoice_id and tenant_id = new.tenant_id for update;
  if not found then raise exception using errcode = 'PT404', message = 'Facture introuvable.'; end if;
  if TG_OP = 'INSERT' then
    if bill.cancelled_at is not null then raise exception using errcode = 'PT409', message = 'Cette facture est annulée.'; end if;
    if bill.status = 'draft' then raise exception using errcode = 'PT409', message = 'Émettez la facture avant d’enregistrer un versement.'; end if;
    if new.currency <> bill.currency then raise exception using errcode = 'PT409', message = 'Le versement doit utiliser la devise de la facture.'; end if;
    if new.amount > bill.total_amount - bill.paid_amount then
      raise exception using errcode = 'PT409', message = 'Le versement dépasse le solde restant. Actualisez la facture.';
    end if;
    if new.is_legacy or new.method = 'legacy' or new.voided_at is not null then
      raise exception using errcode = 'PT400', message = 'Nouveau versement invalide.';
    end if;
    if new.paid_on > (current_timestamp at time zone 'Africa/Lubumbashi')::date then
      raise exception using errcode = 'PT400', message = 'La date de réception ne peut pas être dans le futur.';
    end if;
  end if;
  return new;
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
    client_snapshot,issuer_snapshot,issued_at,quote_id,quote_number,po_reference,created_by,issued_by)
  values(invoice_id,q.tenant_id,q.client_id,p_invoice_number,'sent',p_issue_date,p_due_date,q.notes,q.items,q.currency,
    q.subtotal_amount,q.tax_rate,q.tax_amount,q.total_amount,q.discount_type,q.discount_value,q.line_discount_amount,q.discount_amount,
    p_client_snapshot,p_issuer_snapshot,now(),q.id,q.quote_number,nullif(trim(p_po_reference),''),p_actor_id,p_actor_id);
  if p_payment is not null then
    perform public.record_kadi_payment(p_tenant_id,invoice_id,(p_payment->>'idempotency_key')::uuid,
      (p_payment->>'amount')::numeric,(p_payment->>'paid_on')::date,p_payment->>'method',p_payment->>'reference',p_actor_id);
  end if;
  update public.quotes set status='converted',converted_invoice_id=invoice_id,converted_at=now(),converted_by=p_actor_id,
    conversion_key=p_operation_id,conversion_payload=spec,client_snapshot=p_client_snapshot,issuer_snapshot=p_issuer_snapshot where id=q.id;
  return invoice_id;
end $$;

revoke all on function public.next_kadi_number(uuid, text, integer), public.number_kadi_invoice(),
  public.number_kadi_quote(), public.cancel_kadi_invoice(uuid, uuid, uuid, text) from public, anon, authenticated;
grant execute on function public.next_kadi_number(uuid, text, integer), public.number_kadi_invoice(),
  public.number_kadi_quote(), public.cancel_kadi_invoice(uuid, uuid, uuid, text) to service_role;

notify pgrst, 'reload schema';
commit;
