import { api } from './api.js'

const MAX_BYTES = 1024 * 1024
const TYPES = ['image/png', 'image/jpeg', 'image/webp']

// Only signed addresses of Kadi's own server are displayed.
export const resolveCompanyLogo = async (value) => {
  if (!value) return null
  try {
    const url = new URL(value)
    const server = new URL(import.meta.env.VITE_BACKEND_URL || window.location.origin, window.location.origin)
    return url.origin === server.origin && url.pathname.startsWith('/api/files/') ? value : null
  } catch {
    return null
  }
}

const toDataUrl = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader()
  reader.onload = () => resolve(reader.result)
  reader.onerror = () => reject(new Error('Impossible de lire ce fichier.'))
  reader.readAsDataURL(file)
})

export const uploadCompanyLogo = async (file) => {
  if (!file) throw new Error('Choisissez un logo.')
  if (file.size > MAX_BYTES || !TYPES.includes(file.type)) {
    throw new Error('Choisissez un logo PNG, JPEG ou WebP de 1 Mo maximum.')
  }
  const { data } = await api.post('/auth/logo', { data: await toDataUrl(file), filename: file.name })
  return data
}
