import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'

export type Repeat = 'once' | 'daily' | 'weekly' | 'monthly' | 'yearly'
export type Reminder = {
  id: string
  family_id: string
  title: string
  notes: string | null
  recipients: string[]
  repeat: Repeat
  start_date: string
  days: number[]
  at_time: string
  nag: boolean
  done_at: string | null
  archived: boolean
}
export type DoneRow = { reminder_id: string; day: string; done: boolean }

export const WEEKDAYS = ['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam']
const WEEKDAYS_LONG = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi']

/** Ce rappel tombe-t-il ce jour-là ? (même règle que le serveur qui envoie les notifications) */
export function isDue(r: Reminder, day: string) {
  if (day < r.start_date) return false
  if (r.nag) return !r.done_at
  switch (r.repeat) {
    case 'once': return r.start_date === day
    case 'daily': return true
    case 'weekly': return r.days.includes(new Date(`${day}T12:00:00Z`).getUTCDay())
    case 'monthly': {
      const want = Number(r.start_date.slice(8))
      const last = new Date(Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)), 0)).getUTCDate()
      return Number(day.slice(8)) === Math.min(want, last)
    }
    case 'yearly': return r.start_date.slice(5) === day.slice(5)
  }
}

/** Fait aujourd'hui ? */
export function isDone(r: Reminder, day: string, done: DoneRow[]) {
  if (r.nag || r.repeat === 'once') return !!r.done_at
  return done.some((d) => d.reminder_id === r.id && d.day === day && d.done)
}

const fmtDay = (d: string, opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', ...opts }).format(new Date(`${d}T12:00:00Z`))

/** « Chaque lundi et jeudi à 18:00 » */
export function describeRepeat(r: Reminder) {
  const h = r.at_time.slice(0, 5).replace(':', 'h')
  if (r.nag) return `Chaque jour à ${h} jusqu'à ce que ce soit fait (depuis le ${fmtDay(r.start_date, { day: 'numeric', month: 'long' })})`
  switch (r.repeat) {
    case 'once': return `Le ${fmtDay(r.start_date, { weekday: 'long', day: 'numeric', month: 'long' })} à ${h}`
    case 'daily': return `Chaque jour à ${h}`
    case 'weekly': {
      const names = [...r.days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7)).map((d) => WEEKDAYS_LONG[d])
      const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} et ${names.at(-1)}` : names[0] ?? '?'
      return `Chaque ${list} à ${h}`
    }
    case 'monthly': return `Chaque mois le ${Number(r.start_date.slice(8))} à ${h}`
    case 'yearly': return `Chaque année le ${fmtDay(r.start_date, { day: 'numeric', month: 'long' })} à ${h}`
  }
}

/** Les rappels de la famille et les « fait » du jour, en temps réel. */
export function useReminders(familyId: string | undefined, today: string) {
  const [reminders, setReminders] = useState<Reminder[]>(() => {
    try { return JSON.parse(localStorage.getItem('tm-reminders') ?? '[]') } catch { return [] }
  })
  const [done, setDone] = useState<DoneRow[]>([])
  const load = useCallback(async () => {
    if (!familyId) return
    const [{ data, error }, { data: d }] = await Promise.all([
      supabase.from('reminders').select('*').eq('family_id', familyId).eq('archived', false).order('at_time'),
      supabase.from('reminder_done').select('reminder_id,day,done').eq('family_id', familyId).eq('day', today),
    ])
    if (error) return
    setReminders(data as Reminder[])
    setDone((d ?? []) as DoneRow[])
    try { localStorage.setItem('tm-reminders', JSON.stringify(data)) } catch { /* plein */ }
  }, [familyId, today])
  useEffect(() => {
    if (!familyId) return
    load()
    const ch = supabase.channel(`reminders-${familyId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reminders', filter: `family_id=eq.${familyId}` }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reminder_done', filter: `family_id=eq.${familyId}` }, () => load())
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [familyId, load])

  const toggle = useCallback(async (r: Reminder, day: string, memberId: string | null) => {
    const now = isDone(r, day, done)
    if (r.nag || r.repeat === 'once') {
      setReminders((list) => list.map((x) => (x.id === r.id ? { ...x, done_at: now ? null : new Date().toISOString() } : x)))
      await supabase.from('reminders').update({ done_at: now ? null : new Date().toISOString() }).eq('id', r.id)
    } else {
      setDone((list) => [...list.filter((x) => !(x.reminder_id === r.id && x.day === day)), { reminder_id: r.id, day, done: !now }])
      await supabase.from('reminder_done').upsert({ reminder_id: r.id, family_id: r.family_id, day, done: !now, done_by: memberId, done_at: new Date().toISOString() })
    }
    load()
  }, [done, load])

  return { reminders, done, toggle, reload: load }
}
