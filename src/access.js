import { scrypt, randomBytes, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
const derive = promisify(scrypt)
const digest = (input, salt) =>
  derive(input, salt, 64, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 })
export async function encode(password) {
  const salt = randomBytes(16).toString('hex')
  return salt + ':' + (await digest(password, salt)).toString('hex')
}
export function access(app, c) {
  const sessions = new Map(),
    failures = new Map()
  const hashes = (c.ADMIN_HASHES || '').split(',').filter(Boolean)
  if (
    hashes.length &&
    (hashes.length !== 2 || hashes.some((h) => !/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(h)))
  )
    throw Error('Invalid login configuration')
  const cleanup = setInterval(() => {
    for (let map of [sessions, failures]) for (let [k, v] of map) if (v.until < Date.now()) map.delete(k)
  }, 60000)
  cleanup.unref()
  app.post('/api/login', async (req, res) => {
    const key = req.socket.remoteAddress
    let f = failures.get(key)
    if (!f || f.until <= Date.now()) failures.set(key, (f = { until: Date.now() + 300000, count: 0 }))
    if (f.count >= 6) return res.sendStatus(429)
    f.count++
    const pw = req.body?.password
    if (typeof pw !== 'string' || !pw || pw.length > 256) return res.sendStatus(401)
    let slot = -1
    if (hashes.length) {
      for (let [i, h] of hashes.entries()) {
        const [salt, hash] = h.split(':')
        if (timingSafeEqual(await digest(pw, salt), Buffer.from(hash, 'hex'))) slot = i
      }
    } else if (matches(pw, c.ADMIN_TOKEN)) slot = 0
    if (slot < 0) return res.sendStatus(401)
    failures.delete(key)
    const token = randomBytes(32).toString('hex')
    sessions.set(token, { until: Date.now() + 8 * 3600000, slot })
    res.json({ token })
  })
  app.use('/api', (req, res, next) => {
    const bearer = req.headers.authorization || ''
    const key = bearer.startsWith('Bearer ') ? bearer.slice(7) : ''
    const session = sessions.get(key)
    if (!hashes.length && matches(key, c.ADMIN_TOKEN)) req.slot = 0
    else if (session && session.until > Date.now()) req.slot = session.slot
    else return res.sendStatus(401)
    if (req.method === 'POST' && !req.is('application/json')) return res.sendStatus(415)
    if (req.path === '/logout' && req.method === 'POST') {
      sessions.delete(key)
      return res.json({})
    }
    next()
  })
}
function matches(x, y) {
  const a = Buffer.from(x),
    b = Buffer.from(y)
  return a.length === b.length && timingSafeEqual(a, b)
}
