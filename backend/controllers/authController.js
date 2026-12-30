import { randomBytes } from 'crypto'
import { normalizeLogoImage } from '../utils/logoImage.js'
import { refreshSession, resetPassword, verifyEmail } from '../services/auth.js'
import { db, createAuthClient } from '../models/platform.js'
import { isMailConfigured, sendMail } from '../utils/mailer.js'
import { loadCompany, presentCompany } from '../middleware/requireAuth.js'
import { emailVerificationTemplate, passwordResetTemplate } from '../utils/templates.js'
import {
  LOGO_BUCKET,
  normalizeLogoStoragePath,
  resolveStoredLogoUrl,
  sanitizePathSegment
} from '../utils/logoStorage.js'

const PROFILE_OPTIONAL_FIELDS = [
  'logo_url',
  'manager_name',
  'address',
  'city',
  'state',
  'tagline',
  'national_id',
  'rccm',
  'nif',
  'phone',
  'website'
]

const APP_NAME = process.env.APP_NAME || 'Kadi'

const sanitizeUrl = (value, fallback) => {
  if (!value) return fallback
  const trimmed = value.trim()
  if (!trimmed) return fallback
  return trimmed
}

const DEFAULT_APP_URL = process.env.APP_URL || 'http://localhost:5173'
const EMAIL_REDIRECT_URL = sanitizeUrl(process.env.EMAIL_REDIRECT_URL, `${DEFAULT_APP_URL}/login?confirmed=1`)
const PASSWORD_RESET_REDIRECT_URL = sanitizeUrl(
  process.env.PASSWORD_RESET_REDIRECT_URL,
  `${DEFAULT_APP_URL}/reset-password`
)

const inferMimeFromExtension = (extension = '') => {
  switch (extension.toLowerCase()) {
    case 'jpg':
    case 'jpeg':
      return 'image/jpeg'
    case 'png':
      return 'image/png'
    case 'webp':
      return 'image/webp'
    case 'svg':
      return 'image/svg+xml'
    default:
      return 'application/octet-stream'
  }
}

const inferExtensionFromMime = (mime = '') => {
  switch (mime.toLowerCase()) {
    case 'image/jpeg':
      return 'jpg'
    case 'image/png':
      return 'png'
    case 'image/webp':
      return 'webp'
    case 'image/svg+xml':
      return 'svg'
    default:
      return 'png'
  }
}

const decodeBase64Logo = (value, fallbackExtension = '') => {
  if (!value || typeof value !== 'string') {
    throw Object.assign(new Error('Logo invalide.'), { status: 400 })
  }

  const dataUrlMatch = value.match(/^data:(.*?);base64,(.*)$/)
  const base64Payload = dataUrlMatch ? dataUrlMatch[2] : value
  const mimeType = dataUrlMatch ? dataUrlMatch[1] : inferMimeFromExtension(fallbackExtension)

  const buffer = Buffer.from(base64Payload, 'base64')
  if (!buffer || buffer.length === 0) {
    throw Object.assign(new Error('Logo vide ou corrompu.'), { status: 400 })
  }

  const maxSizeBytes = 1 * 1024 * 1024
  if (buffer.length > maxSizeBytes) {
    throw Object.assign(new Error('Logo trop volumineux (1 Mo max).'), { status: 400 })
  }

  let extension = fallbackExtension?.toLowerCase().replace(/[^a-z0-9]/g, '') || ''
  if (!extension) {
    extension = inferExtensionFromMime(mimeType)
  }

  return {
    buffer,
    mimeType: mimeType || inferMimeFromExtension(extension),
    extension: extension || 'png'
  }
}

const uploadLogoForUser = async (userId, buffer, originalFilename = '') => {
  const safeName = sanitizePathSegment(originalFilename.replace(/\.[^/.]+$/, '')) || 'logo'
  const mimeType = 'image/png'
  const extension = 'png'

  const uniqueSuffix = `${Date.now()}-${randomBytes(4).toString('hex')}`
  const filePath = `${sanitizePathSegment(userId)}/${safeName}-${uniqueSuffix}.${extension}`

  const { error: uploadError } = await db.storage
    .from(LOGO_BUCKET)
    .upload(filePath, buffer, {
      cacheControl: '3600',
      upsert: false,
      contentType: mimeType || 'image/png'
    })

  if (uploadError) {
    throw Object.assign(new Error("Le logo n'a pas pu être enregistré. Veuillez vérifier le format et réessayer."), {
      status: 400,
      cause: uploadError
    })
  }

  return filePath
}

const resolveLogoUrlForResponse = async (value, userId) => {
  return resolveStoredLogoUrl(db, value, {
    userId,
    signedUrlTtl: 60 * 60 * 24,
    logPrefix: '[Auth]'
  })
}

// The logo is signed within the folder of the member who uploaded it, so every
// colleague can see it without any change to the storage policies.
const serializeCompany = async (profile, { tenantId, role } = {}) => {
  const { logo_owner_id: owner, ...company } = profile
  return {
    ...company,
    logo_url: await resolveLogoUrlForResponse(company.logo_url, owner),
    tenant_id: tenantId,
    role
  }
}

const dispatchVerificationEmail = async ({ email, companyName }) => {
  if (!isMailConfigured()) return { sent: false, reason: 'transporter_not_configured' }

  const { data, error } = await db.auth.admin.generateLink({
    // The user already exists: 'signup' links create users and can fail with 422.
    // A one-time magic link verifies email ownership and starts a session.
    type: 'magiclink',
    email,
    options: {
      redirectTo: EMAIL_REDIRECT_URL
    }
  })

  if (error) {
    throw Object.assign(new Error("Impossible de générer le lien de confirmation d'email."), {
      status: 500,
      cause: error
    })
  }

  const verificationUrl = data?.properties?.action_link
  if (!verificationUrl) {
    return { sent: false, reason: 'missing_action_link' }
  }

  const template = emailVerificationTemplate({ verificationUrl, companyName })
  const result = await sendMail({
    to: email,
    subject: template.subject,
    html: template.html,
    text: template.text
  })

  return { sent: Boolean(result?.sent), reason: result?.reason, mailer: result }
}

const dispatchPasswordResetEmail = async ({ email, companyName }) => {
  const { data, error } = await db.auth.admin.generateLink({
    type: 'recovery',
    email,
    options: {
      redirectTo: PASSWORD_RESET_REDIRECT_URL
    }
  })

  if (error) {
    throw Object.assign(new Error('Impossible de générer le lien de réinitialisation du mot de passe.'), {
      status: 500,
      cause: error
    })
  }

  const resetUrl = data?.properties?.action_link
  if (!resetUrl) {
    return { sent: false, reason: 'missing_action_link' }
  }

  const template = passwordResetTemplate({ resetUrl, companyName })
  const result = await sendMail({
    to: email,
    subject: template.subject,
    html: template.html,
    text: template.text
  })

  return { sent: Boolean(result?.sent), resetUrl, mailer: result }
}

const validateProfileInput = ({ company, ...fields }) => {
  if (company != null && (typeof company !== 'string' || company.length > 160)) {
    throw Object.assign(new Error('Nom d’entreprise invalide (160 caractères max).'), { status: 400 })
  }
  for (const field of PROFILE_OPTIONAL_FIELDS) {
    const value = fields[field]
    if (field !== 'logo_url' && value != null && (typeof value !== 'string' || value.length > 500)) {
      throw Object.assign(new Error(`Le champ ${field} est invalide (500 caractères max).`), { status: 400 })
    }
  }
}

export const signup = async (req, res, next) => {
  let createdUserId = null
  let createdTenantId = null
  try {
    const { email, password, company, logo_file: logoFile, logo_filename: logoFilename, ...rest } = req.body
    if (typeof email !== 'string' || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
        typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ message: 'Email valide et mot de passe de 8 à 128 caractères requis.' })
    }

    validateProfileInput({ company, ...rest })
    const logoBytes = logoFile
      ? await normalizeLogoImage(decodeBase64Logo(logoFile, String(logoFilename || '').split('.').pop()).buffer)
      : null

    const { data, error } = await db.auth.admin.createUser({
      email,
      password,
      email_confirm: false,
      user_metadata: { company }
    })

    if (error) {
      if (error.message?.toLowerCase().includes('already been registered')) {
        error.status = 409
      }
      throw error
    }

    createdUserId = data.user.id

    const sanitizedRest = {}
    for (const [key, value] of Object.entries(rest)) {
      if (value === undefined) continue
      sanitizedRest[key] = typeof value === 'string' ? value.trim() : value
    }

    let uploadedLogoUrl = null
    if (logoBytes) {
      uploadedLogoUrl = await uploadLogoForUser(data.user.id, logoBytes, logoFilename || 'logo.png')
      sanitizedRest.logo_url = uploadedLogoUrl
    }

    const companyName = company?.trim() || email.split('@')[0]
    createdTenantId = await createCompany(data.user.id, email, companyName)
    const profileData = await saveCompany(createdTenantId, companyUpdate(sanitizedRest, data.user.id))
    const serializedProfile = await serializeCompany(profileData, { tenantId: createdTenantId, role: 'owner' })
    createdUserId = null
    createdTenantId = null
    let verificationStatus = { sent: false }
    try {
      verificationStatus = await dispatchVerificationEmail({
        email,
        companyName: profileData?.company || company || APP_NAME
      })
    } catch (mailError) {
      const reason = mailError?.reason || mailError?.cause?.reason
      if (reason !== 'transporter_not_configured') {
        console.warn('[Auth] Échec de l’envoi du mail de confirmation', mailError)
      }
    }

    const verificationMessage = verificationStatus?.sent
      ? 'Compte créé. Un email de confirmation vous a été envoyé.'
      : verificationStatus?.reason === 'transporter_not_configured'
        ? "Compte créé. La confirmation par email est temporairement indisponible. Réessayez plus tard."
        : "Compte créé, mais le mail de confirmation n'a pas pu être envoyé. Utilisez « Renvoyer le lien » après configuration de l'envoi."

    res.status(201).json({
      user: {
        id: data.user.id,
        email: data.user.email
      },
      profile: serializedProfile,
      emailConfirmationRequired: true,
      emailVerificationSent: Boolean(verificationStatus?.sent),
      logoUploaded: Boolean(uploadedLogoUrl),
      message: verificationMessage
    })
  } catch (error) {
    if (createdTenantId) await db.from('tenants').delete().eq('id', createdTenantId)
    if (createdUserId) {
      // Without this the address stays taken by an account that cannot sign in.
      const { error: cleanupError } = await db.auth.admin.deleteUser(createdUserId)
        .catch((failure) => ({ error: failure }))
      if (cleanupError) console.error('[Auth] Compte incomplet à supprimer', createdUserId, cleanupError.message)
    }
    next(error)
  }
}

const ACCOUNT_TYPES = ['individual', 'freelance', 'company']

const companyUpdate = (fields, userId) => {
  const update = {}
  if (fields.account_type != null) {
    if (!ACCOUNT_TYPES.includes(fields.account_type)) {
      throw Object.assign(new Error('Type de compte invalide.'), { status: 400 })
    }
    update.account_type = fields.account_type
  }
  for (const field of PROFILE_OPTIONAL_FIELDS) {
    if (!(field in fields)) continue
    const value = fields[field]
    if (value != null && (typeof value !== 'string' || value.length > 500)) {
      throw Object.assign(new Error(`Le champ ${field} est invalide (500 caractères max).`), { status: 400 })
    }
    if (field === 'logo_url') {
      update.logo_url = normalizeLogoStoragePath(value, userId)
      update.logo_owner_id = update.logo_url ? userId : null
    } else update[field] = value?.trim() || null
  }
  return update
}

const createCompany = async (userId, email, name) => {
  const { data, error } = await db.rpc('create_kadi_company', { p_user_id: userId, p_email: email, p_name: name })
  if (error) throw error
  return data
}

const COMPANY_RETURN = ['name', 'logo_owner_id', 'account_type', ...PROFILE_OPTIONAL_FIELDS].join(', ')

const saveCompany = async (tenantId, update) => {
  const { data, error } = await db.from('tenants')
    .update({ ...update, updated_at: new Date().toISOString() })
    .eq('id', tenantId).select(COMPANY_RETURN).single()
  if (error) throw error
  return presentCompany(data)
}

// A replaced logo is removed. Issued documents keep their own embedded copy.
const removeReplacedLogo = async (previousPath, previousOwner, nextPath) => {
  if (!previousPath || previousPath === nextPath) return
  try {
    const path = normalizeLogoStoragePath(previousPath, previousOwner)
    const { data, error } = await db.from('tenants').select('id').eq('logo_url', previousPath).limit(1)
    if (error || data?.length) return
    await db.storage.from(LOGO_BUCKET).remove([path])
  } catch (failure) {
    console.warn('[Auth] Ancien logo conservé :', failure.message)
  }
}

// The browser uploads through the API; the image is re-encoded before it is kept.
export const uploadLogo = async (req, res, next) => {
  try {
    const { data, filename } = req.body || {}
    const extension = String(filename || '').split('.').pop()
    const bytes = await normalizeLogoImage(decodeBase64Logo(data, extension).buffer)
    const storagePath = await uploadLogoForUser(req.user.id, bytes, filename || 'logo.png')
    res.status(201).json({ storagePath, previewUrl: await resolveLogoUrlForResponse(storagePath, req.user.id) })
  } catch (error) {
    next(error)
  }
}

export const refresh = async (req, res, next) => {
  try {
    const token = req.body?.refresh_token
    const session = typeof token === 'string' && token.length <= 200 ? await refreshSession(token) : null
    if (!session) return res.status(401).json({ message: 'Session expirée. Reconnectez-vous.' })
    res.json({ session })
  } catch (error) {
    next(error)
  }
}

const INVALID_LINK = 'Ce lien n’est plus valide. Demandez-en un nouveau.'

export const verifyAccount = async (req, res, next) => {
  try {
    const session = typeof req.body?.token === 'string' ? await verifyEmail(req.body.token) : null
    if (!session) return res.status(400).json({ message: INVALID_LINK })
    res.json({ session })
  } catch (error) {
    next(error)
  }
}

export const completePasswordReset = async (req, res, next) => {
  try {
    const { token, password } = req.body || {}
    if (typeof password !== 'string' || password.length < 8 || password.length > 128) {
      return res.status(400).json({ message: 'Le mot de passe doit contenir de 8 à 128 caractères.' })
    }
    if (typeof token !== 'string' || !await resetPassword(token, password)) return res.status(400).json({ message: INVALID_LINK })
    res.json({ message: 'Mot de passe mis à jour.' })
  } catch (error) {
    next(error)
  }
}

export const login = async (req, res, next) => {
  try {
    const { email, password } = req.body
    if (typeof email !== 'string' || email.length > 254 || typeof password !== 'string' || !password || password.length > 128) {
      return res.status(400).json({ message: 'Email et mot de passe requis.' })
    }

    const { data, error } = await createAuthClient().auth.signInWithPassword({
      email,
      password
    })

    if (error) throw error
    res.json(data)
  } catch (error) {
    next(error)
  }
}

export const logout = async (req, res, next) => {
  try {
    const { error } = await db.auth.admin.signOut(req.accessToken, 'local')
    if (error) throw error
    res.status(204).send()
  } catch (error) {
    next(error)
  }
}

// Creates the first company of an account, or updates the active one (owner only).
export const createProfile = async (req, res, next) => {
  try {
    const { id: userId, email } = req.user
    if (!email) return res.status(401).json({ message: 'Authentification requise.' })

    const { company, ...rest } = req.body || {}
    const name = typeof company === 'string' ? company.trim() : ''
    validateProfileInput({ company: name, ...rest })
    const update = companyUpdate(rest, userId)
    if (name) update.name = name

    const membership = await loadCompany(req)
    if (membership && membership.role !== 'owner') {
      return res.status(403).json({ message: 'Seul un propriétaire peut modifier les informations de l’entreprise.' })
    }
    const tenantId = membership?.tenant_id ??
      await createCompany(userId, email, name || req.user.user_metadata?.company || email.split('@')[0])
    const previous = membership?.tenant
    const saved = Object.keys(update).length ? await saveCompany(tenantId, update) : req.profile
    if ('logo_url' in update) await removeReplacedLogo(previous?.logo_url, previous?.logo_owner_id, update.logo_url)

    res.status(200).json(await serializeCompany(saved, { tenantId, role: 'owner' }))
  } catch (error) {
    next(error)
  }
}

export const getProfile = async (req, res, next) => {
  try {
    if (!await loadCompany(req)) {
      return res.status(403).json({ code: 'profile_missing', message: 'Votre espace entreprise n’est pas encore créé.' })
    }
    res.json(await serializeCompany(req.profile, { tenantId: req.tenantId, role: req.role }))
  } catch (error) {
    if (error.code === 'company_forbidden') return res.status(403).json({ code: error.code, message: error.message })
    next(error)
  }
}

const MAIL_UNAVAILABLE = 'L’envoi d’emails est temporairement indisponible. Réessayez plus tard.'

// The answer never depends on whether the account exists: the email is sent
// after responding, so neither the text nor the duration reveals a customer.
const sendAccountEmail = (dispatch, sentMessage) => async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : ''
    if (!email) return res.status(400).json({ message: 'Adresse email requise.' })
    if (!isMailConfigured()) return res.status(503).json({ message: MAIL_UNAVAILABLE })

    res.json({ message: sentMessage })

    const { data: account, error } = await db
      .from('profiles').select('company, email').eq('email', email).maybeSingle()
    if (error) throw error
    if (account) await dispatch({ email, companyName: account.company || APP_NAME })
  } catch (error) {
    if (res.headersSent) console.warn('[Auth] Email de compte non envoyé', error?.message)
    else next(error)
  }
}

export const resendVerificationEmail = sendAccountEmail(dispatchVerificationEmail,
  'Si un compte existe pour cette adresse, un email de confirmation vient de vous être envoyé.')

export const requestPasswordReset = sendAccountEmail(dispatchPasswordResetEmail,
  'Si un compte existe pour cette adresse, un email de réinitialisation vient de vous être envoyé.')

export const changePassword = async (req, res, next) => {
  try {
    const userId = req.user?.id
    const email = req.user?.email
    const currentPassword = req.body?.currentPassword
    const newPassword = req.body?.newPassword

    if (!userId || !email) {
      return res.status(401).json({ message: 'Authentification requise.' })
    }

    if (!currentPassword || !newPassword) {
      return res
        .status(400)
        .json({ message: 'Mot de passe actuel et nouveau mot de passe requis.' })
    }

    if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 128 || typeof currentPassword !== 'string' || currentPassword.length > 128) {
      return res
        .status(400)
        .json({ message: 'Le nouveau mot de passe doit contenir de 8 à 128 caractères.' })
    }

    if (newPassword === currentPassword) {
      return res
        .status(400)
        .json({ message: 'Le nouveau mot de passe doit être différent de l’actuel.' })
    }

    const {
      error: verificationError
    } = await createAuthClient().auth.signInWithPassword({
      email,
      password: currentPassword
    })

    if (verificationError) {
      return res.status(400).json({ message: 'Mot de passe actuel invalide.' })
    }

    const { error: updateError } = await db.auth.admin.updateUserById(userId, {
      password: newPassword
    })

    if (updateError) throw updateError

    res.json({ message: 'Mot de passe mis à jour.' })
  } catch (error) {
    next(error)
  }
}
