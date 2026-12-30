import { supabase } from '../models/supabaseClient.js'

const authenticate = async (req, res) => {
  const authHeader = req.headers.authorization || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null

  if (!token) {
    res.status(401).json({ message: 'Authentification requise.' })
    return null
  }

  const {
    data: { user },
    error
  } = await supabase.auth.getUser(token)

  if (error || !user) {
    res.status(401).json({ message: 'Session invalide.' })
    return null
  }
  req.accessToken = token
  req.user = user
  return user
}

// A signed-in account that may not have a company yet (onboarding and repair).
export const requireUser = async (req, res, next) => {
  try {
    if (await authenticate(req, res)) next()
  } catch (error) {
    next(error)
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const COMPANY_FIELDS = ['tagline', 'logo_url', 'manager_name', 'address', 'city', 'state',
  'national_id', 'rccm', 'nif', 'phone', 'website']
const COMPANY_COLUMNS = ['id', 'name', 'logo_owner_id', 'account_type', ...COMPANY_FIELDS].join(', ')

export const presentCompany = (tenant) => ({
  company: tenant.name ?? '',
  account_type: tenant.account_type ?? 'company',
  logo_owner_id: tenant.logo_owner_id ?? null,
  ...Object.fromEntries(COMPANY_FIELDS.map((field) => [field, tenant[field] ?? (field === 'logo_url' ? null : '')]))
})

// Every company the account belongs to, oldest first.
export const listMemberships = async (userId) => {
  const { data, error } = await supabase.from('memberships')
    .select(`tenant_id, role, created_at, tenant:tenants(${COMPANY_COLUMNS})`)
    .eq('user_id', userId)
  if (error) throw Object.assign(new Error('Profil temporairement indisponible.'), { status: 503 })
  return (data ?? []).filter((row) => row.tenant)
    .sort((a, b) => String(a.created_at).localeCompare(String(b.created_at)))
}

// Sets req.tenantId, req.role and req.profile (the active company). The header
// only selects among the caller's own memberships: it never grants access.
export const loadCompany = async (req) => {
  const requested = req.headers['x-kadi-tenant']
  const memberships = await listMemberships(req.user.id)
  if (requested && (!UUID.test(requested) || !memberships.some((row) => row.tenant_id === requested))) {
    throw Object.assign(new Error('Vous n’avez pas accès à cette entreprise.'), { status: 403, code: 'company_forbidden' })
  }
  const membership = requested ? memberships.find((row) => row.tenant_id === requested) : memberships[0]
  if (!membership) return null
  req.tenantId = membership.tenant_id
  req.role = membership.role
  req.profile = presentCompany(membership.tenant)
  return membership
}

const READ_METHODS = ['GET', 'HEAD', 'OPTIONS']

const companyGate = ({ readOnlyViewers }) => async (req, res, next) => {
  try {
    if (!await authenticate(req, res)) return
    if (!await loadCompany(req)) {
      return res.status(403).json({ code: 'profile_missing', message: 'Votre espace entreprise n’est pas encore créé.' })
    }
    if (readOnlyViewers && req.role === 'viewer' && !READ_METHODS.includes(req.method)) {
      return res.status(403).json({ code: 'read_only', message: 'Votre accès à cette entreprise est en lecture seule.' })
    }
    next()
  } catch (error) {
    if (error.code === 'company_forbidden') return res.status(403).json({ code: error.code, message: error.message })
    next(error)
  }
}

// Business routes: a read-only member can consult but never write.
export const requireAuth = companyGate({ readOnlyViewers: true })
// Any member of the active company, whatever the role (leaving a company).
export const requireMember = companyGate({ readOnlyViewers: false })

export const requireOwner = (req, res, next) => req.role === 'owner'
  ? next()
  : res.status(403).json({ message: 'Seul un propriétaire de l’entreprise peut effectuer cette action.' })
