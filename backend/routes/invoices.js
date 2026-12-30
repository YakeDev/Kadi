import { Router } from 'express'
import {
  listInvoices,
  getInvoice,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  cancelInvoice,
  duplicateInvoice,
  getSummary,
  getTodoItems,
  streamInvoicePdf
} from '../controllers/invoiceController.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { pdfRateLimit } from '../middleware/security.js'
import { listPayments, recordPayment, voidPayment } from '../controllers/paymentController.js'

import { sendInvoiceByEmail, streamReceipt } from '../controllers/deliveryController.js'
import { createRateLimiter } from '../middleware/rateLimit.js'

const router = Router()
const emailRateLimit = createRateLimiter({ name: 'document-email', windowMs: 60 * 60 * 1000, max: 30,
  message: 'Trop d’envois. Réessayez dans une heure.', keyGenerator: (req) => req.user.id })

router.use(requireAuth)

router.get('/', listInvoices)
router.get('/summary', getSummary)
router.get('/todo', getTodoItems)
router.get('/pdf/:id', pdfRateLimit, streamInvoicePdf)
router.get('/:id/payments', listPayments)
router.post('/:id/payments', recordPayment)
router.post('/:id/payments/:paymentId/void', voidPayment)
router.get('/:id', getInvoice)
router.post('/', createInvoice)
router.post('/:id/cancel', cancelInvoice)
router.post('/:id/duplicate', duplicateInvoice)
router.post('/:id/send', emailRateLimit, sendInvoiceByEmail)
router.get('/:id/payments/:paymentId/receipt', pdfRateLimit, streamReceipt)
router.patch('/:id', updateInvoice)
router.delete('/:id', deleteInvoice)

export default router
