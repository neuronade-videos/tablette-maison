// Relier Google Agenda : /start (appelé par un parent depuis l'appli) puis /callback (retour de Google).
import { admin, cors, json, userFromRequest } from '../_shared/util.ts'
import { SCOPES, accessToken, gfetch, googleClient, redirectUri, TZ } from '../_shared/google.ts'

const CALENDAR_NAME = 'Tablette Maison (essai)'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const url = new URL(req.url)
  const db = admin()

  if (url.pathname.endsWith('/start')) {
    const user = await userFromRequest(req)
    if (!user) return json({ error: 'Non connecté' }, 401)
    const { data: acc } = await db.from('family_access').select('*').eq('user_id', user.id).maybeSingle()
    if (!acc || acc.kind !== 'parent') return json({ error: 'Réservé aux parents' }, 403)
    const { returnTo } = await req.json().catch(() => ({}))
    const state = crypto.randomUUID() + '|' + (returnTo ?? '')
    await db.from('google_links').upsert({ family_id: acc.family_id, oauth_state: state.split('|')[0] }, { onConflict: 'family_id' })
    const c = await googleClient(db)
    const auth = new URL('https://accounts.google.com/o/oauth2/v2/auth')
    auth.search = new URLSearchParams({
      client_id: c.id, redirect_uri: redirectUri(), response_type: 'code', scope: SCOPES.join(' '),
      access_type: 'offline', prompt: 'consent', include_granted_scopes: 'true', state,
    }).toString()
    return json({ url: auth.toString() })
  }

  if (url.pathname.endsWith('/callback')) {
    const code = url.searchParams.get('code')
    const [nonce, returnTo] = (url.searchParams.get('state') ?? '').split('|')
    const back = (msg: string) => {
      const target = returnTo && /^https:\/\//.test(returnTo) ? returnTo : 'about:blank'
      return Response.redirect(`${target}${target.includes('?') ? '&' : '?'}google=${encodeURIComponent(msg)}`, 302)
    }
    if (!code || !nonce) return back('annule')
    const { data: link } = await db.from('google_links').select('*').eq('oauth_state', nonce).maybeSingle()
    if (!link) return back('erreur')

    const c = await googleClient(db)
    const r = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: c.id, client_secret: c.secret, redirect_uri: redirectUri(), grant_type: 'authorization_code' }),
    })
    const tok = await r.json()
    if (!r.ok || !tok.refresh_token) return back('erreur')

    let email: string | null = null
    try {
      const payload = JSON.parse(atob(tok.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')))
      email = payload.email ?? null
    } catch { /* pas grave */ }

    // Réutiliser l'agenda d'essai s'il existe déjà, sinon le créer.
    const at = await accessToken(db, tok.refresh_token)
    let calendarId = link.calendar_id as string | null
    if (calendarId) {
      const chk = await gfetch(at, `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}`)
      if (!chk.ok) calendarId = null
    }
    if (!calendarId) {
      const cr = await gfetch(at, 'https://www.googleapis.com/calendar/v3/calendars', {
        method: 'POST', body: JSON.stringify({ summary: CALENDAR_NAME, timeZone: TZ }),
      })
      const cal = await cr.json()
      if (!cr.ok) return back('erreur')
      calendarId = cal.id
    }
    await db.from('google_links').update({
      refresh_token: tok.refresh_token, google_email: email, calendar_id: calendarId, calendar_name: CALENDAR_NAME,
      sync_token: null, oauth_state: null, last_error: null,
    }).eq('family_id', link.family_id)
    // Nouvel agenda : tous les événements de l'appli lui seront envoyés à la prochaine synchro
    if (calendarId !== link.calendar_id) {
      await db.from('events').update({ google_event_id: null, google_etag: null, google_synced_at: null })
        .eq('family_id', link.family_id)
    }
    return back('ok')
  }

  return json({ error: 'Inconnu' }, 404)
})
