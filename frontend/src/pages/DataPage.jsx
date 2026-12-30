import { useState } from 'react'
import toast from 'react-hot-toast'
import { api } from '../services/api.js'
import { showErrorToast } from '../utils/errorToast.js'
import { downloadFile } from '../utils/fileDownload.js'
import ConfirmDialog from '../components/ConfirmDialog.jsx'
import { useAuth } from '../hooks/useAuth.jsx'
import { isNativeAndroid } from '../native/platform.js'

const exportsList = [['invoices', 'Factures'], ['payments', 'Versements'], ['clients', 'Clients']]
const importsList = [
  ['clients', 'Clients', 'Nom;Contact;Email;Téléphone;Adresse;NIF;ID Nat;RCCM'],
  ['products', 'Catalogue', 'Nom;Description;Type;Prix;Devise;Référence']
]

const DataPage = () => {
  const { profile, logout } = useAuth()
  const [busy, setBusy] = useState(false)
  const [password, setPassword] = useState('')
  const [confirming, setConfirming] = useState(false)
  const run = async (action) => {
    setBusy(true)
    try { await action() } catch (error) { showErrorToast(toast.error, error) } finally { setBusy(false) }
  }
  const importFile = (kind) => (event) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    run(async () => {
      if (file.size > 1024 * 1024) throw new Error('Fichier trop volumineux (1 Mo maximum).')
      const { data } = await api.post(`/data/import/${kind}`, { csv: await file.text() })
      toast.success(`${data.imported} ligne(s) importée(s)`)
    })
  }
  const remove = () => {
    setConfirming(false)
    run(async () => {
      await api.post('/data/account/delete', { password })
      // The account no longer exists: only the local session remains to clear.
      await logout().catch(() => {})
      window.location.assign('/login')
    })
  }

  return (
    <div className='space-y-5'>
      <h1 className='text-2xl font-semibold'>Mes données</h1>
      {isNativeAndroid() ? <p className='card p-4 text-sm'>Les exports et imports de fichiers se font depuis la version web de Kadi.</p> : <>
        <section aria-label='Exports' className='card p-4 space-y-3'>
          <h2 className='text-lg font-semibold'>Exporter (Excel / CSV)</h2>
          <div className='flex flex-wrap gap-3'>
            {exportsList.map(([kind, label]) => <button key={kind} type='button' className='btn-secondary min-h-11' disabled={busy}
              onClick={() => run(() => downloadFile(`/data/export/${kind}.csv`, `${kind}.csv`))}>{label}</button>)}
            <button type='button' className='btn-secondary min-h-11' disabled={busy}
              onClick={() => run(() => downloadFile('/data/account', 'kadi-donnees.json'))}>Toutes mes données (JSON)</button>
          </div>
        </section>
        {profile?.role === 'viewer' ? null : <section aria-label='Imports' className='card p-4 space-y-4'>
          <h2 className='text-lg font-semibold'>Importer depuis un fichier CSV</h2>
          <p className='text-sm text-[var(--text-muted)]'>500 lignes maximum. Si une ligne est invalide, rien n’est importé.</p>
          {importsList.map(([kind, label, columns]) => <label key={kind} className='block text-sm font-medium'>
            {label}
            <span className='block text-xs font-normal text-[var(--text-muted)]'>Titres de colonnes : {columns}</span>
            <input type='file' accept='.csv,text/csv' className='mt-2 block w-full text-sm' disabled={busy} onChange={importFile(kind)} />
          </label>)}
        </section>}
      </>}
      <section aria-label='Suppression du compte' className='card p-4 space-y-3'>
        <h2 className='text-lg font-semibold text-red-800'>Supprimer mon compte</h2>
        <p className='text-sm text-[var(--text-muted)]'>Votre accès est supprimé. Les factures et pièces comptables des entreprises sont conservées.</p>
        <label htmlFor='delete-password' className='label'>Votre mot de passe</label>
        <input id='delete-password' type='password' autoComplete='current-password' className='input' value={password} onChange={(event) => setPassword(event.target.value)} />
        <button type='button' className='btn-ghost min-h-11 text-red-800' disabled={busy || !password} onClick={() => setConfirming(true)}>Supprimer mon compte</button>
      </section>
      {confirming ? <ConfirmDialog title='Supprimer définitivement votre compte ?' confirmLabel='Supprimer' onConfirm={remove} onCancel={() => setConfirming(false)}>
        <p>Cette action est irréversible.</p>
      </ConfirmDialog> : null}
    </div>
  )
}

export default DataPage
