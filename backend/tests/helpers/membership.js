import { vi } from 'vitest'

// Test double for `from('memberships').select(...).eq('user_id', id)`.
export const membershipQuery = (role = 'owner', tenant = { name: 'Acme' }) => ({
  select: vi.fn().mockReturnThis(),
  eq: vi.fn().mockResolvedValue({ data: [{ tenant_id: 'tenant-1', role, tenant }], error: null })
})
