import { useEffect, useMemo, useState } from 'react'
import { addDays, dayLabel, eventDays, hm, longDate, ymd } from '../lib/dates'
import type { Family, FamilyEvent, Member } from '../lib/types'
import { describe, useWeather } from '../lib/weather'

type Props = {
  family: Family
  events: FamilyEvent[]
  members: Member[]
  onOpen: (e: FamilyEvent) => void
  onAdd: (date: string) => void
}

function useNow() {
  const [now, setNow] = useState(() => new Date())
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 10000)
    return () => clearInterval(t)
  }, [])
  return now
}

export function Today({ family, events, members, onOpen, onAdd }: Props) {
  const weather = useWeather(family.lat, family.lon)
  const now = useNow()
  const today = ymd(now)
  const byId = useMemo(() => new Map(members.map((m) => [m.id, m])), [members])

  const days = useMemo(() => {
    const list = Array.from({ length: 7 }, (_, i) => addDays(today, i))
    const map = new Map<string, FamilyEvent[]>(list.map((d) => [d, []]))
    for (const e of events) for (const d of eventDays(e)) map.get(d)?.push(e)
    return list.map((d) => ({ date: d, events: map.get(d)!.sort((a, b) => Number(b.all_day) - Number(a.all_day) || a.starts_at.localeCompare(b.starts_at)) }))
  }, [events, today])

  const time = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).format(now)

  return (
    <div className="today">
      <header className="hero">
        <div className="clock">{time}</div>
        <div className="date">{longDate(now)}</div>
        {weather && (() => {
          const d = describe(weather.code, weather.isDay)
          return (
            <div className="weather" title={family.city ?? ''}>
              <span className="w-icon">{d.icon}</span>
              <span className="w-now">{weather.now}°</span>
              <span className="w-txt">{d.label} · {weather.min}° / {weather.max}°{weather.rain != null && weather.rain >= 30 ? ` · 🌂 ${weather.rain} %` : ''}</span>
            </div>
          )
        })()}
        <div className="family-row">
          {members.map((m) => (
            <span key={m.id} className="avatar" style={{ background: m.color }} title={m.name}>
              <span>{m.emoji ?? m.name[0]}</span>
              <small>{m.name}</small>
            </span>
          ))}
        </div>
      </header>

      <section className="days">
        {days.map((d, i) => (
          <div key={d.date} className={`day ${i === 0 ? 'is-today' : ''}`}>
            <div className="day-head">
              <h2>{dayLabel(d.date, today)}</h2>
              <button className="add-small" onClick={() => onAdd(d.date)} aria-label="Ajouter">＋</button>
            </div>
            {d.events.length === 0 && <p className="muted empty">Rien de prévu</p>}
            {d.events.map((e) => (
              <button key={e.id + d.date} className="event" onClick={() => onOpen(e)}
                style={{ '--c': e.member_ids.length === 1 ? byId.get(e.member_ids[0])?.color : '#64748b' } as React.CSSProperties}>
                <span className="when">{e.all_day ? 'Journée' : hm(e.starts_at)}</span>
                <span className="what">
                  {e.title}
                  {e.source === 'google' && <span className="tag" title="Ajouté depuis Google Agenda">G</span>}
                </span>
                <span className="who">
                  {e.member_ids.length === 0
                    ? <span className="tiny muted">Tous</span>
                    : e.member_ids.map((id) => byId.get(id)).filter(Boolean).map((m) => (
                        <span key={m!.id} className="mini" style={{ background: m!.color }} title={m!.name}>{m!.emoji ?? m!.name[0]}</span>
                      ))}
                </span>
              </button>
            ))}
          </div>
        ))}
      </section>
    </div>
  )
}
