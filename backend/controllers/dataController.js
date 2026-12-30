import { supabase, createAuthClient } from '../models/supabaseClient.js'
import { listMemberships } from '../middleware/requireAuth.js'
import { toCsv, parseCsv } from '../utils/csv.js'
import { sanitizeClientPayload, sanitizeProductPayload } from '../utils/validation.js'
import { invoicePaymentSummary, paymentBusinessDate } from '../utils/payments.js'

const MAX_IMPORT_ROWS = 500
const fail = (status, message) => Object.assign(new Error(message), { status })

// Reads every row of one company, beyond the server page size.
const readAll = async (table, columns, tenantId, filter = (query) => query) => {
  const rows = []
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await filter(supabase.from(table).select(columns).eq('tenant_id', tenantId))
      .order('id', { ascending: true }).range(offset, offset + 499)
    if (error) throw error
    rows.push(...(data ?? []))
    if (!data || data.length < 500) return rows
  }
}

const statusLabel = (invoice) => invoice.cancelled_at ? 'Annulée'
  : ({ draft: 'Brouillon', sent: 'Envoyée', overdue: 'En retard', partially_paid: 'Partiellement payée', paid: 'Payée' })[invoice.status] ?? invoice.status
const clientName = (row) => row.client_snapshot?.company_name ?? row.client?.company_name ?? ''

const EXPORTS = {
  invoices: async (tenantId, query) => {
    const clientId = typeof query.client_id === 'string' && query.client_id ? query.client_id : null
    const rows = await readAll('invoices',
      'id, invoice_number, issue_date, due_date, status, currency, subtotal_amount, tax_amount, total_amount, paid_amount, cancelled_at, credit_note_number, client_snapshot, created_by, issued_by, client:clients(company_name)',
      tenantId, (request) => clientId ? request.eq('client_id', clientId) : request)
    const members = await supabase.from('memberships').select('user_id, email').eq('tenant_id', tenantId)
    if (members.error) throw members.error
    const email = new Map((members.data ?? []).map((member) => [member.user_id, member.email]))
    rows.sort((a, b) => String(a.issue_date).localeCompare(String(b.issue_date)))
    return toCsv([
      ['Numéro', (r) => r.invoice_number], ['Date', (r) => r.issue_date], ['Échéance', (r) => r.due_date],
      ['Client', clientName], ['Statut', statusLabel], ['Devise', (r) => r.currency],
      ['Sous-total', (r) => Number(r.subtotal_amount)], ['Taxe', (r) => Number(r.tax_amount || 0)],
      ['Total', (r) => Number(r.total_amount)], ['Reçu', (r) => Number(r.paid_amount || 0)],
      ['Solde', (r) => r.status === 'draft' ? 0 : invoicePaymentSummary(r).balance_due],
      ['Avoir', (r) => r.credit_note_number], ['Créée par', (r) => email.get(r.created_by)], ['Émise par', (r) => email.get(r.issued_by)]
    ], rows)
  },
  payments: async (tenantId) => {
    const rows = await readAll('invoice_payments',
      'id, paid_on, amount, currency, method, reference, voided_at, void_reason, invoice:invoices(invoice_number, client_snapshot)', tenantId)
    rows.sort((a, b) => String(a.paid_on).localeCompare(String(b.paid_on)))
    return toCsv([
      ['Date', (r) => r.paid_on], ['Facture', (r) => r.invoice?.invoice_number], ['Client', (r) => r.invoice?.client_snapshot?.company_name],
      ['Montant', (r) => Number(r.amount)], ['Devise', (r) => r.currency], ['Moyen', (r) => r.method], ['Référence', (r) => r.reference],
      ['Annulé le', (r) => r.voided_at?.slice(0, 10)], ['Motif', (r) => r.void_reason]
    ], rows)
  },
  clients: async (tenantId) => {
    const rows = await readAll('clients', '*', tenantId)
    return toCsv(CLIENT_COLUMNS.map(([label, field]) => [label, (r) => r[field]]), rows)
  }
}

const CLIENT_COLUMNS = [['Nom', 'company_name'], ['Contact', 'contact_name'], ['Email', 'email'], ['Téléphone', 'phone'],
  ['Adresse', 'address'], ['NIF', 'nif'], ['ID Nat', 'national_id'], ['RCCM', 'rccm']]
const PRODUCT_COLUMNS = [['Nom', 'name'], ['Description', 'description'], ['Type', 'item_type'], ['Prix', 'unit_price'],
  ['Devise', 'currency'], ['Référence', 'sku']]

export const exportCsv = async (req, res, next) => {
  try {
    const build = Object.hasOwn(EXPORTS, req.params.kind) ? EXPORTS[req.params.kind] : null
    if (!build) throw fail(404, 'Export inconnu.')
    const csv = await build(req.tenantId, req.query)
    res.setHeader('Content-Type', 'text/csv; charset=utf-8')
    res.setHeader('Content-Disposition', `attachment; filename="${req.params.kind}-${paymentBusinessDate()}.csv"`)
    res.setHeader('Cache-Control', 'private, no-store')
    res.send(csv)
  } catch (error) { next(error) }
}

const IMPORTS = {
  clients: { table: 'clients', columns: CLIENT_COLUMNS, sanitize: sanitizeClientPayload },
  products: { table: 'catalog_items', columns: PRODUCT_COLUMNS, sanitize: sanitizeProductPayload }
}

const fold = (value) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase()

// All rows are validated before any is written: a file is imported fully or not at all.
export const importCsv = async (req, res, next) => {
  try {
    const target = Object.hasOwn(IMPORTS, req.params.kind) ? IMPORTS[req.params.kind] : null
    if (!target) throw fail(404, 'Import inconnu.')
    if (typeof req.body?.csv !== 'string') throw fail(400, 'Fichier CSV manquant.')
    const [header, ...lines] = parseCsv(req.body.csv)
    if (!header || !lines.length) throw fail(400, 'Le fichier doit contenir une ligne de titres et au moins une ligne de données.')
    if (lines.length > MAX_IMPORT_ROWS) throw fail(400, `Un import est limité à ${MAX_IMPORT_ROWS} lignes.`)
    const positions = target.columns.map(([label, field]) => [field, header.findIndex((title) => [fold(label), field].includes(fold(title)))])
    if (positions[0][1] < 0) throw fail(400, `La colonne « ${target.columns[0][0]} » est obligatoire.`)
    const records = lines.map((cells, index) => {
      const payload = {}
      for (const [field, position] of positions) {
        const value = position < 0 ? '' : (cells[position] ?? '').trim()
        if (value) payload[field] = field === 'unit_price' ? Number(value.replace(/\s/gu, '').replace(',', '.')) : value
      }
      try {
        if (target.table === 'catalog_items') payload.currency ||= 'USD'
        return { ...target.sanitize(payload), tenant_id: req.tenantId }
      } catch (error) {
        throw fail(400, `Ligne ${index + 2} : ${error.message}`)
      }
    })
    const { error } = await supabase.from(target.table).insert(records)
    if (error) throw error
    res.status(201).json({ imported: records.length })
  } catch (error) { next(error) }
}

// Everything the account can read, as one portable file.
export const exportAccount = async (req, res, next) => {
  try {
    const memberships = await listMemberships(req.user.id)
    const companies = []
    for (const membership of memberships) {
      const tenantId = membership.tenant_id
      const company = { name: membership.tenant.name, role: membership.role, profile: membership.tenant }
      for (const table of ['clients', 'catalog_items', 'invoices', 'invoice_payments', 'quotes']) {
        company[table] = await readAll(table, '*', tenantId)
      }
      companies.push(company)
    }
    res.setHeader('Content-Disposition', `attachment; filename="kadi-donnees-${paymentBusinessDate()}.json"`)
    res.setHeader('Cache-Control', 'private, no-store')
    res.json({ exported_at: new Date().toISOString(), account: { email: req.user.email }, companies })
  } catch (error) { next(error) }
}

// Removes the sign-in account. Company documents are kept: they are accounting records.
export const deleteAccount = async (req, res, next) => {
  try {
    const password = req.body?.password
    if (typeof password !== 'string' || !password || password.length > 128) throw fail(400, 'Saisissez votre mot de passe.')
    const { error: wrongPassword } = await createAuthClient().auth.signInWithPassword({ email: req.user.email, password })
    if (wrongPassword) throw fail(400, 'Mot de passe invalide.')
    for (const membership of await listMemberships(req.user.id)) {
      if (membership.role !== 'owner') continue
      const { data, error } = await supabase.from('memberships').select('user_id, role').eq('tenant_id', membership.tenant_id)
      if (error) throw error
      const others = (data ?? []).filter((member) => member.user_id !== req.user.id)
      if (others.length && !others.some((member) => member.role === 'owner')) {
        throw fail(409, `Désignez d’abord un autre propriétaire pour « ${membership.tenant.name} » dans Équipe.`)
      }
    }
    const { error } = await supabase.auth.admin.deleteUser(req.user.id)
    if (error) throw error
    res.status(204).send()
  } catch (error) { next(error) }
}
