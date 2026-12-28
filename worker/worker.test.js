// Runs the server against a real SQLite database in memory, shaped like Cloudflare D1.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { handle } from './index.js'
import config from '../site.config.json' with { type: 'json' }
import { freeTimes, openDays } from '../shared/rules.js'
import { strings } from '../src/i18n.js'

function env() {
  const db = new DatabaseSync(':memory:')
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'))
  const prepare = (sql) => {
    let values = []
    const statement = {
      bind: (...v) => { values = v; return statement },
      first: async () => db.prepare(sql).get(...values) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...values) }),
      run: async () => db.prepare(sql).run(...values),
    }
    return statement
  }
  return { DB: { prepare }, OWNER_KEY: 'test-only-key' }
}

// Friday 25 December 2026, around midday. Server tests book the next day, so the exact hour does not matter.
const noon = Date.parse('2026-12-25T12:00:00Z')
const call = (e, method, path, body, key) => handle(new Request(`http://test${path}`, {
  method, body: body && JSON.stringify(body), headers: key ? { Authorization: `Bearer ${key}` } : {},
}), e, noon)
const owner = (e, method, path, body) => call(e, method, `/api/owner/${path}`, body, 'test-only-key')
const at = (h, m = 0) => h * 60 + m
const entry = { name: 'Test', phone: '+212 6 00 00 00 00', treatment: 'filling', date: '2026-12-28', start: at(15) }
const other = { ...entry, phone: '0611111111', treatment: 'cleaning', start: at(15, 30) }
const list = async (e) => (await owner(e, 'GET', 'bookings')).json()
const busy = async (e) => (await call(e, 'GET', '/api/busy')).json()

test('a request blocks nothing until the cabinet confirms it', async () => {
  const e = env()
  assert.equal((await call(e, 'POST', '/api/requests', { ...entry, message: 'medical detail' })).status, 201)
  assert.equal((await call(e, 'POST', '/api/requests', other)).status, 201)
  assert.deepEqual(await busy(e), [])
  const [first, second] = await list(e)
  assert.deepEqual([first.phone, first.end, first.price, first.status, first.message], ['0600000000', at(16), 350, 'new', undefined])
  assert.equal((await owner(e, 'PATCH', `bookings/${first.id}`, { status: 'confirmed' })).status, 200)
  assert.deepEqual(await busy(e), [{ date: '2026-12-28', start: at(15), end: at(16) }])
  assert.equal((await owner(e, 'PATCH', `bookings/${second.id}`, { status: 'confirmed' })).status, 409)
  assert.equal((await call(e, 'POST', '/api/requests', { ...other, phone: '0622222222' })).status, 409)
  assert.equal((await call(e, 'POST', '/api/requests', { ...other, start: at(16) })).status, 201)
  await owner(e, 'PATCH', `bookings/${first.id}`, { status: 'cancelled' })
  assert.deepEqual(await busy(e), [])
})

test('the cabinet can block a time and free it', async () => {
  const e = env()
  const pause = { date: '2026-12-28', start: at(11), end: at(12) }
  const made = await owner(e, 'POST', 'blocks', pause)
  assert.equal(made.status, 201)
  assert.equal((await owner(e, 'POST', 'blocks', pause)).status, 409)
  assert.equal((await owner(e, 'POST', 'blocks', { ...pause, end: pause.start })).status, 400)
  assert.equal((await owner(e, 'POST', 'blocks', { ...pause, start: at(12), end: at(15) })).status, 400) // across lunch
  await owner(e, 'DELETE', `bookings/${(await made.json()).id}`)
  assert.deepEqual(await busy(e), [])
})

test('only the cabinet reads or changes bookings', async () => {
  const e = env()
  assert.equal((await call(e, 'GET', '/api/owner/bookings')).status, 401)
  assert.equal((await call(e, 'GET', '/api/owner/bookings', null, 'wrong')).status, 401)
  assert.equal((await call(e, 'POST', '/api/owner/blocks', {})).status, 401)
  assert.equal((await call({ DB: e.DB }, 'GET', '/api/owner/bookings', null, '')).status, 401)
})

test('bad or repeated requests are refused, robots are ignored', async () => {
  const e = env()
  const bad = await call(e, 'POST', '/api/requests', { name: ' ', phone: '1', treatment: 'x' })
  assert.deepEqual((await bad.json()).fields, ['treatment', 'time', 'name', 'phone'])
  await call(e, 'POST', '/api/requests', { ...entry, website: 'spam' })
  assert.equal((await list(e)).length, 0)
  for (let i = 0; i < 3; i++) await call(e, 'POST', '/api/requests', entry)
  assert.equal((await call(e, 'POST', '/api/requests', entry)).status, 429)
})

test('free times follow the opening periods, the clock and the closing day', () => {
  // Read the clock as UTC here, so the result does not depend on this computer's time-zone data.
  const utc = { ...config, timeZone: 'UTC' }
  assert.equal(openDays(utc, noon).includes('2026-12-27'), false) // a Sunday
  const today = freeTimes(utc, [], '2026-12-25', 30, noon)
  assert.deepEqual([today[0], today.at(-1)], [at(14, 30), at(18)])
  const monday = freeTimes(utc, [], '2026-12-28', 60, noon)
  assert.deepEqual([monday.includes(at(11, 30)), monday.includes(at(12)), monday.at(-1)], [true, false, at(17, 30)])
  assert.equal(freeTimes(utc, [], '2026-12-26', 30, noon).at(-1), at(12)) // Saturday morning only
  const taken = [{ date: '2026-12-28', start: at(9), end: at(10) }]
  assert.equal(freeTimes(utc, taken, '2026-12-28', 30, noon)[0], at(10))
})

test('every language has every text', () => {
  for (const l of ['en', 'ar']) assert.deepEqual(Object.keys(strings[l]), Object.keys(strings.fr))
  for (const item of config.treatments) for (const l of ['fr', 'en', 'ar']) assert.ok(item.name[l], item.id)
})
