import { useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { api } from '../services/api.js'
import { roleLabels, switchCompany } from '../services/company.js'
import { showErrorToast } from '../utils/errorToast.js'

export const PendingInvitations = () => {
  const [invitations, setInvitations] = useState([])
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let active = true
    Promise.resolve(api.get('/companies/invitations/mine'))
      .then((response) => { if (active && Array.isArray(response?.data)) setInvitations(response.data) })
      .catch(() => {})
    return () => { active = false }
  }, [])
  const accept = async (id) => {
    setBusy(true)
    try {
      const { data } = await api.post(`/companies/invitations/${id}/accept`)
      switchCompany(data.id)
    } catch (error) {
      showErrorToast(toast.error, error)
      setBusy(false)
    }
  }
  if (!invitations.length) return null
  return (
    <section aria-label='Invitations reçues' className='card p-4 space-y-3'>
      <h2 className='text-lg font-semibold'>Invitations reçues</h2>
      {invitations.map((invitation) => (
        <div key={invitation.id} className='flex flex-wrap items-center justify-between gap-3'>
          <p className='text-sm'><strong>{invitation.company}</strong> · {roleLabels[invitation.role]}</p>
          <button type='button' className='btn-primary min-h-11' disabled={busy} onClick={() => accept(invitation.id)}>Rejoindre {invitation.company}</button>
        </div>
      ))}
    </section>
  )
}

export const CreateCompanyForm = ({ title }) => {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const submit = async (event) => {
    event.preventDefault()
    if (!name.trim() || busy) return
    setBusy(true)
    try {
      const { data } = await api.post('/companies', { name: name.trim() })
      switchCompany(data.id)
    } catch (error) {
      showErrorToast(toast.error, error)
      setBusy(false)
    }
  }
  return (
    <form onSubmit={submit} className='card p-4 space-y-3'>
      <h2 className='text-lg font-semibold'>{title}</h2>
      <label htmlFor='new-company-name' className='label'>Nom de l’entreprise ou de l’activité</label>
      <input id='new-company-name' className='input' maxLength={160} required value={name} onChange={(event) => setName(event.target.value)} />
      <button type='submit' className='btn-primary min-h-11' disabled={busy || !name.trim()}>{busy ? 'Création…' : 'Créer'}</button>
    </form>
  )
}

// First screen of an account that belongs to no company yet.
const CompanySetup = ({ onLogout }) => (
  <main className='mx-auto w-full max-w-lg space-y-5 px-4 py-10'>
    <h1 className='text-2xl font-semibold'>Terminez votre inscription</h1>
    <p className='text-sm text-[var(--text-muted)]'>Créez votre espace, ou rejoignez l’entreprise qui vous a invité.</p>
    <PendingInvitations />
    <CreateCompanyForm title='Créer mon espace' />
    <button type='button' className='btn-ghost min-h-11' onClick={onLogout}>Se déconnecter</button>
  </main>
)

export default CompanySetup
