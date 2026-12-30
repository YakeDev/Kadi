import { supabase } from '../models/supabaseClient.js'
import { getPaginationParams, buildPaginationMeta } from '../utils/pagination.js'
import { sanitizeClientPayload } from '../utils/validation.js'
import { orContains } from '../utils/search.js'

const notFound = () => Object.assign(new Error('Client introuvable.'), { status: 404 })

export const listClients = async (req, res, next) => {
  try {
    const tenantId = req.tenantId
    const { page, pageSize, from, to } = getPaginationParams(req.query)
    const searchTerm = req.query.search?.trim()

    let query = supabase
      .from('clients')
      .select('*', { count: 'exact' })
      .eq('tenant_id', tenantId)

    if (searchTerm) {
      query = query.or(orContains(['company_name', 'contact_name', 'email', 'phone'], searchTerm))
    }

    const { data, error, count } = await query
      .order('created_at', { ascending: false })
      .range(from, to)

    if (error) throw error
    res.json({
      data: data ?? [],
      pagination: buildPaginationMeta(count ?? 0, page, pageSize)
    })
  } catch (error) {
    next(error)
  }
}

export const getClient = async (req, res, next) => {
  try {
    const { id } = req.params
    const tenantId = req.tenantId
    const { data, error } = await supabase
      .from('clients')
      .select('*')
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .maybeSingle()
    if (error) throw error
    if (!data) throw notFound()
    res.json(data)
  } catch (error) {
    next(error)
  }
}

export const createClient = async (req, res, next) => {
  try {
    const tenantId = req.tenantId
    const payload = sanitizeClientPayload(req.body)
    payload.tenant_id = tenantId
    const { data, error } = await supabase.from('clients').insert(payload).select().single()
    if (error) throw error
    res.status(201).json(data)
  } catch (error) {
    next(error)
  }
}

export const updateClient = async (req, res, next) => {
  try {
    const { id } = req.params
    const payload = sanitizeClientPayload(req.body, { partial: true })
    const tenantId = req.tenantId
    const { data, error } = await supabase
      .from('clients')
      .update(payload)
      .eq('id', id)
      .eq('tenant_id', tenantId)
      .select()
      .maybeSingle()
    if (error) throw error
    if (!data) throw notFound()
    res.json(data)
  } catch (error) {
    next(error)
  }
}

export const deleteClient = async (req, res, next) => {
  try {
    const { id } = req.params
    const tenantId = req.tenantId
    const { error } = await supabase.from('clients').delete().eq('id', id).eq('tenant_id', tenantId)
    if (error) throw error
    res.status(204).send()
  } catch (error) {
    next(error)
  }
}
