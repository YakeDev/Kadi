import { test, expect, vi, beforeEach } from 'vitest'
import { render, screen, waitFor, act } from '@testing-library/react'
import { AuthProvider, useAuth } from '../hooks/useAuth.jsx'
const mocks = vi.hoisted(() => ({ callback: null, get: vi.fn(), post: vi.fn(), signOut: vi.fn(), unsubscribe: vi.fn() }))
vi.mock('../services/logos.js', () => ({ resolveCompanyLogo: async (value) => value }))
vi.mock('../services/session.js', () => ({
  getCurrentSession: async () => null,
  onSessionChange: (callback) => { mocks.callback = callback; return mocks.unsubscribe },
  signOut: mocks.signOut, signIn: vi.fn(), verifyEmail: vi.fn(), completePasswordReset: vi.fn()
}))
vi.mock('../services/api.js', () => ({ api: { get: mocks.get, post: mocks.post } }))
const session = (id) => ({ user: { id, email: `${id}@example.com` }, access_token: 'test' })
const Probe = () => {
  const auth = useAuth()
  return <div><span data-testid='company'>{auth.profile.company}</span><span data-testid='recovery'>{String(auth.isPasswordRecovery)}</span><span data-testid='admin'>{String(auth.isSuperAdmin)}</span></div>
}
beforeEach(() => { mocks.get.mockReset(); mocks.post.mockReset().mockResolvedValue({ data: { is_super_admin: false } }); mocks.unsubscribe.mockReset(); window.history.replaceState({}, '', '/') })

test('a session change hydrates the profile', async () => {
  let insideCallback = false
  mocks.get.mockImplementation(async () => {
    expect(insideCallback).toBe(false)
    return { data: { company: 'Entreprise' } }
  })
  render(<AuthProvider><Probe /></AuthProvider>)
  await act(async () => {})
  act(() => {
    insideCallback = true
    const result = mocks.callback('TOKEN_REFRESHED', session('one'))
    expect(result).toBeUndefined()
    insideCallback = false
  })
  await waitFor(() => expect(screen.getByTestId('company')).toHaveTextContent('Entreprise'))
})
test('a delayed profile from the previous account cannot overwrite the next account', async () => {
  let resolveOld
  mocks.get.mockImplementationOnce(() => new Promise((resolve) => { resolveOld = resolve }))
    .mockResolvedValueOnce({ data: { company: 'Second account' } })
  render(<AuthProvider><Probe /></AuthProvider>)
  await act(async () => {})
  act(() => mocks.callback('SIGNED_IN', session('one')))
  await waitFor(() => expect(mocks.get).toHaveBeenCalledTimes(1))
  act(() => mocks.callback('SIGNED_OUT', null))
  act(() => mocks.callback('SIGNED_IN', session('two')))
  await waitFor(() => expect(screen.getByTestId('company')).toHaveTextContent('Second account'))
  await act(async () => resolveOld({ data: { company: 'First account secret' } }))
  expect(screen.getByTestId('company')).toHaveTextContent('Second account')
})
test('a password reset link opens the recovery flow without fetching a profile', async () => {
  window.history.replaceState({}, '', '/reset-password?token=abc')
  render(<AuthProvider><Probe /></AuthProvider>)
  await act(async () => {})
  act(() => mocks.callback('SIGNED_IN', session('one')))
  expect(screen.getByTestId('recovery')).toHaveTextContent('true')
  expect(mocks.get).not.toHaveBeenCalled()
})

test('a delayed admin capability from the previous account cannot promote the next account', async () => {
  let resolveOld
  mocks.get.mockResolvedValue({ data: { company: 'Company' } })
  mocks.post.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve }))
    .mockResolvedValue({ data: { is_super_admin: false } })
  render(<AuthProvider><Probe /></AuthProvider>)
  await act(async () => {})
  act(() => mocks.callback('SIGNED_IN', session('one')))
  await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(1))
  act(() => mocks.callback('SIGNED_OUT', null))
  act(() => mocks.callback('SIGNED_IN', session('two')))
  await waitFor(() => expect(mocks.post).toHaveBeenCalledTimes(2))
  await act(async () => resolveOld({ data: { is_super_admin: true } }))
  expect(screen.getByTestId('admin')).toHaveTextContent('false')
})
