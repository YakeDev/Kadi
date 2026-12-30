import { test, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import ResetPassword from '../pages/ResetPassword.jsx'
const auth = vi.hoisted(() => ({ isLoading: false, resetPassword: vi.fn() }))
vi.mock('../hooks/useAuth.jsx', () => ({ useAuth: () => auth }))
const renderPage = (entry = '/reset-password?token=abc') => render(<MemoryRouter initialEntries={[entry]}><Routes>
  <Route path='/reset-password' element={<ResetPassword />} />
  <Route path='/login' element={<p>Connexion après réinitialisation</p>} />
</Routes></MemoryRouter>)
beforeEach(() => { auth.resetPassword.mockReset() })
test('an address without a link token offers a new request and cannot submit a password', () => {
  renderPage('/reset-password')
  expect(screen.getByRole('alert')).toHaveTextContent('expiré ou déjà utilisé')
  expect(screen.queryByLabelText('Nouveau mot de passe')).toBeNull()
})
test('valid recovery session sets the new password and returns to login', async () => {
  auth.resetPassword.mockResolvedValue(undefined)
  renderPage()
  fireEvent.change(screen.getByLabelText('Nouveau mot de passe'), { target: { value: 'New-password-123' } })
  fireEvent.change(screen.getByLabelText('Confirmation'), { target: { value: 'New-password-123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }))
  await waitFor(() => expect(auth.resetPassword).toHaveBeenCalledWith('New-password-123', 'abc'))
  expect(await screen.findByText('Connexion après réinitialisation')).toBeInTheDocument()
})
test('provider rejects an expired session with an actionable error', async () => {
  auth.resetPassword.mockRejectedValue(new Error('Ce lien est expiré. Demandez un nouveau lien.'))
  renderPage()
  for (const label of ['Nouveau mot de passe', 'Confirmation']) fireEvent.change(screen.getByLabelText(label), { target: { value: 'New-password-123' } })
  fireEvent.click(screen.getByRole('button', { name: 'Enregistrer le mot de passe' }))
  expect(await screen.findByRole('alert')).toHaveTextContent('expiré')
})
