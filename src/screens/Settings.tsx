import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { googleStatus, type Home } from '../lib/data'
import type { Family, GoogleStatus, Member } from '../lib/types'
import { searchCity, type Place } from '../lib/weather'

const COLORS = ['#3b82f6', '#ec4899', '#22c55e', '#a855f7', '#f97316', '#eab308', '#06b6d4', '#ef4444', '#64748b']

export function Settings({ home, onChanged }: { home: Home; onChanged: () => void }) {
  return (
    <div className="settings stack">
      <CityCard family={home.family} onChanged={onChanged} />
      <CityCard family={home.family} onChanged={onChanged} school />
      <MembersCard members={home.members} familyId={home.family.id} onChanged={onChanged} />
      <PairingCard members={home.members} />
      <GoogleCard />
      <section className="card stack">
        <h2>Ce compte</h2>
        <button className="secondary" onClick={() => supabase.auth.signOut()}>Se déconnecter de cet appareil</button>
      </section>
    </div>
  )
}

function CityCard({ family, onChanged, school = false }: { family: Family; onChanged: () => void; school?: boolean }) {
  const [q, setQ] = useState('')
  const [results, setResults] = useState<Place[] | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  async function search(e: React.FormEvent) {
    e.preventDefault()
    setMsg(null)
    try { setResults(await searchCity(q.trim())) } catch { setMsg('Recherche impossible (internet ?).') }
  }
  async function pick(p: Place) {
    await supabase.from('families').update(school ? { school_city: p.name, school_lat: p.lat, school_lon: p.lon } : { city: p.name, lat: p.lat, lon: p.lon }).eq('id', family.id)
    setResults(null); setQ('')
    onChanged()
  }
  return (
    <section className="card stack">
      <h2>{school ? "Ville de l'école (météo de demain et tenue)" : 'Ville de la maison (météo du jour)'}</h2>
      <p className="muted">{(school ? family.school_city : family.city) ? `Actuellement : ${school ? family.school_city : family.city}` : 'Pas encore choisie.'}</p>
      <form className="row" onSubmit={search}>
        <input placeholder="Nom de la ville ou commune" value={q} onChange={(e) => setQ(e.target.value)} required />
        <button className="secondary">Chercher</button>
      </form>
      {results && results.length === 0 && <p className="muted">Aucune ville trouvée.</p>}
      {results && results.map((p) => (
        <button key={`${p.lat}${p.lon}`} className="secondary left" onClick={() => pick(p)}>{p.name} <span className="muted small">{p.admin}</span></button>
      ))}
      {msg && <p className="note">{msg}</p>}
    </section>
  )
}

function MembersCard({ members, familyId, onChanged }: { members: Member[]; familyId: string; onChanged: () => void }) {
  const [newName, setNewName] = useState('')
  async function update(m: Member, patch: Partial<Member>) {
    await supabase.from('members').update(patch).eq('id', m.id)
    onChanged()
  }
  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (!newName.trim()) return
    await supabase.from('members').insert({ family_id: familyId, name: newName.trim(), role: 'child', color: COLORS[members.length % COLORS.length], sort: members.length })
    setNewName('')
    onChanged()
  }
  return (
    <section className="card stack">
      <h2>La famille</h2>
      {members.map((m) => (
        <div key={m.id} className="row">
          <input className="emoji-input" value={m.emoji ?? ''} maxLength={4} onChange={(e) => update(m, { emoji: e.target.value || null })} />
          <input defaultValue={m.name} onBlur={(e) => e.target.value.trim() && e.target.value !== m.name && update(m, { name: e.target.value.trim() })} />
          <select value={m.color} onChange={(e) => update(m, { color: e.target.value })} style={{ background: m.color, color: 'white' }}>
            {COLORS.map((c) => <option key={c} value={c} style={{ background: c }}>■</option>)}
          </select>
          <span className="muted small">{m.role === 'parent' ? 'parent' : 'enfant'}</span>
        </div>
      ))}
      <form className="row" onSubmit={add}>
        <input placeholder="Ajouter un membre" value={newName} onChange={(e) => setNewName(e.target.value)} />
        <button className="secondary">Ajouter</button>
      </form>
    </section>
  )
}

function PairingCard({ members }: { members: Member[] }) {
  const [code, setCode] = useState<{ code: string; what: string } | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const parents = members.filter((m) => m.role === 'parent')

  async function make(kind: 'tablet' | 'parent', member?: Member) {
    setMsg(null)
    const { data, error } = await supabase.rpc('create_pairing_code', { code_kind: kind, for_member: member?.id ?? null })
    if (error) return setMsg(error.message)
    setCode({ code: data as string, what: kind === 'tablet' ? 'à taper sur la tablette' : `à donner à ${member?.name}` })
  }

  return (
    <section className="card stack">
      <h2>Relier un appareil</h2>
      <p className="muted">Le code marche une seule fois, pendant 30 minutes.</p>
      <div className="row wrap">
        <button onClick={() => make('tablet')}>📟 Relier la tablette</button>
        {parents.map((p) => <button key={p.id} className="secondary" onClick={() => make('parent', p)}>👤 Inviter {p.name}</button>)}
      </div>
      {code && <div className="code-show"><strong>{code.code}</strong><span className="muted">{code.what}</span></div>}
      {msg && <p className="note">{msg}</p>}
    </section>
  )
}

function GoogleCard() {
  const [st, setSt] = useState<GoogleStatus | null | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    googleStatus().then(setSt)
    const t = setInterval(() => googleStatus().then(setSt), 15000)
    return () => clearInterval(t)
  }, [])

  async function connect() {
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.functions.invoke('google-auth/start', { body: { returnTo: location.origin + location.pathname } })
    setBusy(false)
    if (error || !data?.url) return setMsg("Google Agenda n'est pas encore prêt côté serveur.")
    location.href = data.url
  }

  async function syncNow() {
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.functions.invoke('google-sync', { body: {} })
    setBusy(false)
    if (error) return setMsg('La synchro a échoué.')
    const r = Object.values(data ?? {})[0] as { pulled?: number; pushed?: number; error?: string } | undefined
    setMsg(r?.error ? `Erreur : ${r.error}` : `Synchro faite : ${r?.pulled ?? 0} reçu(s) de Google, ${r?.pushed ?? 0} envoyé(s).`)
    googleStatus().then(setSt)
  }

  return (
    <section className="card stack">
      <h2>Google Agenda (essai)</h2>
      {st === undefined && <p className="muted">…</p>}
      {st && st.connected ? (
        <>
          <p>✅ Relié à l'agenda « {st.calendar_name} »{st.google_email ? ` de ${st.google_email}` : ''}.</p>
          <p className="muted small">Dernière synchro : {st.last_sync_at ? new Date(st.last_sync_at).toLocaleString('fr-FR') : 'jamais'}</p>
          {st.last_error && <p className="note">Dernière erreur : {st.last_error}</p>}
          <div className="row wrap">
            <button onClick={syncNow} disabled={busy}>Synchroniser maintenant</button>
            <button className="secondary" onClick={connect} disabled={busy}>Relier à nouveau</button>
          </div>
        </>
      ) : st !== undefined && (
        <>
          <p className="muted">L'appli crée un agenda « Tablette Maison (essai) » dans ton Google Agenda, et seulement celui-là : tes autres agendas ne sont pas touchés.</p>
          <button onClick={connect} disabled={busy}>Relier Google Agenda</button>
        </>
      )}
      {msg && <p className="note">{msg}</p>}
    </section>
  )
}


