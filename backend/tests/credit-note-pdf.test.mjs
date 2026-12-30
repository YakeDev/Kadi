import { test } from 'node:test'
import assert from 'node:assert/strict'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createInvoicePdf } from '../utils/invoicePdf.js'

const render = async (document) => {
  const chunks = []
  await new Promise((resolve, reject) => {
    document.on('data', (chunk) => chunks.push(chunk)); document.on('end', resolve); document.on('error', reject); document.end()
  })
  const pdf = await getDocument({ data: new Uint8Array(Buffer.concat(chunks)), useSystemFonts: true }).promise
  let text = ''
  for (let page = 1; page <= pdf.numPages; page += 1) {
    text += (await (await pdf.getPage(page)).getTextContent()).items.map((item) => item.str).join(' ')
  }
  return text
}
const invoice = { invoice_number: 'FAC-2026-0007', credit_note_number: 'AV-2026-0001', status: 'sent', currency: 'USD',
  issue_date: '2026-03-01', due_date: '2026-03-10', cancelled_at: '2026-03-05T10:00:00Z', cancel_reason: 'Mauvais client',
  total_amount: 10, subtotal_amount: 10, items: [{ description: 'Service', quantity: 1, unitPrice: 10 }] }

test('a cancelled invoice says so and no longer claims a payment', async () => {
  const text = await render(createInvoicePdf(invoice, { company: 'Kivu' }))
  assert.match(text, /Annulée/)
  assert.match(text, /AV-2026-0001/)
  assert.doesNotMatch(text, /Reste à payer|Échue/)
})
test('the credit note carries its own number and names the cancelled invoice', async () => {
  const text = await render(createInvoicePdf(invoice, { company: 'Kivu' }, null, { kind: 'credit' }))
  assert.match(text, /AVOIR/)
  assert.match(text, /AV-2026-0001/)
  assert.match(text, /FAC-2026-0007/)
  assert.match(text, /Mauvais client/)
})
