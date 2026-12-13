export type Member = {
  id: string
  family_id: string
  name: string
  role: 'parent' | 'child'
  color: string
  emoji: string | null
  sort: number
}

export type Access = {
  user_id: string
  family_id: string
  kind: 'parent' | 'tablet'
  member_id: string | null
  label: string | null
}

export type Family = { id: string; name: string; timezone: string; city: string | null; lat: number | null; lon: number | null; school_city?: string | null; school_lat?: number | null; school_lon?: number | null }

export type FamilyEvent = {
  id: string
  family_id: string
  title: string
  starts_at: string
  ends_at: string
  all_day: boolean
  member_ids: string[]
  notes: string | null
  source: 'app' | 'google'
  deleted: boolean
  shift_ok?: boolean
  updated_at: string
}

export type GoogleStatus = {
  connected: boolean
  calendar_name: string | null
  google_email: string | null
  last_sync_at: string | null
  last_error: string | null
}
