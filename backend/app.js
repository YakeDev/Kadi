import express from 'express'
import cors from 'cors'
import helmet from 'helmet'
import morgan from 'morgan'
import dotenv from 'dotenv'
import invoicesRouter from './routes/invoices.js'
import quotesRouter from './routes/quotes.js'
import aiRouter from './routes/ai.js'
import clientsRouter from './routes/clients.js'
import productsRouter from './routes/products.js'
import authRouter from './routes/auth.js'
import platformRouter from './routes/platform.js'
import companiesRouter from './routes/companies.js'
import dataRouter from './routes/data.js'
import filesRouter from './routes/files.js'

dotenv.config()

const normalizeOrigin = (value) => value?.trim().replace(/\/$/, '')
const allowedOrigins = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map(normalizeOrigin)
  .filter(Boolean)
// Bundled Capacitor Android assets use this exact HTTPS loopback origin.
// This permits transport only; every business route still requires its JWT
// and tenant authorization. Never allow a wildcard or arbitrary app origin.
const androidOrigin = 'https://localhost'
const isProduction = process.env.NODE_ENV === 'production'
const jsonBodyLimit = process.env.JSON_BODY_LIMIT || '2mb'
const trustProxy = process.env.TRUST_PROXY

if (allowedOrigins.length > 0) {
  console.log(`[CORS] Origines autorisées : ${allowedOrigins.join(', ')}`)
} else if (isProduction) {
  console.error(
    "[CORS] ALLOWED_ORIGINS est vide en production : les requêtes navigateur cross-origin seront refusées."
  )
} else {
  console.warn('[CORS] ALLOWED_ORIGINS est vide – mode développement permissif activé.')
}

const mapDatabaseError = (error) => {
  if (!error) return null

  if (['PT400', 'PT403', 'PT404', 'PT409'].includes(error.code)) {
    return { status: Number(error.code.slice(2)), message: error.message }
  }

  if (error.code === '23505') {
    const constraint = error.constraint || error.message || ''
    if (constraint.includes('catalog_items_tenant_sku_key')) {
      return {
        status: 409,
        message: 'Ce SKU est déjà utilisé pour un autre élément de votre catalogue.'
      }
    }
    return {
      status: 409,
      message: 'Cette valeur doit être unique.'
    }
  }

  if (['42703', '42P01', 'PGRST202', 'PGRST204', 'PGRST205'].includes(error.code)) return { status: 503, message: 'Mise à jour de la base de données requise. Contactez l’administrateur.' }

  if (error.code === '23514') return { status: 409, message: 'Cette opération ne respecte pas les règles de la facture ou du catalogue.' }

  if (error.code === '23503') {
    return {
      status: 409,
      message: 'Cette opération est impossible car la ressource est liée à d’autres données.'
    }
  }

  if (error.code === '22P02') {
    return {
      status: 400,
      message: 'Format de donnée invalide, merci de vérifier les informations envoyées.'
    }
  }

  return null
}

const buildErrorResponse = (error) => {
  const mapped = mapDatabaseError(error)
  if (mapped) {
    return mapped
  }

  const status = Number.isInteger(error?.status) ? error.status : 500
  if (status < 500 && error?.message) {
    return { status, message: error.message }
  }

  return {
    status,
    message:
      status >= 500
        ? 'Une erreur interne est survenue. Veuillez réessayer plus tard.'
        : 'Requête invalide.'
  }
}

const app = express()

if (trustProxy) {
  const proxySetting = trustProxy === 'true' ? 1
    : trustProxy === 'false' ? false
      : /^\d+$/.test(trustProxy) ? Number(trustProxy) : trustProxy
  app.set('trust proxy', proxySetting)
}

app.disable('x-powered-by')

const corsOptions = {
  origin(origin, callback) {
    const normalizedOrigin = normalizeOrigin(origin)

    if (!normalizedOrigin) {
      return callback(null, true)
    }

    if (!isProduction && allowedOrigins.length === 0) {
      return callback(null, true)
    }

    if (normalizedOrigin === androidOrigin || allowedOrigins.includes(normalizedOrigin)) {
      return callback(null, true)
    }

    console.warn(`[CORS] Origine refusée : ${normalizedOrigin}`)
    return callback(
      Object.assign(new Error('Origine non autorisée par la politique CORS.'), {
        status: 403
      })
    )
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Kadi-Tenant']
}

app.use(
  helmet({
    crossOriginResourcePolicy: { policy: 'cross-origin' }
  })
)
app.use(cors(corsOptions))
app.options('*', cors(corsOptions))
// Temporary mitigation for GHSA-27r3-jxmh-p828 (body-parser compressed-body DoS).
// KADI's API accepts uncompressed JSON; rejecting Content-Encoding avoids the vulnerable inflater.
app.use(express.json({ limit: jsonBodyLimit, strict: true, inflate: false }))
// Query strings can carry a client's name or email typed in a search: never log them.
morgan.token('path', (req) => req.originalUrl.split('?')[0])
app.use(morgan(':method :path :status :res[content-length] - :response-time ms'))

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'kadi-backend', time: new Date().toISOString() })
})

app.use('/api/invoices', invoicesRouter)
app.use('/api/quotes', quotesRouter)
app.use('/api/ai', aiRouter)
app.use('/api/clients', clientsRouter)
app.use('/api/products', productsRouter)
app.use('/api/auth', authRouter)
app.use('/api/platform', platformRouter)
app.use('/api/companies', companiesRouter)
app.use('/api/data', dataRouter)
app.use('/api/files', filesRouter)

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  if (res.headersSent) return next(error)
  const { status, message } = buildErrorResponse(error)
  const logPayload = {
    method: req.method,
    path: req.originalUrl.split('?')[0],
    status,
    code: error?.code,
    constraint: error?.constraint,
    originalMessage: error?.message
  }

  if (status >= 500) {
    console.error('[API ERROR]', logPayload, error?.stack)
  } else {
    console.warn('[API WARNING]', logPayload)
  }

  res.status(status).json({ message })
})

export default app
