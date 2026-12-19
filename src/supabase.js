import { createClient } from '@supabase/supabase-js'

const url = (window.SUPABASE_URL || '').replace(/\/+$/, '')
const key = window.SUPABASE_ANON_KEY || ''

export const isConfigured = !!url && !url.includes('YOUR_PROJECT_ID') && !!key && key !== 'YOUR_ANON_KEY_HERE'

export const supabase = isConfigured
  ? createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  : null

// Turns a supabase-js { data, error } into data or a thrown Error.
export function must({ data, error }) {
  if (error) throw new Error(error.message || 'Database error')
  return data
}
