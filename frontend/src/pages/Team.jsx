import { useCallback, useEffect, useState } from 'react'
import toast from 'react-hot-toast'
import { api } from '../services/api.js'
import { roleLabels, switchCompany } from '../services/company.js'
import { showErrorToast } from '../utils/errorToast.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { CreateCompanyForm, PendingInvitations } from '../components/CompanySetup.jsx'
import { useAuth } from '../hooks/useAuth.jsx'

const Team = () => {
  const { profile } = useAuth()
  const [team, setTeam] = useState(null)
  const [failed, setFailed] = useState(false)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('manager')
  const [busy, setBusy] = useState(false)
  const [removing, setRemoving] = useState(null)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const { data } = await api.get('/companies/members')
      setTeam(data)
    } catch (error) {
      setFailed(true)
      showErrorToast(toast.error, error)
    }
  }, [])
  useEffect(() => { load() }, [load])

  const run = async (action, success) => {
    setBusy(true)
    try {
      await action()
      if (success) toast.success(success)
      await load()
    } catch (error) {
      showErrorToast(toast.error, error)
      await load()
    } finally {
      setBusy(false)
    }
  }
  const invite = (event) => {
    event.preventDefault()
    run(async () => {
      const { data } = await api.post('/companies/invitations', { email: email.trim(), role })
      setEmail('')
      toast.success(data?.emailSent ? 'Invitation envoyée par email' : 'Invitation enregistrée. Demandez à la personne de se connecter avec cette adresse.')
    })
  }
  const remove = async () => {
    const member = removing
    setRemoving(null)
    if (member.user_id === team.user_id) {
      try {
        await api.delete(`/companies/members/${member.user_id}`)
        switchCompany(null)
      } catch (error) {
        showErrorToast(toast.error, error)
      }
      return
    }
    run(() => api.delete(`/companies/members/${member.user_id}`), 'Membre retiré')
  }
  const isOwner = team?.role === 'owner'

  return (
    <div className='space-y-5'>
      <header>
        <h1 className='text-2xl font-semibold'>Équipe et entreprises</h1>
        <p className='text-sm text-[var(--text-muted)]'>{profile?.company}</p>
      </header>
      <PendingInvitations />
      {failed ? <button type='button' className='btn-secondary min-h-11' onClick={load}>Réessayer</button> : null}
      {team ? <section aria-label='Membres' className='card p-4 space-y-3'>
        <h2 className='text-lg font-semibold'>Membres</h2>
        <p className='text-xs text-[var(--text-muted)]'>Le gestionnaire crée et encaisse. La lecture seule consulte sans rien modifier. Seul le propriétaire gère l’équipe et l’identité de l’entreprise.</p>
        {team.members.map((member) => {
          const self = member.user_id === team.user_id
          return <div key={member.user_id} className='flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border)] pt-3'>
            <p className='min-w-0 break-all text-sm'>{member.email}{self ? ' (vous)' : ''}</p>
            <div className='flex flex-wrap items-center gap-2'>
              {isOwner ? <select aria-label={`Rôle de ${member.email}`} className='input !w-auto' value={member.role} disabled={busy}
                onChange={(event) => run(() => api.patch(`/companies/members/${member.user_id}`, { role: event.target.value }), 'Rôle modifié')}>
                {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select> : <span className='text-sm text-[var(--text-muted)]'>{roleLabels[member.role]}</span>}
              {isOwner || self ? <button type='button' className='btn-ghost min-h-11 text-red-800' disabled={busy} onClick={() => setRemoving(member)}>{self ? 'Quitter' : 'Retirer'}</button> : null}
            </div>
          </div>
        })}
      </section> : null}
      {isOwner ? <form onSubmit={invite} className='card p-4 space-y-3'>
        <h2 className='text-lg font-semibold'>Inviter une personne</h2>
        <label htmlFor='invite-email' className='label'>Adresse email</label>
        <input id='invite-email' type='email' className='input' required value={email} onChange={(event) => setEmail(event.target.value)} />
        <label htmlFor='invite-role' className='label'>Rôle</label>
        <select id='invite-role' className='input' value={role} onChange={(event) => setRole(event.target.value)}>
          <option value='manager'>{roleLabels.manager}</option>
          <option value='viewer'>{roleLabels.viewer}</option>
        </select>
        <button type='submit' className='btn-primary min-h-11' disabled={busy}>Inviter</button>
        {team.invitations.map((invitation) => <div key={invitation.id} className='flex flex-wrap items-center justify-between gap-2 text-sm'>
          <span className='break-all'>{invitation.email} · {roleLabels[invitation.role]} · en attente</span>
          <button type='button' className='btn-ghost min-h-11' disabled={busy} onClick={() => run(() => api.delete(`/companies/invitations/${invitation.id}`), 'Invitation annulée')}>Annuler l’invitation</button>
        </div>)}
      </form> : null}
      <CreateCompanyForm title='Créer une autre entreprise' />
      {removing ? <ConfirmDialog title={removing.user_id === team.user_id ? 'Quitter cette entreprise ?' : 'Retirer ce membre ?'}
        confirmLabel={removing.user_id === team.user_id ? 'Quitter' : 'Retirer'} onConfirm={remove} onCancel={() => setRemoving(null)}>
        <p>{removing.email} n’aura plus accès aux documents de cette entreprise.</p>
      </ConfirmDialog> : null}
    </div>
  )
}

export default Team
