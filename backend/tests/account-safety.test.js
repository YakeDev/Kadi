import { vi as jest } from 'vitest'
import request from 'supertest'
import { emailVerificationTemplate, passwordResetTemplate } from '../utils/templates.js'

let app
let database
let mail
beforeEach(async () => {
  jest.resetModules()
  process.env.AUTH_RATE_LIMIT_MAX = '2'
  mail = jest.fn().mockResolvedValue({ sent: true })
  const query = { select: jest.fn().mockReturnThis(), eq: jest.fn().mockReturnThis(),
    maybeSingle: jest.fn().mockResolvedValue({ data: null, error: null }) }
  database = {
    from: jest.fn(() => query), rpc: jest.fn(),
    auth: { admin: {
      createUser: jest.fn().mockResolvedValue({ data: { user: { id: 'user-1', email: 'a@example.com' } }, error: null }),
      deleteUser: jest.fn().mockResolvedValue({ error: null }),
      getUserById: jest.fn().mockResolvedValue({ data: null, error: new Error('database down') }),
      generateLink: jest.fn()
    } }
  }
  jest.doMock('../models/supabaseClient.js', () => ({ supabase: database, createAuthClient: () => database }))
  jest.doMock('../utils/mailer.js', () => ({ sendMail: mail, isMailConfigured: () => true }))
  app = (await import('../app.js')).default
})

test('a company name cannot inject a link into an account email', () => {
  const companyName = '</h1><a href="https://evil.example">clic</a>'
  for (const html of [emailVerificationTemplate({ verificationUrl: 'https://x', companyName }).html,
    passwordResetTemplate({ resetUrl: 'https://x', companyName }).html]) {
    expect(html).not.toContain('<a href="https://evil.example">')
    expect(html).toContain('&lt;a href=')
  }
})
test('an unreadable logo is refused before any account is created', async () => {
  await request(app).post('/api/auth/signup').send({ email: 'a@example.com', password: 'password123',
    company: 'Acme', logo_file: 'data:image/png;base64,aGVsbG8=' }).expect(400)
  expect(database.auth.admin.createUser).not.toHaveBeenCalled()
})
test('a registration that fails halfway frees the email address', async () => {
  await request(app).post('/api/auth/signup').send({ email: 'a@example.com', password: 'password123', company: 'Acme' })
    .expect(500)
  expect(database.auth.admin.deleteUser).toHaveBeenCalledWith('user-1')
})
test('one address blocked on an account does not block the others', async () => {
  for (let i = 0; i < 2; i += 1) await request(app).post('/api/auth/password/forgot').send({ email: 'a@example.com' }).expect(200)
  await request(app).post('/api/auth/password/forgot').send({ email: 'a@example.com' }).expect(429)
  await request(app).post('/api/auth/password/forgot').send({ email: 'b@example.com' }).expect(200)
})
