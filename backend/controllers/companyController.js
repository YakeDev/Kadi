import { supabase } from '../models/supabaseClient.js'
import { listMemberships } from '../middleware/requireAuth.js'
import { isMailConfigured, sendMail } from '../utils/mailer.js'
import { invitationTemplate } from '../utils/templates.js'

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const fail = (status, message) => Object.assign(new Error(message), { status })
const uuidParam = (value) => {
  if (!UUID.test(value)) throw fail(404, 'Élément introuvable.')
  return value
}
const confirmedEmail = (user) => {
  if (!user.email || !user.email_confirmed_at) throw fail(403, 'Confirmez d’abord votre adresse email.')
  return user.email.toLowerCase()
}
const handle = (action) => async (req, res, next) => {
  try { await action(req, res) } catch (error) { next(error) }
}
const must = ({ data, error }) => {
  if (error) throw error
  return data
}

export const listCompanies = handle(async (req, res) => {
  const memberships = await listMemberships(req.user.id)
  res.json(memberships.map((row) => ({ id: row.tenant_id, name: row.tenant.name, role: row.role })))
})

export const createCompany = handle(async (req, res) => {
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : ''
  if (!name || name.length > 160) throw fail(400, 'Indiquez un nom d’entreprise (160 caractères maximum).')
  const id = must(await supabase.rpc('create_kadi_company', {
    p_user_id: req.user.id, p_email: confirmedEmail(req.user), p_name: name
  }))
  res.status(201).json({ id, name, role: 'owner' })
})

export const listMembers = handle(async (req, res) => {
  const members = must(await supabase.from('memberships').select('user_id, email, role, created_at')
    .eq('tenant_id', req.tenantId).order('created_at', { ascending: true }))
  const invitations = req.role === 'owner'
    ? must(await supabase.from('invitations').select('id, email, role, expires_at')
      .eq('tenant_id', req.tenantId).is('accepted_at', null).order('created_at', { ascending: false }))
    : []
  res.json({ members: members ?? [], invitations: invitations ?? [], role: req.role, user_id: req.user.id })
})

const setMember = async (req, userId, role) => must(await supabase.rpc('set_kadi_member', {
  p_actor_id: req.user.id, p_tenant_id: req.tenantId, p_user_id: userId, p_role: role
}))

export const updateMember = handle(async (req, res) => {
  const role = req.body?.role
  if (!['owner', 'manager', 'viewer'].includes(role)) throw fail(400, 'Rôle invalide.')
  await setMember(req, uuidParam(req.params.userId), role)
  res.status(204).send()
})

// Owners remove members; anyone may leave (checked again inside the database).
export const removeMember = handle(async (req, res) => {
  const userId = uuidParam(req.params.userId)
  if (req.role !== 'owner' && userId !== req.user.id) throw fail(403, 'Seul un propriétaire peut gérer l’équipe.')
  await setMember(req, userId, null)
  res.status(204).send()
})

export const inviteMember = handle(async (req, res) => {
  const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
  const role = req.body?.role
  if (!EMAIL.test(email) || email.length > 254) throw fail(400, 'Indiquez une adresse email valide.')
  if (!['manager', 'viewer'].includes(role)) throw fail(400, 'Choisissez le rôle Gestionnaire ou Lecture seule.')
  const existing = must(await supabase.from('memberships').select('user_id').eq('tenant_id', req.tenantId).eq('email', email))
  if (existing?.length) throw fail(409, 'Cette personne fait déjà partie de l’équipe.')

  // A new invitation replaces any pending one for the same address.
  must(await supabase.from('invitations').delete().eq('tenant_id', req.tenantId).eq('email', email).is('accepted_at', null))
  const invitation = must(await supabase.from('invitations')
    .insert({ tenant_id: req.tenantId, email, role, invited_by: req.user.id })
    .select('id, email, role, expires_at').single())

  let emailSent = false
  if (isMailConfigured()) {
    const template = invitationTemplate({ companyName: req.profile.company, email })
    emailSent = Boolean((await sendMail({ to: email, ...template }))?.sent)
  }
  res.status(201).json({ ...invitation, emailSent })
})

export const cancelInvitation = handle(async (req, res) => {
  must(await supabase.from('invitations').delete()
    .eq('id', uuidParam(req.params.id)).eq('tenant_id', req.tenantId).is('accepted_at', null))
  res.status(204).send()
})

export const myInvitations = handle(async (req, res) => {
  const rows = must(await supabase.from('invitations').select('id, role, expires_at, tenant:tenants(name)')
    .eq('email', confirmedEmail(req.user)).is('accepted_at', null).gt('expires_at', new Date().toISOString()))
  res.json((rows ?? []).map((row) => ({ id: row.id, role: row.role, company: row.tenant?.name ?? '' })))
})

export const acceptInvitation = handle(async (req, res) => {
  const tenantId = must(await supabase.rpc('accept_kadi_invitation', {
    p_user_id: req.user.id, p_email: confirmedEmail(req.user), p_invitation_id: uuidParam(req.params.id)
  }))
  res.json({ id: tenantId })
})
