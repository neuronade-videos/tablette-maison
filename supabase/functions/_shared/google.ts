import type { SupabaseClient } from 'npm:@supabase/supabase-js@2'
import { secret } from './util.ts'

export const SCOPES = [
  'openid', 'email',
  // Accès limité aux agendas créés par l'appli : on ne touche jamais aux autres agendas.
  'https://www.googleapis.com/auth/calendar.app.created',
]
export const TZ = 'Europe/Paris'

export async function googleClient(db: SupabaseClient) {
  const id = await secret(db, 'google_client_id')
  // Le secret est rangé dans les secrets des fonctions Supabase (jamais dans la base)
  const sec = Deno.env.get('GOOGLE_CLIENT_SECRET') ?? (await secret(db, 'google_client_secret'))
  if (!id || !sec) throw new Error('Identifiants Google pas encore configurés')
  return { id, secret: sec }
}

export function redirectUri() {
  return `${Deno.env.get('SUPABASE_URL')}/functions/v1/google-auth/callback`
}

export async function accessToken(db: SupabaseClient, refreshToken: string) {
  const c = await googleClient(db)
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      client_id: c.id, client_secret: c.secret, refresh_token: refreshToken, grant_type: 'refresh_token',
    }),
  })
  const j = await r.json()
  if (!r.ok) throw new Error(`Jeton Google refusé : ${j.error ?? r.status}`)
  return j.access_token as string
}

export async function gfetch(token: string, url: string, init: RequestInit = {}) {
  return await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
  })
}

/** Décalage (en minutes) de Paris à un instant donné. */
function parisOffsetMinutes(d: Date) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
  }).formatToParts(d)
  const v = (t: string) => Number(parts.find((p) => p.type === t)!.value)
  const asUtc = Date.UTC(v('year'), v('month') - 1, v('day'), v('hour'), v('minute'), v('second'))
  return Math.round((asUtc - d.getTime()) / 60000)
}

/** « 2026-12-14 » → minuit à Paris, en ISO UTC. */
export function parisMidnight(date: string) {
  const guess = new Date(`${date}T00:00:00Z`)
  const off = parisOffsetMinutes(guess)
  return new Date(guess.getTime() - off * 60000).toISOString()
}

/** Instant → « AAAA-MM-JJ » vu de Paris. */
export function parisDate(iso: string) {
  return new Intl.DateTimeFormat('fr-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))
}
