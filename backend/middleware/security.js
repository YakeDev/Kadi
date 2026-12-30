import { createRateLimiter } from './rateLimit.js'

const parseNumber = (value, fallback) => {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

const buildUserScopedKey = (req) => req.user?.id || req.tenantId || req.ip || 'anonymous'

const authWindowMs = parseNumber(process.env.AUTH_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000)
const authMessage = 'Trop de tentatives sensibles. Réessayez dans quelques minutes.'
const emailOf = (req) => typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase().slice(0, 254) : ''

// The tight quota follows the targeted account, so that visitors sharing one
// address (mobile networks, or a proxy) do not lock each other out. A wider
// per-address quota still bounds mass attempts.
export const authRateLimit = [
  createRateLimiter({
    name: 'auth-address',
    windowMs: authWindowMs,
    max: parseNumber(process.env.AUTH_RATE_LIMIT_IP_MAX, 100),
    message: authMessage
  }),
  createRateLimiter({
    name: 'auth',
    windowMs: authWindowMs,
    max: parseNumber(process.env.AUTH_RATE_LIMIT_MAX, 10),
    message: authMessage,
    keyGenerator: (req) => req.user?.id || `${req.ip}|${emailOf(req)}`
  })
]

// Refresh tokens are long random values: this only bounds abusive traffic.
export const sessionRateLimit = createRateLimiter({
  name: 'session',
  windowMs: authWindowMs,
  max: 600,
  message: authMessage
})

export const uploadRateLimit = createRateLimiter({
  name: 'upload',
  windowMs: authWindowMs,
  max: 30,
  message: 'Trop d’envois de fichiers. Réessayez dans quelques minutes.',
  keyGenerator: buildUserScopedKey
})

export const aiRateLimit = createRateLimiter({
  name: 'ai',
  windowMs: parseNumber(process.env.AI_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  max: parseNumber(process.env.AI_RATE_LIMIT_MAX, 12),
  message: "Trop de requêtes IA pour le moment. Réessayez un peu plus tard.",
  keyGenerator: buildUserScopedKey
})

export const pdfRateLimit = createRateLimiter({
  name: 'pdf',
  windowMs: parseNumber(process.env.PDF_RATE_LIMIT_WINDOW_MS, 15 * 60 * 1000),
  max: parseNumber(process.env.PDF_RATE_LIMIT_MAX, 30),
  message: 'Trop de téléchargements PDF pour le moment. Réessayez un peu plus tard.',
  keyGenerator: buildUserScopedKey
})
