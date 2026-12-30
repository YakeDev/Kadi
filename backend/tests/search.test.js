import { orContains } from '../utils/search.js'

test('punctuation typed in a search stays inside its quoted value', () => {
  expect(orContains(['name', 'sku'], 'Kivu, SARL (Goma)'))
    .toBe('name.ilike."%Kivu, SARL (Goma)%",sku.ilike."%Kivu, SARL (Goma)%"')
  expect(orContains(['name'], 'a"),tenant_id.neq.(x\\')).toBe('name.ilike."%a\\"),tenant_id.neq.(x\\\\%"')
})
