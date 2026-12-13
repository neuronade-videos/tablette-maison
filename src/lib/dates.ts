// Toutes les dates sont affichées à l'heure de Paris.
export const TZ = 'Europe/Paris'

export function ymd(d: Date) {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d)
}

export function hm(iso: string) {
  return new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, hour: '2-digit', minute: '2-digit' }).format(new Date(iso))
}

export function longDate(d: Date) {
  const s = new Intl.DateTimeFormat('fr-FR', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' }).format(d)
  return s.charAt(0).toUpperCase() + s.slice(1)
}

export function dayLabel(date: string, today: string) {
  const d = new Date(`${date}T12:00:00Z`)
  const t = new Date(`${today}T12:00:00Z`)
  const diff = Math.round((d.getTime() - t.getTime()) / 86400000)
  if (diff === 0) return "Aujourd'hui"
  if (diff === 1) return 'Demain'
  const s = new Intl.DateTimeFormat('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'long' }).format(d)
  return s.charAt(0).toUpperCase() + s.slice(1)
}

function offsetMinutes(d: Date) {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d)
  const v = (t: string) => Number(p.find((x) => x.type === t)!.value)
  return Math.round((Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second')) - d.getTime()) / 60000)
}

/** « 2026-12-14 » + « 18:30 » (heure de Paris) → ISO UTC */
export function parisToIso(date: string, time = '00:00') {
  const guess = new Date(`${date}T${time}:00Z`)
  return new Date(guess.getTime() - offsetMinutes(guess) * 60000).toISOString()
}

export function addDays(date: string, n: number) {
  const d = new Date(`${date}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** Les jours (AAAA-MM-JJ) couverts par un événement */
export function eventDays(e: { starts_at: string; ends_at: string; all_day: boolean }) {
  const first = ymd(new Date(e.starts_at))
  const endInstant = new Date(new Date(e.ends_at).getTime() - 1)
  const last = endInstant > new Date(e.starts_at) ? ymd(endInstant) : first
  const days: string[] = []
  for (let d = first; d <= last && days.length < 60; d = addDays(d, 1)) days.push(d)
  return days
}
