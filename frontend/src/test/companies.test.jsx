import { beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import CompanySetup from '../components/CompanySetup.jsx'
import Team from '../pages/Team.jsx'

const mocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn(), switchCompany: vi.fn() }))
vi.mock('../services/api.js', () => ({ api: mocks }))
vi.mock('../services/company.js', async (original) => ({ ...(await original()), switchCompany: mocks.switchCompany }))
vi.mock('../hooks/useAuth.jsx', () => ({ useAuth: () => ({ profile: { company: 'Mwamba' } }) }))

const team = (role) => ({ role, user_id: 'me', invitations: [], members: [
  { user_id: 'me', email: 'me@example.invalid', role },
  { user_id: 'other', email: 'other@example.invalid', role: role === 'owner' ? 'viewer' : 'owner' }
] })
beforeEach(() => { Object.values(mocks).forEach((mock) => mock.mockReset()); mocks.get.mockResolvedValue({ data: [] }) })

test('an account without a company can create one or join an invitation', async () => {
  mocks.get.mockResolvedValue({ data: [{ id: 'inv', role: 'manager', company: 'Kivu' }] })
  mocks.post.mockResolvedValue({ data: { id: 'company-2' } })
  render(<CompanySetup onLogout={() => {}} />)
  fireEvent.click(await screen.findByRole('button', { name: 'Rejoindre Kivu' }))
  await waitFor(() => expect(mocks.switchCompany).toHaveBeenCalledWith('company-2'))
  expect(mocks.post).toHaveBeenCalledWith('/companies/invitations/inv/accept')
  fireEvent.change(screen.getByLabelText('Nom de l’entreprise ou de l’activité'), { target: { value: '  Atelier  ' } })
  fireEvent.click(screen.getByRole('button', { name: 'Créer' }))
  await waitFor(() => expect(mocks.post).toHaveBeenCalledWith('/companies', { name: 'Atelier' }))
})

test('an owner manages roles and confirms before removing a member', async () => {
  mocks.get.mockImplementation(async (url) => ({ data: url === '/companies/members' ? team('owner') : [] }))
  mocks.delete.mockResolvedValue({})
  render(<Team />)
  expect(await screen.findByLabelText('Rôle de other@example.invalid')).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: 'Retirer' }))
  expect(mocks.delete).not.toHaveBeenCalled()
  fireEvent.click(within(screen.getByRole('alertdialog')).getByRole('button', { name: 'Retirer' }))
  await waitFor(() => expect(mocks.delete).toHaveBeenCalledWith('/companies/members/other'))
})

test('a read-only member sees the team without management controls', async () => {
  mocks.get.mockImplementation(async (url) => ({ data: url === '/companies/members' ? team('viewer') : [] }))
  render(<Team />)
  expect(await screen.findByRole('button', { name: 'Quitter' })).toBeInTheDocument()
  expect(screen.queryByRole('combobox', { name: /Rôle de/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Inviter' })).not.toBeInTheDocument()
})
