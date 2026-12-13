// Création d'un compte parent sans e-mail de confirmation (usage familial).
// Garde-fou : au plus 10 comptes parents au total.
import { admin, cors, json } from '../_shared/util.ts'

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  try {
    const { email, password } = await req.json()
    if (typeof email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'Adresse e-mail invalide.' }, 400)
    if (typeof password !== 'string' || password.length < 8) return json({ error: 'Le mot de passe doit faire au moins 8 caractères.' }, 400)
    const db = admin()
    const { data: list } = await db.auth.admin.listUsers({ perPage: 1000 })
    const parents = (list?.users ?? []).filter((u) => !u.user_metadata?.device)
    if (parents.length >= 10) return json({ error: 'Nombre maximum de comptes atteint.' }, 403)
    const { error } = await db.auth.admin.createUser({ email: email.trim().toLowerCase(), password, email_confirm: true })
    if (error) {
      if (/already/i.test(error.message)) return json({ error: 'Un compte existe déjà avec cet e-mail. Connecte-toi.' }, 400)
      return json({ error: error.message }, 400)
    }
    return json({ ok: true })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
