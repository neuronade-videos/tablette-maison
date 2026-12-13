import { useState } from 'react'
import { supabase } from '../lib/supabase'

const FAMILLE = [
  { name: 'Amal', role: 'parent', color: '#ec4899', emoji: '🌸' },
  { name: 'Waël', role: 'child', color: '#22c55e', emoji: '⚽' },
  { name: 'Selma', role: 'child', color: '#a855f7', emoji: '🦋' },
  { name: 'Waiss', role: 'child', color: '#f97316', emoji: '🦁' },
  { name: 'Soheil', role: 'child', color: '#eab308', emoji: '🐯' },
  { name: 'Sajid', role: 'child', color: '#06b6d4', emoji: '🐳' },
]

export function Setup({ onDone }: { onDone: () => void }) {
  const [mode, setMode] = useState<'choice' | 'create' | 'join'>('choice')
  const [familyName, setFamilyName] = useState('Notre famille')
  const [me, setMe] = useState('Walid')
  const [others, setOthers] = useState(FAMILLE.map((m) => ({ ...m })))
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function create(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    const { error } = await supabase.rpc('create_family', {
      family_name: familyName, me_name: me, others: others.filter((o) => o.name.trim()),
    })
    setBusy(false)
    if (error) setMsg(error.message)
    else onDone()
  }

  async function join(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    const { error } = await supabase.rpc('redeem_pairing_code', { the_code: code })
    setBusy(false)
    if (error) setMsg(error.message)
    else onDone()
  }

  return (
    <div className="center-page">
      <div className="card narrow">
        <h1 className="brand">🏠 Bienvenue</h1>
        {mode === 'choice' && (
          <div className="stack">
            <button className="big" onClick={() => setMode('create')}>Créer notre famille</button>
            <button className="big secondary" onClick={() => setMode('join')}>J'ai reçu un code d'invitation</button>
            <button className="link" onClick={() => supabase.auth.signOut()}>Se déconnecter</button>
          </div>
        )}
        {mode === 'create' && (
          <form className="stack" onSubmit={create}>
            <label>Nom de la famille<input value={familyName} onChange={(e) => setFamilyName(e.target.value)} required /></label>
            <label>Mon prénom<input value={me} onChange={(e) => setMe(e.target.value)} required /></label>
            <p className="muted">Les autres membres (modifiables plus tard) :</p>
            {others.map((o, i) => (
              <div className="row" key={i}>
                <span className="dot" style={{ background: o.color }} />
                <input value={o.name} onChange={(e) => setOthers(others.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                <span className="muted small">{o.role === 'parent' ? 'parent' : 'enfant'}</span>
              </div>
            ))}
            {msg && <p className="note">{msg}</p>}
            <button className="big" disabled={busy}>C'est parti</button>
            <button type="button" className="link" onClick={() => setMode('choice')}>← Retour</button>
          </form>
        )}
        {mode === 'join' && (
          <form className="stack" onSubmit={join}>
            <p className="muted">Demande le code à l'autre parent (Réglages → « Inviter un parent »).</p>
            <input className="code-input" inputMode="numeric" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" />
            {msg && <p className="note">{msg}</p>}
            <button className="big" disabled={busy || code.length !== 6}>Rejoindre</button>
            <button type="button" className="link" onClick={() => setMode('choice')}>← Retour</button>
          </form>
        )}
      </div>
    </div>
  )
}
