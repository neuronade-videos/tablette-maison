// La tablette n'a pas de compte : elle saisit un code donné par un parent.
// Ce service crée alors un compte « appareil » réservé à la tablette et lui renvoie
// de quoi se connecter. La tablette reste connectée ensuite.
import { admin, cors, json } from '../_shared/util.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { code, label } = await req.json()
    if (!/^\d{6}$/.test(String(code ?? ''))) return json({ error: 'Le code doit faire 6 chiffres.' }, 400)
    const db = admin()
    const since = new Date(Date.now() - 15 * 60000).toISOString()
    const { count } = await db.from('pairing_failures').select('id', { count: 'exact', head: true }).gt('at', since)
    if ((count ?? 0) >= 20) return json({ error: 'Trop d\'essais, réessaie dans 15 minutes.' }, 429)
    const { data: p } = await db.from('pairing_codes').select('*')
      .eq('code', code).is('used_at', null).gt('expires_at', new Date().toISOString()).maybeSingle()
    if (!p || p.kind !== 'tablet') {
      await db.from('pairing_failures').insert({})
      return json({ error: 'Code invalide ou expiré.' }, 400)
    }

    const email = `tablette-${crypto.randomUUID()}@appareils.tablette-maison.local`
    const password = crypto.randomUUID() + crypto.randomUUID()
    const { data: created, error } = await db.auth.admin.createUser({
      email, password, email_confirm: true, user_metadata: { device: true, label: label ?? 'Tablette' },
    })
    if (error || !created.user) return json({ error: 'Impossible de créer la tablette.' }, 500)

    await db.from('family_access').insert({
      user_id: created.user.id, family_id: p.family_id, kind: 'tablet', label: label ?? 'Tablette murale',
    })
    await db.from('pairing_codes').update({ used_at: new Date().toISOString() }).eq('code', code)
    return json({ email, password })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
