import { beforeEach, expect, test, vi } from 'vitest'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import InvoiceList from '../components/InvoiceList.jsx'

const mocks = vi.hoisted(() => ({ get: vi.fn(), patch: vi.fn(), delete: vi.fn() }))
vi.mock('../services/api.js', () => ({ api: mocks }))

const draft = { id: 'd1', invoice_number: 'FAC-1', status: 'draft', total_amount: 50, currency: 'USD', client: { company_name: 'Client' } }
beforeEach(() => {
  Object.values(mocks).forEach((mock) => mock.mockReset().mockResolvedValue({}))
  mocks.get.mockResolvedValue({ data: { data: [draft], pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 } } })
})
const open = async (name) => {
  render(<MemoryRouter><InvoiceList /></MemoryRouter>)
  fireEvent.click(await screen.findByRole('button', { name }))
}

test('issuing an invoice requires an explicit confirmation', async () => {
  await open('Émettre la facture FAC-1')
  expect(screen.queryByRole('combobox', { name: /Statut de la facture/ })).not.toBeInTheDocument()
  expect(mocks.patch).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Émettre la facture' }))
  await waitFor(() => expect(mocks.patch).toHaveBeenCalledWith('/invoices/d1', { status: 'sent' }))
})

test('a draft can be deleted after confirmation, and cancelling keeps it', async () => {
  await open('Supprimer le brouillon FAC-1')
  fireEvent.click(screen.getByRole('button', { name: 'Annuler' }))
  expect(mocks.delete).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer le brouillon FAC-1' }))
  fireEvent.click(screen.getByRole('button', { name: 'Supprimer' }))
  await waitFor(() => expect(mocks.delete).toHaveBeenCalledWith('/invoices/d1'))
})

test('an unpaid issued invoice is cancelled by a credit note with a reason', async () => {
  mocks.post = vi.fn().mockResolvedValue({})
  mocks.get.mockResolvedValue({ data: { data: [{ ...draft, status: 'sent', paid_amount: 0 }], pagination: { page: 1, pageSize: 10, total: 1, totalPages: 1 } } })
  await open('Annuler la facture FAC-1')
  fireEvent.change(screen.getByLabelText('Motif de l’annulation'), { target: { value: 'Mauvais client' } })
  fireEvent.click(screen.getByRole('button', { name: 'Créer l’avoir' }))
  await waitFor(() => expect(mocks.post).toHaveBeenCalledWith('/invoices/d1/cancel', { reason: 'Mauvais client' }))
})
