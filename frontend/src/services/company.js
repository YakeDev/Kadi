// The company the user is working in. The server checks the membership on every
// request: this value only chooses among the account's own companies.
const KEY = 'kadi.company'
const storage = () => { try { return window.localStorage } catch { return null } }

export const getActiveCompany = () => storage()?.getItem(KEY) || null
export const setActiveCompany = (id) => {
  if (id) storage()?.setItem(KEY, id)
  else storage()?.removeItem(KEY)
}
// A full reload guarantees that nothing from the previous company stays on screen.
export const switchCompany = (id) => {
  setActiveCompany(id)
  window.location.assign('/')
}

export const roleLabels = { owner: 'Propriétaire', manager: 'Gestionnaire', viewer: 'Lecture seule' }
