import { useId } from 'react'
import { useModalFocus } from '../hooks/useModalFocus.js'

// Explicit confirmation for actions that cannot be undone.
const ConfirmDialog = ({ title, children, confirmLabel, onConfirm, onCancel, busy = false }) => {
  const panelRef = useModalFocus(true, () => { if (!busy) onCancel() })
  const titleId = useId()
  return (
    <div className='fixed inset-0 z-[90] flex items-center justify-center bg-[rgba(15,23,42,0.45)] p-3'>
      <section ref={panelRef} role='alertdialog' aria-modal='true' aria-labelledby={titleId} tabIndex={-1}
        className='max-h-[calc(100dvh-24px)] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5'>
        <h2 id={titleId} className='text-lg font-semibold text-[var(--text-dark)]'>{title}</h2>
        <div className='mt-3 space-y-2 text-sm text-[var(--text-muted)]'>{children}</div>
        <div className='mt-5 flex flex-wrap justify-end gap-3'>
          <button type='button' className='btn-secondary min-h-11' onClick={onCancel} disabled={busy}>Annuler</button>
          <button type='button' className='btn-primary min-h-11' onClick={onConfirm} disabled={busy}>
            {busy ? 'Patientez…' : confirmLabel}
          </button>
        </div>
      </section>
    </div>
  )
}

export default ConfirmDialog
