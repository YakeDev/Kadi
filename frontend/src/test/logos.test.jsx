import { test, expect, vi, beforeEach } from 'vitest'
const mocks = vi.hoisted(() => ({ post: vi.fn() }))
vi.mock('../services/api.js', () => ({ api: { post: mocks.post } }))
import { resolveCompanyLogo, uploadCompanyLogo } from '../services/logos.js'

beforeEach(() => { mocks.post.mockReset() })

test('keeps the complete signed address of the server and rejects anything else', async () => {
  const url = `${window.location.origin}/api/files/user-1/logo.png?expires=1&signature=abc`
  expect(await resolveCompanyLogo(url)).toBe(url)
  expect(await resolveCompanyLogo('https://evil.example/api/files/logo.png')).toBeNull()
  expect(await resolveCompanyLogo('user-1/logo.png')).toBeNull()
})
test('sends the image to the server and returns its stored path and preview', async () => {
  mocks.post.mockResolvedValue({ data: { storagePath: 'user-1/logo.png', previewUrl: 'https://signed' } })
  const result = await uploadCompanyLogo(new File(['png'], 'logo.png', { type: 'image/png' }))
  expect(result.storagePath).toBe('user-1/logo.png')
  expect(mocks.post).toHaveBeenCalledWith('/auth/logo', { data: 'data:image/png;base64,cG5n', filename: 'logo.png' })
})
test('refuses SVG and oversized files before any network call', async () => {
  await expect(uploadCompanyLogo(new File(['<svg/>'], 'logo.svg', { type: 'image/svg+xml' }))).rejects.toThrow(/PNG, JPEG ou WebP/)
  await expect(uploadCompanyLogo(new File([new Uint8Array(1024 * 1024 + 1)], 'x.png', { type: 'image/png' }))).rejects.toThrow(/1 Mo/)
  expect(mocks.post).not.toHaveBeenCalled()
})
