import { supabase } from '../models/supabaseClient.js'
import { isMailConfigured, sendMail } from '../utils/mailer.js'
import { documentEmailTemplate } from '../utils/templates.js'
import { createReceiptPdf } from '../utils/receiptPdf.js'
import { renderPdfBuffer } from '../utils/pdfBuffer.js'
import { buildInvoiceDocument } from './invoiceController.js'

const fail = (status, message) => Object.assign(new Error(message), { status })

export const sendInvoiceByEmail = async (req, res, next) => {
  try {
    if (!isMailConfigured()) throw fail(503, 'L’envoi d’email n’est pas configuré sur ce serveur.')
    const reminder = req.body?.kind === 'reminder'
    const { invoice, document, filename } = await buildInvoiceDocument(req)
    if (invoice.status === 'draft' || invoice.cancelled_at) throw fail(409, 'Seule une facture émise et non annulée peut être envoyée.')
    if (reminder && invoice.status === 'paid') throw fail(409, 'Cette facture est déjà payée.')
    const to = invoice.client_snapshot?.email
    if (!to) throw fail(422, 'La fiche du client ne contenait pas d’adresse email à l’émission.')
    const template = documentEmailTemplate({ invoice, companyName: invoice.issuer_snapshot?.company || req.profile.company, reminder })
    const result = await sendMail({ to, ...template, replyTo: req.user.email,
      attachments: [{ filename, content: await renderPdfBuffer(document) }] })
    if (!result?.sent) throw fail(502, 'L’email n’a pas pu être envoyé. Réessayez.')
    res.json({ sent: true, to })
  } catch (error) { next(error) }
}

export const streamReceipt = async (req, res, next) => {
  try {
    const { data: invoice, error } = await supabase.from('invoices')
      .select('id, invoice_number, client_snapshot, issuer_snapshot')
      .eq('id', req.params.id).eq('tenant_id', req.tenantId).maybeSingle()
    if (error) throw error
    if (!invoice) throw fail(404, 'Facture introuvable.')
    const payment = await supabase.from('invoice_payments').select('id, amount, currency, paid_on, method, reference, voided_at')
      .eq('id', req.params.paymentId).eq('invoice_id', invoice.id).eq('tenant_id', req.tenantId).maybeSingle()
    if (payment.error) throw payment.error
    if (!payment.data || payment.data.voided_at) throw fail(404, 'Aucun reçu pour ce versement.')
    const doc = createReceiptPdf(invoice, payment.data)
    res.setHeader('Content-Type', 'application/pdf')
    res.setHeader('Content-Disposition', `attachment; filename="recu-${invoice.invoice_number.replace(/[^a-z0-9_-]/gi, '-')}.pdf"`)
    res.setHeader('Cache-Control', 'private, no-store')
    doc.on('error', next)
    doc.pipe(res)
    doc.end()
  } catch (error) { next(error) }
}
