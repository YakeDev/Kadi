import { Router } from 'express'
import {
  signup,
  login,
  logout,
  createProfile,
  getProfile,
  resendVerificationEmail,
  requestPasswordReset,
  changePassword,
  uploadLogo,
  refresh,
  verifyAccount,
  completePasswordReset
} from '../controllers/authController.js'
import { requireUser } from '../middleware/requireAuth.js'
import { authRateLimit, sessionRateLimit, uploadRateLimit } from '../middleware/security.js'

const router = Router()

router.post('/signup', authRateLimit, signup)
router.post('/login', authRateLimit, login)
router.post('/logout', requireUser, logout)
router.post('/profile', requireUser, createProfile)
router.get('/profile', requireUser, getProfile)
router.post('/resend-verification', authRateLimit, resendVerificationEmail)
router.post('/password/forgot', authRateLimit, requestPasswordReset)
router.post('/password/change', requireUser, authRateLimit, changePassword)
router.post('/password/reset', authRateLimit, completePasswordReset)
router.post('/verify', authRateLimit, verifyAccount)
router.post('/refresh', sessionRateLimit, refresh)
router.post('/logo', requireUser, uploadRateLimit, uploadLogo)

export default router
