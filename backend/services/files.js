// Private files (logos) on the server's disk, read through short-lived signed URLs.
import { mkdir, readFile, rm, writeFile, access } from 'node:fs/promises'
import { dirname, resolve, sep } from 'node:path'
import { safeEqual, sign } from './tokens.js'

const root = () => resolve(process.env.STORAGE_DIR || 'storage')
export const publicBaseUrl = () => (process.env.PUBLIC_URL || process.env.APP_URL || 'http://localhost:5173').replace(/\/$/, '')

export const filePath = (path) => {
  const target = resolve(root(), String(path))
  if (!target.startsWith(root() + sep)) throw Object.assign(new Error('Chemin invalide.'), { status: 400 })
  return target
}

const signatureFor = (path, expires) => sign(`file:${path}:${expires}`, 'AUTH_SECRET')
export const isValidSignature = (path, expires, signature) =>
  Number(expires) > Date.now() / 1000 && safeEqual(signature, signatureFor(path, Number(expires)))

const attempt = async (operation) => {
  try { return { data: await operation(), error: null } } catch (error) { return { data: null, error } }
}

export const storage = {
  from: () => ({
    upload: (path, bytes) => attempt(async () => {
      await mkdir(dirname(filePath(path)), { recursive: true })
      await writeFile(filePath(path), bytes, { flag: 'wx' })
      return { path }
    }),
    download: (path) => attempt(async () => new Blob([await readFile(filePath(path))])),
    remove: (paths) => attempt(async () => {
      for (const path of paths) await rm(filePath(path), { force: true })
      return paths
    }),
    createSignedUrl: (path, ttl) => attempt(async () => {
      await access(filePath(path))
      const expires = Math.floor(Date.now() / 1000) + ttl
      const encoded = path.split('/').map(encodeURIComponent).join('/')
      return { signedUrl: `${publicBaseUrl()}/api/files/${encoded}?expires=${expires}&signature=${signatureFor(path, expires)}` }
    })
  })
}
