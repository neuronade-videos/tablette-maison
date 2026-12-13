import { useCallback, useEffect, useRef, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import type { Access, Family, FamilyEvent, GoogleStatus, Member } from './types'
import { cycleCode, type Code, type Override, type Plan } from './shifts'

/** Petite mémoire locale : l'écran reste affiché même si internet coupe. */
function cached<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem(key)
    return v ? (JSON.parse(v) as T) : fallback
  } catch {
    return fallback
  }
}
function save(key: string, v: unknown) {
  try { localStorage.setItem(key, JSON.stringify(v)) } catch { /* plein */ }
}

export function useSession() {
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  return session
}

export type Home = { access: Access; family: Family; members: Member[] }

export function useHome(userId: string | undefined) {
  const [home, setHome] = useState<Home | null | undefined>(() => (userId ? cached<Home | undefined>('tm-home', undefined) : undefined))
  const load = useCallback(async () => {
    if (!userId) return
    const { data: access, error } = await supabase.from('family_access').select('*').eq('user_id', userId).maybeSingle()
    if (error) return // hors ligne : on garde la mémoire locale
    if (!access) { setHome(null); localStorage.removeItem('tm-home'); return }
    const [{ data: family }, { data: members }] = await Promise.all([
      supabase.from('families').select('*').eq('id', access.family_id).single(),
      supabase.from('members').select('*').eq('family_id', access.family_id).order('sort'),
    ])
    const h = { access, family: family!, members: members ?? [] } as Home
    setHome(h)
    save('tm-home', h)
  }, [userId])

  useEffect(() => { load() }, [load])

  // Membres modifiés ailleurs → mise à jour immédiate
  const fid = home?.family.id
  useEffect(() => {
    if (!fid) return
    const ch = supabase.channel(`members-${fid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'members', filter: `family_id=eq.${fid}` }, () => load())
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'families', filter: `id=eq.${fid}` }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [fid, load])

  return { home, reload: load }
}

export type Live = 'connecting' | 'live' | 'offline'

/** Les événements de la famille, tenus à jour en temps réel. */
export function useEvents(familyId: string | undefined) {
  const [events, setEvents] = useState<FamilyEvent[]>(() => cached('tm-events', []))
  const [live, setLive] = useState<Live>('connecting')
  const map = useRef(new Map<string, FamilyEvent>())

  const publish = useCallback(() => {
    const list = [...map.current.values()].filter((e) => !e.deleted).sort((a, b) => a.starts_at.localeCompare(b.starts_at))
    setEvents(list)
    save('tm-events', list)
  }, [])

  const load = useCallback(async () => {
    if (!familyId) return
    const from = new Date(Date.now() - 7 * 86400000).toISOString()
    const { data, error } = await supabase.from('events').select('*').eq('family_id', familyId).eq('deleted', false)
      .gte('ends_at', from).order('starts_at').limit(2000)
    if (error) return
    map.current = new Map(data.map((e) => [e.id, e as FamilyEvent]))
    publish()
  }, [familyId, publish])

  useEffect(() => {
    if (!familyId) return
    load()
    const ch = supabase.channel(`events-${familyId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'events', filter: `family_id=eq.${familyId}` }, (p) => {
        if (p.eventType === 'DELETE') map.current.delete((p.old as FamilyEvent).id)
        else map.current.set((p.new as FamilyEvent).id, p.new as FamilyEvent)
        publish()
      })
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') { setLive('live'); load() } // on recharge pour ne rien rater pendant la coupure
        else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') setLive('offline')
      })
    const onOnline = () => load()
    window.addEventListener('online', onOnline)
    // Rechargement de sécurité toutes les 5 minutes (tablette allumée en permanence)
    const t = setInterval(load, 5 * 60000)
    return () => { supabase.removeChannel(ch); window.removeEventListener('online', onOnline); clearInterval(t) }
  }, [familyId, load, publish])

  return { events, live, reload: load }
}

let syncTimer: ReturnType<typeof setTimeout> | undefined
/** Demande une synchro Google peu après une modification (regroupe les modifications rapprochées). */
export function requestGoogleSync(delay = 1500) {
  clearTimeout(syncTimer)
  syncTimer = setTimeout(() => { supabase.functions.invoke('google-sync', { body: {} }).catch(() => {}) }, delay)
}

export async function googleStatus(): Promise<GoogleStatus | null> {
  const { data } = await supabase.rpc('google_status')
  return (data as GoogleStatus[] | null)?.[0] ?? null
}

export type ShiftData = { plans: Plan[]; overrides: Map<string, Map<string, Code>> }

/** Plannings 3×8 de la famille, tenus à jour en temps réel. */
export function useShifts(familyId: string | undefined) {
  const [data, setData] = useState<ShiftData>(() => {
    const c = cached<{ plans: Plan[]; ov: Override[] } | null>('tm-shifts', null)
    return c ? build(c.plans, c.ov) : { plans: [], overrides: new Map() }
  })
  const load = useCallback(async () => {
    if (!familyId) return
    const [{ data: plans, error }, { data: ov }] = await Promise.all([
      supabase.from('shift_plans').select('*').eq('family_id', familyId),
      supabase.from('shift_overrides').select('*').eq('family_id', familyId),
    ])
    if (error) return
    setData(build(plans ?? [], ov ?? []))
    save('tm-shifts', { plans, ov })
  }, [familyId])
  useEffect(() => {
    if (!familyId) return
    load()
    const ch = supabase.channel(`shifts-${familyId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_overrides', filter: `family_id=eq.${familyId}` }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'shift_plans', filter: `family_id=eq.${familyId}` }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [familyId, load])
  return { ...data, reload: load }
}

function build(plans: Plan[], ov: Override[]): ShiftData {
  const overrides = new Map<string, Map<string, Code>>()
  for (const o of ov) {
    if (!overrides.has(o.plan_id)) overrides.set(o.plan_id, new Map())
    overrides.get(o.plan_id)!.set(o.day, o.code)
  }
  return { plans, overrides }
}

export async function setDayCode(plan: Plan, day: string, code: Code | null) {
  if (code === null || code === cycleCode(plan, day)) {
    return supabase.from('shift_overrides').delete().eq('plan_id', plan.id).eq('day', day)
  }
  return supabase.from('shift_overrides').upsert({ plan_id: plan.id, family_id: plan.family_id, day, code })
}
