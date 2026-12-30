import { Router } from 'express'
import { filePath, isValidSignature } from '../services/files.js'

const router = Router()

router.get('/*', (req, res, next) => {
  try {
    const path = decodeURIComponent(req.path.slice(1))
    if (!isValidSignature(path, req.query.expires, req.query.signature)) {
      return res.status(403).json({ message: 'Lien expiré ou invalide.' })
    }
    res.type('png')
    res.setHeader('Cache-Control', 'private, max-age=3600')
    res.sendFile(filePath(path), { dotfiles: 'deny' }, (error) => {
      if (error && !res.headersSent) res.status(404).json({ message: 'Fichier introuvable.' })
    })
  } catch (error) {
    next(error)
  }
})

export default router
