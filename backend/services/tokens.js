import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

const secretOf = (name) => {
  const value = process.env[name]
  if (!value || value.length < 32) throw Object.assign(new Error(`${name} doit contenir au moins 32 caractères.`), { status: 503 })
  return value
}
const encode = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const hmac = (data, secret) => createHmac('sha256', secret).update(data).digest('base64url')
export const safeEqual = (a, b) => {
  const left = Buffer.from(String(a))
  const right = Buffer.from(String(b))
  return left.length === right.length && timingSafeEqual(left, right)
}

export const signJwt = (claims, secretName) => {
  const body = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode(claims)}`
  return `${body}.${hmac(body, secretOf(secretName))}`
}
// Only tokens produced by signJwt are accepted: the header is never trusted.
export const verifyJwt = (token, secretName) => {
  const [header, payload, signature, extra] = String(token).split('.')
  if (!signature || extra || !safeEqual(signature, hmac(`${header}.${payload}`, secretOf(secretName)))) return null
  const claims = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'))
  return claims.exp > Date.now() / 1000 ? claims : null
}

export const sign = (data, secretName) => hmac(data, secretOf(secretName))
export const randomToken = () => randomBytes(32).toString('base64url')
export const hashToken = (token) => createHash('sha256').update(String(token)).digest('hex')
