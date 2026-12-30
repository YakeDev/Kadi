import test from 'node:test'
import assert from 'node:assert/strict'
import sharp from 'sharp'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { createInvoicePdf } from '../utils/invoicePdf.js'

const pageText = async (invoice, issuer, logo) => {
  const doc = createInvoicePdf(invoice, issuer, logo)
  const chunks = []
  doc.on('data', (chunk) => chunks.push(chunk))
  const done = new Promise((resolve) => doc.on('end', resolve))
  doc.end()
  await done
  const pdf = await getDocument({ data: new Uint8Array(Buffer.concat(chunks)) }).promise
  const content = await (await pdf.getPage(1)).getTextContent()
  return content.items.map((item) => item.str).join('')
}
const base = { invoice_number: 'F-1', status: 'sent', currency: 'USD', issue_date: '2020-01-01',
  total_amount: 10, items: [{ description: 'x', quantity: 1, unitPrice: 10 }], client: { company_name: 'Client' } }

for (const pdf_template of ['classic', 'sober', 'minimal']) {
  test(`${pdf_template}: the issuer name is printed beside a logo`, async () => {
    const logo = await sharp({ create: { width: 90, height: 40, channels: 3, background: '#123456' } }).png().toBuffer()
    assert.match(await pageText({ ...base, pdf_template }, { company: 'Societe Mwamba SARL' }, logo), /Societe Mwamba SARL/)
  })
}
test('Lingala and extended Latin letters survive in the PDF', async () => {
  const name = 'M\u0254\u0301s\u0254l\u0254 B\u025Bl\u025B \u0141\u00F3d\u017A'
  const text = await pageText({ ...base, client: { company_name: name } }, { company: 'K' }, null)
  assert.ok(text.normalize('NFD').includes(name.normalize('NFD')), text)
})
test('an unpaid invoice past its due date is printed as overdue', async () => {
  assert.match(await pageText({ ...base, due_date: '2020-02-01' }, { company: 'K' }, null), /Échue/)
})
