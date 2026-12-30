import { Router } from 'express'
import {
  listInvoices,
  getInvoice,
  createInvoice,
  updateInvoice,
  deleteInvoice,
  cancelInvoice,
  getSummary,
  getTodoItems,
  streamInvoicePdf
} from '../controllers/invoiceController.js'
import { requireAuth } from '../middleware/requireAuth.js'
import { pdfRateLimit } from '../middleware/security.js'
import { listPayments, recordPayment, voidPayment } from '../controllers/paymentController.js'

const router = Router()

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
router.patch('/:id', updateInvoice)
router.delete('/:id', deleteInvoice)

export default router
