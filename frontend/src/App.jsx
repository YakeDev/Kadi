import { Suspense, lazy } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Toaster } from 'react-hot-toast'
import Login from './pages/Login.jsx'
import CompanySetup from './components/CompanySetup.jsx'
import { useAuth } from './hooks/useAuth.jsx'
import ShellLayout from './components/ShellLayout.jsx'
import NativeRuntime from './components/NativeRuntime.jsx'

const ResetPassword = lazy(() => import('./pages/ResetPassword.jsx'))
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'))
const Facture = lazy(() => import('./pages/Facture.jsx'))
const InvoiceCreate = lazy(() => import('./pages/InvoiceCreate.jsx'))
const Quotes = lazy(() => import('./pages/Quotes.jsx'))
const QuoteDetail = lazy(() => import('./pages/QuoteDetail.jsx'))
const Catalogue = lazy(() => import('./pages/Catalogue.jsx'))
const Clients = lazy(() => import('./pages/Clients.jsx'))
const Company = lazy(() => import('./pages/Company.jsx'))
const PlatformAdmin = lazy(() => import('./pages/PlatformAdmin.jsx'))
const Team = lazy(() => import('./pages/Team.jsx'))
const DataPage = lazy(() => import('./pages/DataPage.jsx'))
const Help = lazy(() => import('./pages/Help.jsx'))

const Loading = () => <p className='p-6 text-center text-[var(--text-muted)]'>Chargement en cours…</p>

const ProtectedLayout = ({ children }) => {
  const { session, isLoading, isPasswordRecovery, needsCompany, logout } = useAuth()

  if (isLoading) {
    return (
      <div className='flex min-h-screen items-center justify-center bg-[var(--bg-base)] text-[var(--text-muted)]'>
        <p>Chargement en cours…</p>
      </div>
    )
  }

  if (isPasswordRecovery) return <Navigate to='/reset-password' replace />

  if (!session) {
    return <Navigate to='/login' replace />
  }

  if (needsCompany) return <CompanySetup onLogout={logout} />

  return <ShellLayout><Suspense fallback={<Loading />}>{children}</Suspense></ShellLayout>
}

const App = () => {
  return (
    <>
      <NativeRuntime />
      <Routes>
        <Route path='/login' element={<Login />} />
        <Route path='/reset-password' element={<Suspense fallback={<Loading />}><ResetPassword /></Suspense>} />
        <Route path='/administration' element={<ProtectedLayout><PlatformAdmin /></ProtectedLayout>} />
        <Route path='/devis' element={<ProtectedLayout><Quotes /></ProtectedLayout>} />
        <Route path='/devis/nouveau' element={<ProtectedLayout><InvoiceCreate documentType='quote' /></ProtectedLayout>} />
        <Route path='/devis/:id' element={<ProtectedLayout><QuoteDetail /></ProtectedLayout>} />
        <Route
          path='/'
          element={
            <ProtectedLayout>
              <Dashboard />
            </ProtectedLayout>
          }
        />
        <Route
          path='/factures'
          element={
            <ProtectedLayout>
              <Facture />
            </ProtectedLayout>
          }
        />
        <Route
          path='/factures/nouvelle'
          element={
            <ProtectedLayout>
              <InvoiceCreate />
            </ProtectedLayout>
          }
        />
        <Route
          path='/catalogue'
          element={
            <ProtectedLayout>
              <Catalogue />
            </ProtectedLayout>
          }
        />
        <Route
          path='/entreprise'
          element={
            <ProtectedLayout>
              <Company />
            </ProtectedLayout>
          }
        />
        <Route path='/donnees' element={<ProtectedLayout><DataPage /></ProtectedLayout>} />
        <Route path='/aide' element={<ProtectedLayout><Help /></ProtectedLayout>} />
        <Route path='/equipe' element={<ProtectedLayout><Team /></ProtectedLayout>} />
        <Route
          path='/clients'
          element={
            <ProtectedLayout>
              <Clients />
            </ProtectedLayout>
          }
        />
        <Route path='*' element={<Navigate to='/' replace />} />
      </Routes>
      <Toaster position='top-right' containerStyle={{ top: 'calc(16px + var(--native-top, 0px))' }} />
    </>
  )
}

export default App
