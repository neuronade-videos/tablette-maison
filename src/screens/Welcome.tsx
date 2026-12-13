import { useState } from 'react'
import { supabase } from '../lib/supabase'

export function Welcome() {
  const [mode, setMode] = useState<'choice' | 'parent' | 'tablet'>('choice')
  return (
    <div className="center-page">
      <div className="card narrow">
        <h1 className="brand">🏠 Tablette Maison</h1>
        {mode === 'choice' && (
          <div className="stack">
            <p className="muted">Qui utilise cet appareil ?</p>
            <button className="big" onClick={() => setMode('parent')}>👤 Je suis un parent</button>
            <button className="big secondary" onClick={() => setMode('tablet')}>📟 C'est la tablette de la maison</button>
          </div>
        )}
        {mode === 'parent' && <ParentLogin onBack={() => setMode('choice')} />}
        {mode === 'tablet' && <TabletPair onBack={() => setMode('choice')} />}
      </div>
    </div>
  )
}

function ParentLogin({ onBack }: { onBack: () => void }) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [creating, setCreating] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    if (creating) {
      const { data, error } = await supabase.functions.invoke('parent-signup', { body: { email, password } })
      let m = data?.error as string | undefined
      if (!m && error && 'context' in error) { try { m = (await (error as { context: Response }).context.json()).error } catch { /* */ } }
      if (m || error) { setMsg(m ?? 'Création impossible, réessaie.'); setBusy(false); return }
    }
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim().toLowerCase(), password })
    if (error) setMsg(traduire(error.message))
    setBusy(false)
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h2>{creating ? 'Créer mon compte parent' : 'Connexion parent'}</h2>
      <label>Adresse e-mail<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" /></label>
      <label>Mot de passe<input type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={creating ? 'new-password' : 'current-password'} /></label>
      {msg && <p className="note">{msg}</p>}
      <button className="big" disabled={busy}>{creating ? 'Créer le compte' : 'Se connecter'}</button>
      <button type="button" className="link" onClick={() => setCreating(!creating)}>
        {creating ? "J'ai déjà un compte" : 'Première fois ? Créer un compte'}
      </button>
      <button type="button" className="link" onClick={onBack}>← Retour</button>
    </form>
  )
}

function TabletPair({ onBack }: { onBack: () => void }) {
  const [code, setCode] = useState('')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.functions.invoke('pair-tablet', { body: { code, label: 'Tablette murale' } })
    if (error || data?.error) {
      let m = data?.error as string | undefined
      if (!m && error && 'context' in error) { try { m = (await (error as { context: Response }).context.json()).error } catch { /* */ } }
      setMsg(m ?? 'Code refusé.')
      setBusy(false)
      return
    }
    const { error: e2 } = await supabase.auth.signInWithPassword({ email: data.email, password: data.password })
    if (e2) setMsg('Connexion impossible, réessaie.')
    setBusy(false)
  }

  return (
    <form className="stack" onSubmit={submit}>
      <h2>Relier la tablette</h2>
      <p className="muted">Sur le téléphone d'un parent : Réglages → « Relier la tablette ». Un code à 6 chiffres s'affiche, tape-le ici.</p>
      <input className="code-input" inputMode="numeric" pattern="\d{6}" maxLength={6} required value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} placeholder="000000" />
      {msg && <p className="note">{msg}</p>}
      <button className="big" disabled={busy || code.length !== 6}>Relier</button>
      <button type="button" className="link" onClick={onBack}>← Retour</button>
    </form>
  )
}

export function traduire(m: string) {
  if (/Invalid login credentials/i.test(m)) return 'E-mail ou mot de passe incorrect.'
  if (/Email not confirmed/i.test(m)) return "Ton e-mail n'est pas encore confirmé : ouvre le mail reçu et clique sur le lien."
  if (/already registered/i.test(m)) return 'Un compte existe déjà avec cet e-mail. Connecte-toi.'
  if (/Password should be/i.test(m)) return 'Le mot de passe doit faire au moins 8 caractères.'
  if (/rate limit/i.test(m)) return 'Trop de tentatives, réessaie dans quelques minutes.'
  return m
}
