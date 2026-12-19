import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from './supabase'

export type Moment = 'matin' | 'apres' | 'soir'
export type Routine = {
  id: string
  family_id: string
  member_id: string
  title: string
  icon: string
  moment: Moment
  days: number[]
  stars: number
  sort: number
  archived: boolean
}
export type RoutineDone = { routine_id: string; member_id: string; day: string; done: boolean; stars: number }
export type Reward = { id: string; family_id: string; title: string; icon: string; cost: number; archived: boolean }

export const MOMENTS: { id: Moment; label: string; icon: string }[] = [
  { id: 'matin', label: 'Matin', icon: '🌅' },
  { id: 'apres', label: "Après l'école", icon: '🎒' },
  { id: 'soir', label: 'Soir', icon: '🌙' },
]

/** Le moment de la journée qui correspond à l'heure (Paris). */
export function currentMoment(d = new Date()): Moment {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Paris', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d)
  const h = Number(p.find((x) => x.type === 'hour')!.value) + Number(p.find((x) => x.type === 'minute')!.value) / 60
  if (h < 11.5) return 'matin'
  if (h < 18) return 'apres'
  return 'soir'
}

export const dow = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay()

/** Modèles tout prêts, à ajouter d'un toucher. */
export const TEMPLATES: Record<Moment, [string, string][]> = {
  matin: [['🛏️', 'Faire son lit'], ['🪥', 'Se brosser les dents'], ['👕', "S'habiller"], ['🥣', 'Petit-déjeuner'], ['💧', 'Se laver le visage'], ['💇', 'Se coiffer'], ['🎒', 'Prendre son cartable'], ['👟', 'Mettre ses chaussures'], ['🧥', 'Mettre son manteau']],
  apres: [['🍎', 'Goûter'], ['🎒', 'Vider son cartable'], ['📚', 'Devoirs'], ['📖', 'Lire 15 minutes'], ['🧸', 'Ranger ses jouets'], ['🧺', 'Ranger sa chambre']],
  soir: [['🍽️', 'Mettre la table'], ['🧽', 'Débarrasser'], ['🛁', 'Douche ou bain'], ['🌙', 'Mettre son pyjama'], ['🧦', 'Linge sale au panier'], ['🪥', 'Se brosser les dents'], ['🎒', 'Préparer le cartable'], ['📕', 'Histoire'], ['😴', 'Au lit']],
}
export const ICONS = ['⭐', '🪥', '🛏️', '👕', '🥣', '🎒', '👟', '🧥', '💧', '💇', '🍎', '📚', '📖', '🧸', '🧺', '🍽️', '🧽', '🛁', '🚿', '🌙', '🧦', '📕', '😴', '🙏', '🕌', '🧹', '🗑️', '🐟', '🌱', '🎹', '⚽', '💊', '🤝', '📝', '🏃', '🦷']
export const REWARD_TEMPLATES: [string, string, number][] = [
  ['📱', "30 minutes d'écran", 10], ['🍦', 'Une glace', 15], ['🎮', 'Jeu vidéo le week-end', 20],
  ['🎬', 'Choisir le film du soir', 25], ['💶', "2 € d'argent de poche", 30], ['🎡', 'Une sortie au choix', 50],
]

/** Routines, coches du jour, récompenses et étoiles de la famille, en temps réel. */
export function useRoutines(familyId: string | undefined, today: string) {
  const [routines, setRoutines] = useState<Routine[]>(() => {
    try { return JSON.parse(localStorage.getItem('tm-routines') ?? '[]') } catch { return [] }
  })
  const [done, setDone] = useState<RoutineDone[]>([])
  const [rewards, setRewards] = useState<Reward[]>([])
  const [balances, setBalances] = useState<Map<string, number>>(new Map())
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const load = useCallback(async () => {
    if (!familyId) return
    const [{ data: r, error }, { data: d }, { data: w }, { data: b }] = await Promise.all([
      supabase.from('routines').select('*').eq('family_id', familyId).eq('archived', false).order('sort').order('created_at'),
      supabase.from('routine_done').select('routine_id,member_id,day,done,stars').eq('family_id', familyId).eq('day', today),
      supabase.from('rewards').select('*').eq('family_id', familyId).eq('archived', false).order('cost'),
      supabase.rpc('star_balances'),
    ])
    if (error) return
    setRoutines(r as Routine[])
    setDone((d ?? []) as RoutineDone[])
    setRewards((w ?? []) as Reward[])
    setBalances(new Map(((b ?? []) as { member_id: string; stars: number }[]).map((x) => [x.member_id, Number(x.stars)])))
    try { localStorage.setItem('tm-routines', JSON.stringify(r)) } catch { /* plein */ }
  }, [familyId, today])

  const later = useCallback(() => { clearTimeout(timer.current); timer.current = setTimeout(load, 300) }, [load])

  useEffect(() => {
    if (!familyId) return
    load()
    const f = `family_id=eq.${familyId}`
    const ch = supabase.channel(`routines-${familyId}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'routines', filter: f }, later)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'routine_done', filter: f }, later)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rewards', filter: f }, later)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'star_moves', filter: f }, later)
      .subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [familyId, load, later])

  const isDone = useCallback((r: Routine) => done.some((d) => d.routine_id === r.id && d.done), [done])

  /** Cocher / décocher (la tablette des enfants peut le faire). Renvoie true si c'est maintenant fait. */
  const toggle = useCallback(async (r: Routine) => {
    const now = !isDone(r)
    setDone((list) => [...list.filter((x) => x.routine_id !== r.id), { routine_id: r.id, member_id: r.member_id, day: today, done: now, stars: r.stars }])
    setBalances((m) => new Map(m).set(r.member_id, (m.get(r.member_id) ?? 0) + (now ? r.stars : -r.stars)))
    const { error } = await supabase.from('routine_done').upsert({
      routine_id: r.id, family_id: r.family_id, member_id: r.member_id, day: today, done: now, stars: r.stars, done_at: new Date().toISOString(),
    })
    if (error) load()
    return now
  }, [isDone, today, load])

  return { routines, done, rewards, balances, isDone, toggle, reload: load }
}
