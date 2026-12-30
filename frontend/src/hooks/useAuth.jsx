import { createContext, useContext, useEffect, useMemo, useState, useCallback, useRef } from 'react'
import toast from 'react-hot-toast'
import { resolveCompanyLogo } from '../services/logos.js'
import { api } from '../services/api.js'
import { completePasswordReset, getCurrentSession, onSessionChange, signIn, signOut, verifyEmail } from '../services/session.js'
import { getActiveCompany, setActiveCompany } from '../services/company.js'
import { isNativeAndroid } from '../native/platform.js'

const AuthContext = createContext()
const emptyProfile = {
  company: '', tagline: '', logo_url: null, manager_name: '', address: '', city: '',
  state: '', national_id: '', rccm: '', nif: '', phone: '', website: ''
}
const fallbackProfile = (user) => ({
  ...emptyProfile, company: user?.user_metadata?.company || user?.email?.split('@')[0] || ''
})
const urlToken = (name) => new URLSearchParams(window.location.search).get(name)
const recoveryLocation = () => window.location.pathname === '/reset-password' && Boolean(urlToken('token'))

// The confirmation link carries a one-time token: exchange it, then hide it.
const confirmEmailFromLink = async () => {
  const token = urlToken('verify')
  if (!token) return
  const url = new URL(window.location.href)
  url.searchParams.delete('verify')
  window.history.replaceState(window.history.state, '', url)
  try {
    await verifyEmail(token)
  } catch (error) {
    toast.error(error.message)
  }
}

export const AuthProvider = ({ children }) => {
  const [session, setSession] = useState(null)
  const [profile, setProfile] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [needsCompany, setNeedsCompany] = useState(false)
  const [isPasswordRecovery, setIsPasswordRecovery] = useState(recoveryLocation)
  const [platformAccess, setPlatformAccess] = useState({ status: 'loading', isSuperAdmin: false })
  const platformGeneration = useRef(0)
  const activeUser = useRef(null)
  const generation = useRef(0)

  useEffect(() => {
    let mounted = true
    let receivedEvent = false
    const accept = (newSession) => {
      if (!mounted) return
      if (activeUser.current !== newSession?.user?.id) {
        generation.current += 1
        platformGeneration.current += 1
        setPlatformAccess({ status: newSession?.user ? 'loading' : 'ready', isSuperAdmin: false })
        setProfile(null)
        setNeedsCompany(false)
      }
      activeUser.current = newSession?.user?.id ?? null
      setSession(newSession)
      setIsLoading(false)
    }
    const unsubscribe = onSessionChange((event, newSession) => {
      receivedEvent = true
      if (event === 'SIGNED_OUT') setIsPasswordRecovery(false)
      accept(newSession)
    })
    confirmEmailFromLink().then(getCurrentSession).then((current) => {
      if (!receivedEvent) accept(current)
    }).catch(() => {
      if (!receivedEvent) accept(null)
    })
    return () => { mounted = false; unsubscribe() }
  }, [])

  const hydrateProfile = useCallback(async (user) => {
    const request = ++generation.current
    try {
      let response
      try {
        response = await api.get('/auth/profile')
      } catch (error) {
        // The stored choice may belong to another account or a lost membership.
        if (error?.response?.data?.code !== 'company_forbidden' || !getActiveCompany()) throw error
        setActiveCompany(null)
        response = await api.get('/auth/profile')
      }
      const { data } = response
      if (data?.tenant_id && activeUser.current === user.id) setActiveCompany(data.tenant_id)
      const logo_url = await resolveCompanyLogo(data?.logo_url)
      if (generation.current === request && activeUser.current === user.id) {
        setProfile({ ...emptyProfile, ...data, logo_url })
      }
    } catch (error) {
      if (generation.current === request && activeUser.current === user.id) {
        setProfile(fallbackProfile(user))
        setNeedsCompany(error?.response?.data?.code === 'profile_missing')
      }
      console.warn('Impossible de récupérer le profil:', error.message)
    }
  }, [])

  useEffect(() => {
    if (session?.user && !isPasswordRecovery) hydrateProfile(session.user)
    return () => { generation.current += 1 }
  }, [session, isPasswordRecovery, hydrateProfile])

  const refreshPlatformAccess = useCallback(async () => {
    const userId = activeUser.current
    if (!userId || isPasswordRecovery) return
    const request = ++platformGeneration.current
    try {
      const { data } = await api.post('/platform/session')
      if (typeof data?.is_super_admin !== 'boolean') throw new Error('Réponse invalide')
      if (platformGeneration.current === request && activeUser.current === userId) {
        setPlatformAccess({ status: 'ready', isSuperAdmin: data.is_super_admin })
      }
    } catch {
      if (platformGeneration.current === request && activeUser.current === userId) {
        setPlatformAccess({ status: 'error', isSuperAdmin: false })
      }
    }
  }, [isPasswordRecovery])

  const platformUserId = session?.user?.id
  useEffect(() => {
    if (!platformUserId || isPasswordRecovery) return
    const refreshVisibleSession = () => { if (document.visibilityState !== 'hidden') refreshPlatformAccess() }
    refreshVisibleSession()
    const timer = setInterval(refreshVisibleSession, 15 * 60 * 1000)
    document.addEventListener('visibilitychange', refreshVisibleSession)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', refreshVisibleSession)
      platformGeneration.current += 1
    }
  }, [platformUserId, isPasswordRecovery, refreshPlatformAccess])

  const login = useCallback(async ({ email, password }) => {
    const session = await signIn({ email, password })
    if (!session) throw new Error('Connexion impossible. Réessayez.')
    return session
  }, [])

  const signup = useCallback(async (payload) => {
    const { data } = await api.post('/auth/signup', payload)
    return data
  }, [])

  const logout = useCallback(async () => {
    await signOut()
    generation.current += 1
    platformGeneration.current += 1
    activeUser.current = null
    setSession(null)
    setProfile(null)
    setNeedsCompany(false)
    setActiveCompany(null)
    setPlatformAccess({ status: 'ready', isSuperAdmin: false })
    setIsPasswordRecovery(false)
    if (isNativeAndroid()) {
      const { clearNativeDocuments } = await import('../native/documents.js')
      await clearNativeDocuments()
    }
  }, [])

  const updateProfile = useCallback(async (payload) => {
    const userId = activeUser.current
    const { data } = await api.post('/auth/profile', payload)
    const logo_url = await resolveCompanyLogo(data?.logo_url)
    if (activeUser.current === userId) setProfile({ ...emptyProfile, ...data, logo_url })
  }, [])

  const resendVerificationEmail = useCallback(async (email) => {
    const { data } = await api.post('/auth/resend-verification', { email: email.trim() })
    return data
  }, [])
  const requestPasswordReset = useCallback(async (email) => {
    const { data } = await api.post('/auth/password/forgot', { email: email.trim() })
    return data
  }, [])
  const resetPassword = useCallback(async (password, token) => {
    if (password.length < 8) throw new Error('Le mot de passe doit contenir au moins 8 caractères.')
    await completePasswordReset(token, password)
    await logout()
  }, [logout])

  const value = useMemo(() => ({
    session, user: session?.user ?? null, profile: profile ?? fallbackProfile(session?.user),
    isLoading, isPasswordRecovery, needsCompany, login, signup, logout, updateProfile,
    isSuperAdmin: platformAccess.isSuperAdmin, platformAccessStatus: platformAccess.status, refreshPlatformAccess,
    resendVerificationEmail, requestPasswordReset, resetPassword
  }), [session, profile, isLoading, isPasswordRecovery, needsCompany, login, signup, logout,
    updateProfile, resendVerificationEmail, requestPasswordReset, resetPassword, platformAccess, refreshPlatformAccess])
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth doit être utilisé dans AuthProvider')
  return context
}
