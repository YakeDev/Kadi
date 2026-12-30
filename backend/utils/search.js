// A search term is data inside a PostgREST `or` filter: quote it so that commas,
// parentheses and quotes cannot change the filter or make it unreadable.
export const orContains = (columns, term) => {
  const value = `"%${String(term).slice(0, 160).replace(/["\\]/g, '\\$&')}%"`
  return columns.map((column) => `${column}.ilike.${value}`).join(',')
}
