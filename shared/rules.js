// Rules used by both the page and the server.
// Times are minutes after midnight, so 14:30 is 870. A visit uses the time from start up to end.
export const STEP = 30
const LEAD = 60 // no appointment less than an hour ahead

/** Moroccan mobile or landline, written 06…, +212 6… or 00212 6…; returns 0XXXXXXXXX or null. */
export function cleanPhone(value) {
  const digits = String(value ?? '').replace(/[\s.()-]/g, '').replace(/^(\+|00)212/, '0')
  return /^0[5-7]\d{8}$/.test(digits) ? digits : null
}

export const addDays = (date, n) => new Date(Date.parse(`${date}T12:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
export const toMinutes = (time) => { const [h, m] = String(time).split(':').map(Number); return h * 60 + m }
export const toTime = (minutes) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`
const weekdayOf = (date) => new Date(`${date}T12:00:00Z`).getUTCDay()

/** The cabinet's date and time now, whatever the visitor's phone is set to. */
export function cabinetNow(config, now = Date.now()) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: config.timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map((p) => [p.type, p.value]))
  return { date: `${parts.year}-${parts.month}-${parts.day}`, minutes: Number(parts.hour) * 60 + Number(parts.minute) }
}

/** The opening periods of a day, in minutes: morning and afternoon, or none when closed. */
export function periods(config, date) {
  const day = weekdayOf(date)
  if (config.hours.closedDays.includes(day)) return []
  return (day === 6 ? config.hours.saturday : config.hours.weekdays).map(([from, to]) => [toMinutes(from), toMinutes(to)])
}

/** The days a patient can choose: from today, without the closing day. */
export function openDays(config, now = Date.now()) {
  const first = cabinetNow(config, now).date
  return Array.from({ length: config.daysAhead }, (_, i) => addDays(first, i)).filter((d) => periods(config, d).length)
}

export const overlaps = (rows, date, start, end) => rows.some((r) => r.date === date && start < r.end && r.start < end)

/** Start times still free that day for a visit of that length. It must end before the period does. */
export function freeTimes(config, busy, date, minutes, now = Date.now()) {
  if (!openDays(config, now).includes(date)) return []
  const clock = cabinetNow(config, now)
  const times = []
  for (const [from, to] of periods(config, date)) {
    for (let start = from; start + minutes <= to; start += STEP) {
      if (date === clock.date && start < clock.minutes + LEAD) continue
      if (!overlaps(busy, date, start, start + minutes)) times.push(start)
    }
  }
  return times
}

/** A request: { request } when it is complete, otherwise { errors: [field] }. */
export function checkRequest(config, body, now = Date.now()) {
  const treatment = config.treatments.find((t) => t.id === body?.treatment)
  const time = treatment && freeTimes(config, [], body?.date, treatment.minutes, now).includes(body?.start)
  const name = String(body?.name ?? '').trim().slice(0, 60)
  const phone = cleanPhone(body?.phone)
  const errors = [!treatment && 'treatment', !time && 'time', !name && 'name', !phone && 'phone'].filter(Boolean)
  if (errors.length) return { errors }
  // Length and price come from the settings, never from the browser. No medical detail is collected.
  return { request: { treatment: treatment.id, date: body.date, start: body.start, end: body.start + treatment.minutes, price: treatment.price, name, phone } }
}

export const whatsappUrl = (number, text) => `https://wa.me/${number.replace(/\D/g, '')}?text=${encodeURIComponent(text)}`
