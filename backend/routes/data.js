import { Router } from 'express'
import { requireAuth, requireUser } from '../middleware/requireAuth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import { authRateLimit } from '../middleware/security.js'
import { exportCsv, importCsv, exportAccount, deleteAccount } from '../controllers/dataController.js'

const router = Router()
const heavy = createRateLimiter({ name: 'data', windowMs: 10 * 60 * 1000, max: 30,
  message: 'Trop d’exports ou d’imports. Réessayez dans quelques minutes.', keyGenerator: (req) => req.user.id })

router.get('/export/:kind.csv', requireAuth, heavy, exportCsv)
router.post('/import/:kind', requireAuth, heavy, importCsv)
router.get('/account', requireUser, heavy, exportAccount)
router.post('/account/delete', requireUser, authRateLimit, deleteAccount)

export default router
