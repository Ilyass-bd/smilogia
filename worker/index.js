// The server: a Cloudflare Worker with a D1 (SQLite) database. It only handles /api/*.
import { guard } from './guard.js'
import config from '../site.config.json' with { type: 'json' }
import { STEP, cabinetNow, checkRequest, openDays, periods } from '../shared/rules.js'

const day = 86_400_000
const json = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } })
const sha256 = async (value) => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))

// Requests stay "new" and block nothing. Only "confirmed" rows take a time.
const overlapping = `SELECT 1 FROM smilogia_bookings AS other WHERE other.status = 'confirmed' AND other.day = ? AND other.start_min < ? AND ? < other.end_min`

/** Compares hashes so the answer time does not reveal the password. */
async function isOwner(request, env) {
  if (!env.OWNER_KEY) return false
  const given = (request.headers.get('Authorization') ?? '').replace(/^Bearer /, '')
  const [a, b] = await Promise.all([sha256(given), sha256(env.OWNER_KEY)])
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]), 0) === 0
}

const readBody = async (request) => {
  const raw = await request.text()
  if (raw.length > 4_000) return null
  try { return JSON.parse(raw) } catch { return null }
}

async function create(request, env, now) {
  const body = await readBody(request)
  // Robots fill the hidden field; they are told all went well and nothing is saved.
  if (body?.website) return json({ ok: true }, 201)
  const { request: entry, errors } = checkRequest(config, body, now)
  if (errors) return json({ error: 'invalid', fields: errors }, 400)

  const recent = await env.DB.prepare('SELECT COUNT(*) AS n FROM smilogia_bookings WHERE phone = ? AND created_at > ?').bind(entry.phone, now - 600_000).first()
  if (recent.n >= 3) return json({ error: 'too-many' }, 429)
  if (await env.DB.prepare(overlapping).bind(entry.date, entry.end, entry.start).first()) return json({ error: 'taken' }, 409)

  // Personal details are not kept for ever.
  await env.DB.prepare('DELETE FROM smilogia_bookings WHERE created_at < ?').bind(now - 180 * day).run()
  await env.DB.prepare('INSERT INTO smilogia_bookings (created_at, status, day, start_min, end_min, phone, data) VALUES (?, ?, ?, ?, ?, ?, ?)')
    .bind(now, 'new', entry.date, entry.start, entry.end, entry.phone, JSON.stringify(entry)).run()
  return json({ ok: true }, 201)
}

/** The cabinet closes a time: a phone booking, a long treatment or a break. */
async function block(request, env, now) {
  const { date, start, end } = await readBody(request) ?? {}
  const fits = Number.isInteger(start) && Number.isInteger(end) && start % STEP === 0 && end % STEP === 0 && start < end
    && openDays(config, now).includes(date) && periods(config, date).some(([from, to]) => start >= from && end <= to)
  if (!fits) return json({ error: 'invalid' }, 400)
  const row = await env.DB.prepare(`INSERT INTO smilogia_bookings (created_at, status, day, start_min, end_min, phone, data)
    SELECT ?, 'confirmed', ?, ?, ?, '', ? WHERE NOT EXISTS (${overlapping}) RETURNING id`)
    .bind(now, date, start, end, JSON.stringify({ blocked: true }), date, end, start).first()
  return row ? json(row, 201) : json({ error: 'taken' }, 409)
}

async function setStatus(request, env, id) {
  const { status } = await readBody(request) ?? {}
  if (status !== 'confirmed' && status !== 'cancelled') return json({ error: 'invalid' }, 400)
  const found = await env.DB.prepare('SELECT day, start_min, end_min FROM smilogia_bookings WHERE id = ?').bind(id).first()
  if (!found) return json({ error: 'not-found' }, 404)
  // One statement, so two confirmations at the same moment cannot both take the time.
  const row = status === 'cancelled'
    ? await env.DB.prepare(`UPDATE smilogia_bookings SET status = 'cancelled' WHERE id = ? RETURNING id, status`).bind(id).first()
    : await env.DB.prepare(`UPDATE smilogia_bookings SET status = 'confirmed' WHERE id = ? AND NOT EXISTS (${overlapping} AND other.id <> ?) RETURNING id, status`)
      .bind(id, found.day, found.end_min, found.start_min, id).first()
  return row ? json(row) : json({ error: 'taken' }, 409)
}

export async function handle(request, env, now = Date.now()) {
  const { pathname } = new URL(request.url)
  const route = `${request.method} ${pathname}`
  if (route === 'POST /api/requests') return create(request, env, now)
  if (route === 'GET /api/busy') {
    // Public: which times are taken. No names, no phones.
    const { results } = await env.DB.prepare(`SELECT day AS date, start_min AS start, end_min AS "end" FROM smilogia_bookings WHERE status = 'confirmed' AND day >= ?`).bind(cabinetNow(config, now).date).all()
    return json(results)
  }

  if (pathname.startsWith('/api/owner/')) {
    if (!(await isOwner(request, env))) return json({ error: 'password' }, 401)
    if (route === 'GET /api/owner/bookings') {
      const { results } = await env.DB.prepare('SELECT id, status, day, start_min, end_min, data FROM smilogia_bookings WHERE day >= ? ORDER BY day, start_min LIMIT 500').bind(cabinetNow(config, now).date).all()
      return json(results.map((r) => ({ ...JSON.parse(r.data), id: r.id, status: r.status, date: r.day, start: r.start_min, end: r.end_min })))
    }
    if (route === 'POST /api/owner/blocks') return block(request, env, now)
    const one = route.match(/^(PATCH|DELETE) \/api\/owner\/bookings\/(\d+)$/)
    if (one?.[1] === 'PATCH') return setStatus(request, env, Number(one[2]))
    if (one) {
      await env.DB.prepare('DELETE FROM smilogia_bookings WHERE id = ?').bind(Number(one[2])).run()
      return json({ ok: true })
    }
  }
  return json({ error: 'not-found' }, 404)
}

export default { fetch: (request, env) => guard('smilogia', request, env, () => handle(request, env)) }
