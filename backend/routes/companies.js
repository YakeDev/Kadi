import { Router } from 'express'
import { requireAuth, requireMember, requireUser, requireOwner } from '../middleware/requireAuth.js'
import { createRateLimiter } from '../middleware/rateLimit.js'
import {
  listCompanies, createCompany, listMembers, updateMember, removeMember,
  inviteMember, cancelInvitation, myInvitations, acceptInvitation
} from '../controllers/companyController.js'

const router = Router()
const inviteLimit = createRateLimiter({ name: 'invite', windowMs: 60 * 60 * 1000, max: 20,
  message: 'Trop d’invitations. Réessayez dans une heure.', keyGenerator: (req) => req.user.id })
router.get('/', requireUser, listCompanies)
router.post('/', requireUser, inviteLimit, createCompany)
router.get('/invitations/mine', requireUser, myInvitations)
router.post('/invitations/:id/accept', requireUser, acceptInvitation)
router.get('/members', requireAuth, listMembers)
router.patch('/members/:userId', requireAuth, requireOwner, updateMember)
router.delete('/members/:userId', requireMember, removeMember)
router.post('/invitations', requireAuth, requireOwner, inviteLimit, inviteMember)
router.delete('/invitations/:id', requireAuth, requireOwner, cancelInvitation)

export default router
