import { useEffect, useId, useState } from 'react'
import { Link } from 'react-router-dom'
import { CircleHelp, Database, Users } from 'lucide-react'
import { api } from '../services/api.js'
import { getActiveCompany, roleLabels, switchCompany } from '../services/company.js'

// Shown in the account menu, web and Android.
const CompanySwitcher = ({ onNavigate }) => {
  const [companies, setCompanies] = useState([])
  const selectId = useId()
  useEffect(() => {
    let active = true
    Promise.resolve(api.get('/companies'))
      .then((response) => { if (active && Array.isArray(response?.data)) setCompanies(response.data) })
      .catch(() => {})
    return () => { active = false }
  }, [])
  return (
    <div className='space-y-2 px-3 py-2'>
      {companies.length > 1 ? (
        <div>
          <label htmlFor={selectId} className='text-xs font-semibold text-[var(--text-muted)]'>Entreprise active</label>
          <select id={selectId} className='input mt-1' value={getActiveCompany() || companies[0].id}
            onChange={(event) => switchCompany(event.target.value)}>
            {companies.map((company) => <option key={company.id} value={company.id}>{company.name} · {roleLabels[company.role]}</option>)}
          </select>
        </div>
      ) : null}
      <Link to='/equipe' onClick={onNavigate} className='flex min-h-11 items-center gap-2 text-sm text-[var(--text-dark)]'>
        <Users aria-hidden='true' className='h-4 w-4' />Équipe et entreprises
      </Link>
      <Link to='/donnees' onClick={onNavigate} className='flex min-h-11 items-center gap-2 text-sm text-[var(--text-dark)]'>
        <Database aria-hidden='true' className='h-4 w-4' />Mes données
      </Link>
      <Link to='/aide' onClick={onNavigate} className='flex min-h-11 items-center gap-2 text-sm text-[var(--text-dark)]'>
        <CircleHelp aria-hidden='true' className='h-4 w-4' />Aide
      </Link>
    </div>
  )
}

export default CompanySwitcher
