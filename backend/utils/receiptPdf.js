import PDFDocument from 'pdfkit'
import { fileURLToPath } from 'node:url'

const font = (name) => fileURLToPath(import.meta.resolve(`@expo-google-fonts/inter/${name}.ttf`))
const day = (value) => String(value ?? '').slice(0, 10).split('-').reverse().join('/')
const methods = { cash: 'Espèces', bank_transfer: 'Virement', mobile_money: 'Mobile Money', other: 'Autre', legacy: 'Reprise historique' }

export const createReceiptPdf = (invoice, payment) => {
  const doc = new PDFDocument({ size: 'A5', margin: 40 })
  doc.registerFont('Inter', font('400Regular/Inter_400Regular'))
  doc.registerFont('Inter-Semibold', font('600SemiBold/Inter_600SemiBold'))
  const issuer = invoice.issuer_snapshot || {}
  const amount = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2 }).format(Number(payment.amount)).replace(/\s/gu, ' ')
  const line = (label, value) => {
    if (!value) return
    doc.font('Inter').fontSize(8).fillColor('#64748b').text(label)
    doc.font('Inter-Semibold').fontSize(11).fillColor('#0f172a').text(String(value)).moveDown(0.6)
  }
  doc.font('Inter-Semibold').fontSize(16).text(issuer.company || 'Kadi')
  doc.font('Inter').fontSize(8).fillColor('#64748b').text([issuer.address, issuer.city, issuer.phone].filter(Boolean).join(' · '))
  doc.moveDown(1.5).font('Inter-Semibold').fontSize(18).fillColor('#0f172a').text('REÇU DE PAIEMENT').moveDown()
  line('Reçu de', invoice.client_snapshot?.company_name)
  line('Montant', `${amount} ${payment.currency}`)
  line('Date de réception', day(payment.paid_on))
  line('Moyen', methods[payment.method] || payment.method)
  line('Référence', payment.reference)
  line('Pour la facture', invoice.invoice_number)
  return doc
}
