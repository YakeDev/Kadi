import { supabase } from '../models/supabaseClient.js'

const authenticate = async (req, res) => {
  const authHeader = req.headers.authorization || ''
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null

  if (!token) {
    res.status(401).json({ message: 'Authentification requise.' })
    return null
  }

  const {
    data: { user },
    error
  } = await supabase.auth.getUser(token)

  if (error || !user) {
    res.status(401).json({ message: 'Session invalide.' })
    return null
  }
  req.accessToken = token
  req.user = user
  return user
}

// A signed-in account that may not have a company yet (onboarding and repair).
export const requireUser = async (req, res, next) => {
  try {
    if (await authenticate(req, res)) next()
  } catch (error) {
    next(error)
  }
}

export const requireAuth = async (req, res, next) => {
  try {
    const user = await authenticate(req, res)
    if (!user) return

    const extendedColumns =
      'tenant_id, company, tagline, logo_url, manager_name, address, city, state, national_id, rccm, nif, phone, website, email'
    let profileResponse = await supabase
      .from('profiles')
      .select(extendedColumns)
      .eq('id', user.id)
      .maybeSingle()

    let profile = profileResponse.data
    let profileError = profileResponse.error

    if (
      profileError &&
      (profileError.code === 'PGRST105' ||
        profileError.code === '42703' ||
        /column.+does not exist/i.test(profileError.message))
    ) {
      const fallbackResponse = await supabase
        .from('profiles')
        .select('tenant_id, company, email')
        .eq('id', user.id)
        .maybeSingle()
      profile = fallbackResponse.data
      profileError = fallbackResponse.error
    }

    if (profileError) {
      throw Object.assign(new Error('Profil temporairement indisponible.'), { status: 503 })
    }
    if (!profile?.tenant_id) {
      return res.status(403).json({ code: 'profile_missing', message: 'Votre espace entreprise n’est pas encore créé. Terminez votre inscription.' })
    }

    req.tenantId = profile.tenant_id
    const fallbackCompany = profile?.company || user.user_metadata?.company || user.email?.split('@')[0] || 'Organisation'

    req.profile = {
      company: profile?.company ?? fallbackCompany,
      tagline: profile?.tagline ?? '',
      logo_url: profile?.logo_url ?? null,
      manager_name: profile?.manager_name ?? '',
      address: profile?.address ?? '',
      city: profile?.city ?? '',
      state: profile?.state ?? '',
      national_id: profile?.national_id ?? '',
      rccm: profile?.rccm ?? '',
      nif: profile?.nif ?? '',
      phone: profile?.phone ?? '',
      website: profile?.website ?? ''
    }
    next()
  } catch (error) {
    next(error)
  }
}
