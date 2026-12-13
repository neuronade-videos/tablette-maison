import { addDays, parisToIso } from './dates'
import type { FamilyEvent, Member } from './types'

export type Code = 'M' | 'S' | 'N' | 'R' | 'C'
export type Plan = { id: string; family_id: string; member_id: string; start_date: string; pattern: string }
export type Override = { plan_id: string; family_id: string; day: string; code: Code }

export const SHIFT: Record<Code, { label: string; icon: string; color: string; start?: string; end?: string }> = {
  M: { label: 'Matin', icon: '🌅', color: '#f59e0b', start: '06:00', end: '14:10' },
  S: { label: 'Soir', icon: '🌆', color: '#8b5cf6', start: '14:00', end: '22:10' },
  N: { label: 'Nuit', icon: '🌙', color: '#1e3a8a', start: '22:00', end: '06:10' },
  R: { label: 'Repos', icon: '🏡', color: '#94a3b8' },
  C: { label: 'Congé', icon: '🏖️', color: '#10b981' },
}
/** Après une nuit, il dort jusqu'à environ 14 h. */
export const WAKE_AFTER_NIGHT = '14:00'

function daysBetween(a: string, b: string) {
  return Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000)
}

/** Poste prévu par le cycle (le cycle se prolonge aussi avant la date de départ). */
export function cycleCode(plan: Plan, day: string): Code {
  const n = plan.pattern.length
  const i = ((daysBetween(plan.start_date, day) % n) + n) % n
  return plan.pattern[i] as Code
}

export function codeFor(plan: Plan, overrides: Map<string, Code>, day: string): Code {
  return overrides.get(day) ?? cycleCode(plan, day)
}

type Busy = { kind: 'travail' | 'sommeil'; code: Code; day: string; from: string; to: string }

/** Les moments où la personne travaille ou dort, pour un jour donné (en comptant la nuit de la veille). */
export function busyOn(plan: Plan, ov: Map<string, Code>, day: string): Busy[] {
  const out: Busy[] = []
  const prev = addDays(day, -1)
  if (codeFor(plan, ov, prev) === 'N') {
    out.push({ kind: 'travail', code: 'N', day: prev, from: parisToIso(prev, '22:00'), to: parisToIso(day, '06:10') })
    out.push({ kind: 'sommeil', code: 'N', day: prev, from: parisToIso(day, '06:10'), to: parisToIso(day, WAKE_AFTER_NIGHT) })
  }
  const c = codeFor(plan, ov, day)
  if (c === 'M' || c === 'S') out.push({ kind: 'travail', code: c, day, from: parisToIso(day, SHIFT[c].start), to: parisToIso(day, SHIFT[c].end) })
  if (c === 'N') out.push({ kind: 'travail', code: 'N', day, from: parisToIso(day, '22:00'), to: parisToIso(addDays(day, 1), '06:10') })
  return out
}

export type Conflict = { event: FamilyEvent; plan: Plan; member: Member; busy: Busy }

/** Événements qui tombent pendant le travail ou le sommeil après une nuit. */
export function findConflicts(events: FamilyEvent[], plans: Plan[], ov: Map<string, Map<string, Code>>, members: Member[], fromDay: string, days: number): Conflict[] {
  const out: Conflict[] = []
  const lastDay = addDays(fromDay, days)
  for (const plan of plans) {
    const member = members.find((m) => m.id === plan.member_id)
    if (!member) continue
    const o = ov.get(plan.id) ?? new Map()
    for (const e of events) {
      if (e.all_day || e.shift_ok) continue
      if (e.member_ids.length > 0 && !e.member_ids.includes(member.id)) continue
      const s = new Date(e.starts_at).toISOString(), en = new Date(e.ends_at).toISOString()
      const day = new Intl.DateTimeFormat('fr-CA', { timeZone: 'Europe/Paris' }).format(new Date(e.starts_at))
      if (day < fromDay || day > lastDay) continue
      const hit = busyOn(plan, o, day).find((b) => s < b.to && en > b.from)
      if (hit) out.push({ event: e, plan, member, busy: hit })
    }
  }
  return out
}

/** Phrase du jour pour l'accueil. */
export function statusNow(plan: Plan, ov: Map<string, Code>, name: string, now: Date, today: string): { icon: string; text: string; sub?: string; calm?: boolean } {
  const iso = now.toISOString()
  for (const b of busyOn(plan, ov, today)) {
    if (iso >= b.from && iso < b.to) {
      if (b.kind === 'sommeil') return { icon: '😴', text: `${name} dort`, sub: `après sa nuit, jusqu'à ${WAKE_AFTER_NIGHT.replace(':', 'h')} · on parle doucement`, calm: true }
      const sh = SHIFT[b.code]
      return { icon: sh.icon, text: `${name} travaille (${sh.label.toLowerCase()})`, sub: `jusqu'à ${sh.end!.replace(':', 'h')}` }
    }
  }
  const c = codeFor(plan, ov, today)
  const sh = SHIFT[c]
  if (c === 'R') return { icon: sh.icon, text: `${name} est de repos aujourd'hui` }
  if (c === 'C') return { icon: sh.icon, text: `${name} est en congé aujourd'hui` }
  const startIso = parisToIso(today, sh.start)
  if (iso < startIso) {
    const when = c === 'N' ? 'cette nuit' : c === 'S' ? 'ce soir' : 'ce matin'
    return { icon: sh.icon, text: `${name} travaille ${when}`, sub: `${sh.start!.replace(':', 'h')} – ${sh.end!.replace(':', 'h')}` }
  }
  // Poste du jour terminé : on annonce le suivant
  const t = codeFor(plan, ov, addDays(today, 1))
  const nt = SHIFT[t]
  return { icon: sh.icon, text: `${name} a fini sa journée`, sub: t === 'R' || t === 'C' ? `demain : ${nt.label.toLowerCase()}` : `demain : ${nt.label.toLowerCase()} ${nt.start!.replace(':', 'h')} – ${nt.end!.replace(':', 'h')}` }
}

/** Cycle lisible : « 5 Nuit · 6 Repos · … » */
export function blocks(pattern: string): { code: Code; n: number }[] {
  const out: { code: Code; n: number }[] = []
  for (const ch of pattern) {
    const last = out[out.length - 1]
    if (last && last.code === ch) last.n++
    else out.push({ code: ch as Code, n: 1 })
  }
  return out
}
