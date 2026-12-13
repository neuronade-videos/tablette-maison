import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { googleStatus, type Home } from '../lib/data'
import type { Family, GoogleStatus, Member } from '../lib/types'
import { searchCity, type Place } from '../lib/weather'
import { disablePush, enablePush, pushState, refreshPush, testPush, type PushState } from '../lib/push'

const COLORS = ['#3b82f6', '#ec4899', '#22c55e', '#a855f7', '#f97316', '#eab308', '#06b6d4', '#ef4444', '#64748b']

export function Settings({ home, onChanged }: { home: Home; onChanged: () => void }) {
  return (
    <div className="settings stack">
      <NotifCard userId={home.access.user_id} familyId={home.family.id} />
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

function NotifCard({ userId, familyId }: { userId: string; familyId: string }) {
  const [state, setState] = useState<PushState>('checking')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    pushState().then((s) => {
      setState(s)
      if (s === 'on') refreshPush(userId, familyId).catch(() => {})
    }).catch(() => setState('unsupported'))
  }, [userId, familyId])

  async function test() {
    setMsg(null)
    try {
      const n = await testPush()
      setMsg(n > 0 ? 'Notification envoyée : elle doit apparaître dans quelques secondes.' : "Aucun téléphone abonné n'a été trouvé. Réactive les notifications.")
    } catch { setMsg("L'essai n'est pas parti (internet ?).") }
  }
  async function enable() {
    setBusy(true); setMsg(null)
    try {
      const s = await enablePush(userId, familyId)
      setState(s)
      if (s === 'on') await test()
    } catch { setMsg("Ça n'a pas marché. Réessaie dans un instant.") }
    setBusy(false)
  }
  async function disable() {
    setBusy(true)
    await disablePush().catch(() => {})
    setState('off'); setMsg(null); setBusy(false)
  }

  return (
    <section className="card stack">
      <h2>🔔 Notifications sur ce téléphone</h2>
      <p className="muted">Tu reçois : les rappels des rendez-vous (la veille à 19h, 1h avant…), les rappels sur mesure, et l'annonce quand quelqu'un travaille le soir ou la nuit. Après une nuit de travail, les notifications attendent 14h pour ne pas réveiller.</p>
      {state === 'checking' && <p className="muted">Vérification…</p>}
      {state === 'ios-install' && (
        <p className="note">Sur iPhone, il faut d'abord installer l'appli : dans Safari, touche le bouton Partager (le carré avec une flèche), puis « Sur l'écran d'accueil ». Ouvre ensuite l'appli depuis sa nouvelle icône et reviens ici.</p>
      )}
      {state === 'unsupported' && <p className="note">Ce navigateur ne sait pas recevoir de notifications. Sur Android, ouvre l'appli dans Chrome ; sur iPhone, dans Safari puis installe-la sur l'écran d'accueil.</p>}
      {state === 'denied' && <p className="note">Les notifications sont bloquées pour cette appli. Va dans les réglages du téléphone, rubrique Notifications, trouve « Tablette Maison » (ou ton navigateur) et autorise-les, puis reviens ici.</p>}
      {state === 'off' && <button className="big" onClick={enable} disabled={busy}>Activer les notifications</button>}
      {state === 'on' && (
        <div className="row wrap">
          <span className="grow">✅ Activées sur ce téléphone</span>
          <button className="secondary" onClick={test}>Envoyer un essai</button>
          <button className="link" onClick={disable} disabled={busy}>Désactiver</button>
        </div>
      )}
      {msg && <p className="note">{msg}</p>}
    </section>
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
          <select className="color-select" value={m.color} onChange={(e) => update(m, { color: e.target.value })} style={{ background: m.color, color: 'white' }}>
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


