import test from 'node:test'
import assert from 'node:assert/strict'
import { EventEmitter, once } from 'node:events'
import { setTimeout as sleep } from 'node:timers/promises'
import { Store, day } from '../src/store.js'
import { Link } from '../src/connection.js'
import { admin, tick, digest } from '../src/admin.js'
import { AI, lookup, recap, guides } from '../src/knowledge.js'
import { Bot, parse, local } from '../src/bot.js'
import { configure, policy } from '../src/policy.js'
import { createServer } from 'node:http'
import { randomUUID } from 'node:crypto'
const g = '123@g.us',
  a = '1234@lid',
  h = '678@g.us',
  now = Math.floor(Date.now() / 1000) * 1000
const msg = (body, id = randomUUID(), actor = a, group = g) => ({
  key: { remoteJid: group, id, participant: actor },
  message: { conversation: body },
  messageTimestamp: now / 1000,
})
function fixture() {
  const db = new Store(),
    sent = [],
    calls = []
  const s = {
    user: { id: '122:1@s.whatsapp.net', lid: '678:5@lid' },
    ev: new EventEmitter(),
    end() {},
    async sendMessage(g, x, o) {
      sent.push({ g, ...x, options: o })
      return { key: { id: randomUUID() } }
    },
    async groupMetadata(group) {
      return { id: group, subject: 'חממה', participants: [{ id: a }] }
    },
    async sendPresenceUpdate() {},
  }
  const ai = {
    enabled: true,
    async chat(t, d) {
      calls.push(d)
      return 'יום רביעי [199]'
    },
  }
  const bot = new Bot(db, ai, null, {})
  db.set('groups', { [g]: { start: now - day } })
  db.join(g, a, now - day)
  return { db, s, bot, calls, sent, link: { status: 'online', db, bot, online: () => s } }
}
test('Hebrew and English explicit calls only, device-aware mentions and replies', () => {
  for (let t of ['Kiwi, hello', 'חממי', 'היי קיווי, תענה', 'קיוי מה קורה', 'קִיוִי עזרה'])
    assert.ok(parse(msg(t)).called, t)
  for (let t of ['מישהו ניסה את קיווי?', 'קיוויון', 'kiwiana']) assert.ok(!parse(msg(t)).called)
  let { s } = fixture()
  for (let contextInfo of [{ mentionedJid: ['678@lid'] }, { participant: '122@s.whatsapp.net' }])
    assert.equal(
      parse({ message: { extendedTextMessage: { text: 'hi', contextInfo } } }, s.user).called,
      true,
    )
})
test('200 messages, correction, deduplication and cited source', async () => {
  const { bot, db, s, calls, sent } = fixture()
  for (let i = 0; i < 205; i++)
    await bot.receive(msg(i === 203 ? 'תיקון ליום רביעי' : 'דוגמה ' + i, 'm' + i), s)
  let q = msg('קיווי מה פספסתי?')
  await Promise.all([bot.enqueue(q, s), bot.enqueue(q, s)])
  assert.equal(sent.length, 1)
  assert.equal(calls[0].lines.length, 200)
  assert.match(calls[0].lines[198], /תיקון ליום/)
  await bot.receive(msg('חממי מקור 199'), s)
  assert.equal(sent[1].options.quoted.key.id, 'm203')
  db.edit(g, 'm203', null)
  await bot.receive(msg('קיווי מקור 199'), s)
  assert.match(sent[2].text, /אינו זמין/)
})
test('no other group, private, self or pre-membership context', async () => {
  let { s, db, bot, sent } = fixture()
  await bot.receive(msg('secret', '1', a, h), s)
  await bot.receive(msg('secret', '2', a, '123@s.whatsapp.net'), s)
  let m = msg('קיווי עזרה')
  m.key.fromMe = true
  await bot.receive(m, s)
  assert.equal(db.history(h, 0, Date.now()).length, 0)
  db.insert({ g, id: '3', ts: now - 5000, body: 'private', actor: a })
  await bot.receive(msg('קיווי מה דיברנו?', '4', '999@lid'), s)
  assert.equal(sent.length, 1)
  assert.match(sent[0].text, /אין לי הודעות/)
})
test('feature inheritance, validation, no scheduled permission changes', () => {
  let { db } = fixture()
  configure(db, '', { memory: false })
  configure(db, g, { memory: true, weeklyDay: 6 })
  assert.equal(policy(db, g).memory, true)
  assert.equal(policy(db, h).memory, false)
  configure(db, g, {}, true)
  assert.equal(policy(db, g).memory, false)
  for (let patch of [{ shabbat: true }, { dailyTime: '28:70' }, { rate: -1 }, { memory: 1 }])
    assert.throws(() => configure(db, g, patch))
})
test('kill switch aborts in-flight answers', async () => {
  let { db, bot, s, sent } = fixture()
  bot.ai.chat = async () => {
    db.set('stop', true)
    return 'x'
  }
  await bot.receive(msg('קיווי שאלה'), s)
  assert.equal(sent.length, 0)
  await bot.receive(msg('text'), s)
  assert.equal(db.history(g, 0, Date.now()).length, 0)
})
test('blocked spam, disabled memory and throttling', async () => {
  let { db, bot, s, sent } = fixture()
  await bot.receive(msg('chat.whatsapp.com/foo'), s)
  assert.equal(db.one('SELECT kind FROM events').kind, 'review')
  configure(db, g, { memory: false, rate: 1 })
  await bot.receive(msg('sample'), s)
  await bot.receive(msg('קיווי עזרה'), s)
  await bot.receive(msg('קיווי עזרה'), s)
  assert.equal(sent.length, 1)
  assert.equal(db.history(g, 0, Date.now()).length, 0)
})
test('no AI mode clearly labelled; age and purge', async () => {
  let { db } = fixture()
  db.insert({ g, id: '1', ts: now - 31 * day, body: 'old', actor: a })
  db.clean()
  assert.equal(db.find(g, '1'), undefined)
  assert.match(await recap(new AI(db, {}), [{ ts: now, body: 'hello' }]), /ללא מודל/)
})
test('real HTTP connector searches and refuses private items and foreign links', async (t) => {
  let allowed = true,
    link = 'https://example.org/skill'
  const site = createServer((req, res) =>
    res.end(
      JSON.stringify(
        req.url === '/search'
          ? { items: [{ id: 1, public: true, published: true }] }
          : req.url === '/getItem'
            ? { title: 'test', canonicalUrl: link, id: 1, public: true, published: true }
            : { allowed, scope: 'public' },
      ),
    ),
  )
  site.listen(0, '127.0.0.1')
  await once(site, 'listening')
  t.after(() => site.close())
  let connector = guides({
    GUIDES_URL: 'http://127.0.0.1:' + site.address().port,
    GUIDES_PUBLIC_URL: 'https://example.org',
  })
  assert.match((await lookup(connector, 'test', null, {})).text, /example.org/)
  allowed = false
  assert.doesNotMatch((await lookup(connector, 'test', null, {})).text, /example.org/)
  allowed = true
  link = 'https://other.example.com'
  await assert.rejects(lookup(connector, 'test', null, {}))
})
test('scheduler exactly once per group and day; no group settings calls', async () => {
  let { link, db, sent } = fixture()
  db.insert({ g, id: '1', ts: now, body: 'news', actor: a })
  configure(db, g, { daily: true, dailyTime: local(now).slice(11, 16) })
  await tick(link, now)
  await tick(link, now)
  assert.equal(sent.length, 1)
})
test('phone pairing through socket stub and credential persistence', async () => {
  let { bot, s } = fixture(),
    asked
  s.requestPairingCode = async (n) => {
    asked = n
    return 'TESTABCD'
  }
  let link = new Link(bot, ':memory:', () => s)
  await link.init()
  await assert.rejects(link.pair('05'))
  await link.pair('972500000000')
  s.ev.emit('connection.update', { qr: 'trigger' })
  await sleep(5)
  assert.equal(asked, '972500000000')
  assert.equal(link.code, 'TESTABCD')
  s.ev.emit('connection.update', { connection: 'open' })
  await sleep(5)
  assert.equal(link.code, null)
  assert.equal(link.status, 'online')
  link.close()
})
test('admin HTTP auth, per-group settings and broadcast idempotency', async (t) => {
  let { link, sent, db } = fixture(),
    token = randomUUID(),
    server = admin(link, { ADMIN_TOKEN: token }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/api/'
  assert.equal((await fetch(url + 'status')).status, 401)
  let post = (k, v) =>
    fetch(url + k, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(v),
    })
  let data = { targets: [g], text: 'hey', confirm: true, id: randomUUID() }
  assert.equal((await post('broadcast', data)).status, 400)
  assert.equal((await post('policy', { g, patch: { broadcast: true } })).status, 200)
  assert.equal((await post('broadcast', { ...data, confirm: false })).status, 400)
  await post('broadcast', data)
  await post('broadcast', data)
  assert.equal(sent.length, 1)
  await post('stop', { enabled: true })
  assert.equal(db.enabled(g), false)
})
test('updated model settings survive restarts without revealing secrets', async (t) => {
  const { settings } = await import('../src/settings.js')
  const fs = await import('node:fs')
  const dir = fs.mkdtempSync((await import('node:os')).tmpdir() + '/kiwi-')
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const x = settings(dir, {})
  const demo = randomUUID()
  x.update({ key: demo, model: 'local', calls: 12, alias: 'חממה', instruction: 'קצר' })
  let y = settings(dir, {})
  assert.equal(y.cfg.AI_KEY, demo)
  assert.equal(y.read().alias, 'חממה')
  assert.ok(!JSON.stringify(y.read()).includes(demo))
  assert.equal(fs.statSync(dir + '/settings.json').mode & 0o777, 0o600)
})
test('DM and accidental mention never answer; memory opt-out never stores', async () => {
  let { bot, db, s, sent } = fixture()
  configure(db, g, { memory: false })
  await bot.receive(msg('קיווי עזרה', 'p', a, '123@s.whatsapp.net'), s)
  await bot.receive(msg('מישהו שאל את קיווי על זה?'), s)
  await bot.receive(msg('קיווי עזרה'), s)
  assert.equal(sent.length, 1)
  assert.equal(db.history(g, 0, now).length, 0)
  assert.equal(db.get('ctx:' + g + ':' + a), null)
})
test('voice controls and administrator-only mode stop untrusted requests', async () => {
  let { bot, s, db, sent } = fixture()
  configure(db, g, { admins: true })
  await bot.receive(msg('קיווי עזרה'), s)
  configure(db, g, { admins: false, stt: false })
  const m = msg('')
  m.message = { audioMessage: { seconds: 10, contextInfo: { participant: s.user.id } } }
  await bot.receive(m, s)
  assert.equal(sent.length, 0)
})
test('group activation and policy isolation via admin API', async (t) => {
  const { link, db, bot, s, sent } = fixture(),
    token = randomUUID(),
    server = admin(link, { ADMIN_TOKEN: token }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const post = (action, data) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/' + action, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    })
  assert.equal((await post('enable', { g: h, confirm: true })).status, 200)
  assert.equal((await post('policy', { g: h, patch: { send: false } })).status, 200)
  let m = msg('חממי עזרה', 'x', a, h)
  m.messageTimestamp = Date.now() / 1000
  await bot.receive(m, s)
  await bot.receive(msg('חממי עזרה'), s)
  assert.equal(sent.length, 1)
  assert.equal(sent[0].g, g)
  assert.equal((await post('disable', { g: h, confirm: true })).status, 200)
  assert.equal(db.enabled(h), false)
})
test('AI service contract and daily quota over loopback', async (t) => {
  let { db } = fixture()
  const server = createServer(async (req, res) => {
    let body = ''
    for await (let chunk of req) body += chunk
    assert.equal(req.url, '/v1/chat/completions')
    assert.equal(JSON.parse(body).messages[1].role, 'user')
    res.end(JSON.stringify({ choices: [{ message: { content: 'תשובה' } }] }))
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  let ai = new AI(db, {
    AI_KEY: 'dummy',
    AI_BASE: 'http://127.0.0.1:' + server.address().port + '/v1',
    DAILY_CALLS: 1,
  })
  assert.equal(await ai.chat('prompt', { q: 'שאלה' }), 'תשובה')
  await assert.rejects(ai.chat('prompt', {}), /quota/)
})
test('long summaries traverse every chunk and date-based permission windows', async () => {
  const { bot, db, s, calls, sent } = fixture()
  for (let i = 0; i < 200; i++)
    db.insert({ id: 'x' + i, g, actor: a, ts: now - 1000, body: 'א'.repeat(600) })
  await bot.receive(msg('קיווי מה פספסתי'), s)
  assert.equal(calls.flatMap((x) => x.part || []).length, 200)
  assert.equal(sent.length, 1)
})
test('channel relay is disabled by default and hard stop applies to both directions', async () => {
  const { Relay } = await import('../src/relay.js')
  const { db } = fixture()
  const relay = new Relay(db, {
    RELAY_CHANNEL: '123@newsletter',
    RELAY_URL: 'https://example.org',
    RELAY_TOKEN: 'x',
  })
  assert.equal(relay.active('outgoing'), false)
  db.set('relay', { outgoing: true, incoming: true })
  assert.equal(relay.active('incoming'), true)
  db.set('stop', true)
  assert.equal(relay.active('incoming'), false)
  assert.equal(relay.active('outgoing'), false)
})
test('both salted passwords work; wrong password, raw admin token and logged-out session fail', async (t) => {
  const { encode } = await import('../src/access.js')
  const { link } = fixture()
  let passwords = [randomUUID(), randomUUID()],
    extra = randomUUID()
  const server = admin(link, {
    ADMIN_TOKEN: extra,
    ADMIN_HASHES: (await Promise.all(passwords.map(encode))).join(','),
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const url = 'http://127.0.0.1:' + server.address().port + '/api/'
  const login = (password) =>
    fetch(url + 'login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
  const status = (token) => fetch(url + 'status', { headers: { Authorization: 'Bearer ' + token } })
  assert.equal((await status(extra)).status, 401)
  assert.equal((await login('wrong')).status, 401)
  for (let pw of passwords) {
    const { token } = await (await login(pw)).json()
    assert.ok(token && token !== pw)
    assert.equal((await status(token)).status, 200)
    await fetch(url + 'logout', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: '{}',
    })
    assert.equal((await status(token)).status, 401)
  }
  for (let i = 0; i < 6; i++) assert.equal((await login('wrong')).status, 401)
  assert.equal((await login(passwords[0])).status, 429)
})

import { Personal } from '../src/personal.js'
test('WhatsApp questions and recaps use the selected ChatGPT slot without an API key', async (t) => {
  const { db, s, bot, link, sent } = fixture()
  const calls = []
  let connected = false
  t.mock.method(Personal.prototype, 'status', async () => ({ connected }))
  t.mock.method(Personal.prototype, 'runTurn', async function (task, data) {
    calls.push({ task, data, home: this.home })
    return 'תשובה מהמנוי'
  })
  bot.ai = new AI(db, {})
  const token = randomUUID()
  const server = admin(link, { ADMIN_TOKEN: token }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await once(server, 'listening')
  const post = (op) =>
    fetch('http://127.0.0.1:' + server.address().port + '/api/personal/' + op, {
      method: 'POST',
      body: '{}',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    })
  assert.equal((await post('groups')).status, 409)
  connected = true
  assert.equal((await post('groups')).status, 200)
  assert.equal((await (await post('status')).json()).groups, true)
  assert.equal(bot.ai.enabled, true)
  await bot.receive(msg('קיווי איך בונים קמפיין שיווקי?'), s)
  assert.ok(sent.some((m) => m.text === 'תשובה מהמנוי'))
  assert.ok(calls[0].data.q.includes('קמפיין'))
  assert.match(calls[0].home, /codex-0$/)
  bot.ai = new AI(db, {})
  admin(link, { ADMIN_TOKEN: token })
  assert.equal(bot.ai.enabled, true)
  await bot.receive(msg('נפתח קמפיין מחר'), s)
  await bot.receive(msg('קיווי מה פספסתי?'), s)
  assert.ok(calls.some((c) => c.data.lines))
  assert.equal((await post('pause')).status, 200)
  assert.equal(bot.ai.enabled, false)
})
test('subscription failure never falls back to a configured API key', async () => {
  const ai = new AI(new Store(), { AI_KEY: 'test' })
  let requests = 0
  ai.req = async () => {
    requests++
    throw Error('unexpected API')
  }
  ai.route({
    chat: async () => {
      throw Error('disconnected')
    },
  })
  await assert.rejects(ai.chat('test', {}), /disconnected/)
  assert.equal(requests, 0)
  assert.equal(ai.voiceEnabled, false)
})
test('subscription turns queue and discard cancelled work', async () => {
  const p = new Personal('.', 0)
  p.status = async () => ({ connected: true })
  let calls = 0
  p.runTurn = async () => {
    calls++
    await sleep(20)
    return 'ok'
  }
  const result = await Promise.allSettled([
    p.chat('a', {}),
    p.chat('b', {}, () => false),
    p.chat('c', {}),
  ])
  assert.deepEqual(
    result.map((r) => r.status),
    ['fulfilled', 'rejected', 'fulfilled'],
  )
  assert.equal(calls, 2)
})
import { SiteBrain } from '../src/site-brain.js'
import { News, windowFor, parseFeed, formatEdition, fields } from '../src/news.js'
const page = {
  op: 'upsert',
  revision: 1,
  id: 'item-1',
  title: 'חיבור טופס ל־CRM',
  content: 'חיבור ב־Make',
  url: 'https://guides.example.org/form',
  public: true,
  published: true,
  updatedAt: '2026-12-18T11:00:00Z',
}
test('site write key cannot administer the panel, updates feed Hamami and unpublishing prevents replay', async (t) => {
  const { db, link, bot, s, sent } = fixture()
  const token = randomUUID(),
    server = admin(link, { ADMIN_TOKEN: token }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => server.close())
  const post = (path, key, body) =>
    fetch('http://127.0.0.1:' + server.address().port + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
  const hook = '/hooks/site/v1',
    issue = async () =>
      (await (await post('/api/site/key', token, { origin: 'https://guides.example.org' })).json()).key
  const key = await issue()
  assert.equal((await post(hook, token, page)).status, 401)
  assert.equal((await post('/api/stop', key, { enabled: true })).status, 401)
  assert.equal((await (await post(hook, key, page)).json()).applied, true)
  assert.equal((await (await post(hook, key, page)).json()).applied, false)
  assert.equal((await post(hook, key, { ...page, title: 'שונה' })).status, 409)
  await bot.receive(msg('חממי, שלח מדריך לחיבור טופס ל־CRM'), s)
  assert.ok(sent[0].text.includes(page.url))
  const fresh = await issue()
  assert.equal((await post(hook, key, page)).status, 401)
  assert.equal((await post(hook, fresh, { ...page, revision: 2, published: false })).status, 200)
  assert.equal((await (await post(hook, fresh, page)).json()).applied, false)
  assert.equal(bot.site.search('CRM').length, 0)
  assert.equal(
    (await post(hook, fresh, { ...page, revision: 3, url: 'https://other.example.org/' })).status,
    400,
  )
  assert.equal(
    (await post(hook, fresh, { ...page, revision: 4, content: 'ה'.repeat(50000) })).status,
    200,
  )
  assert.equal((await post(hook, fresh, { op: 'delete', revision: 5, id: page.id })).status, 200)
  assert.equal(bot.site.search('CRM').length, 0)
})
test('Israel Saturday cutoff includes summer and winter and excludes Friday', () => {
  for (const iso of ['2026-07-11T19:00Z', '2026-12-26T20:00Z']) {
    const t = Date.parse(iso)
    assert.equal(windowFor(t).due, true)
    assert.equal(windowFor(t - 1).due, false)
    assert.equal(windowFor(t - day).due, false)
    assert.equal(windowFor(t + 3600000).due, false)
    assert.equal(windowFor(t - 600000).prepare, true)
  }
})
const saturday = Date.parse('2026-12-26T20:00:00Z')
const feed =
  '<rss><channel><item><title>Video edit</title><description>Editing by clip</description><link>https://source.example.org/news</link><pubDate>Thu, 24 Dec 2026 10:00:00 GMT</pubDate></item></channel></rss>'
const article = parseFeed(['example', 'https://source.example.org/rss'], feed, saturday)[0]
const output = JSON.stringify([
  { n: 1, headline: 'עריכת קליפ', body: 'מה עושים כשהלקוח מבקש לשנות שוט יחיד?' },
])
test('discovery never publishes on its own or invents a test, fact or link', () => {
  const lead = parseFeed(['וידאו', 'https://news.google.com/', true], feed, saturday)[0]
  assert.equal(lead.state, 'דיווח')
  assert.equal(formatEdition([lead], output), '')
  for (const b of ['בדקנו', 'עולה 9900', 'כבר זמין בישראל', 'https://bad.example/'])
    assert.equal(formatEdition([article], output.replace('מה עושים', b)), '')
  assert.equal(formatEdition([article], output).includes(article.url), true)
  const n = new News(fixture().link)
  n.db.run('INSERT INTO news VALUES(?,?,?)', lead.id, lead.date, JSON.stringify(lead))
  const values = Object.fromEntries(Object.keys(fields).map((k) => [k, article[k] || '']))
  assert.throws(() => n.edit({ id: lead.id, state: 'בדקנו', values }))
  assert.throws(() => n.edit({ id: lead.id, state: 'זמין', values }))
})
test('weekly edition only to opted in group once, including after restart', async () => {
  const { db, bot, link, sent } = fixture()
  db.set('news-scan', { at: saturday - 1000 })
  db.run('CREATE TABLE IF NOT EXISTS news(id TEXT PRIMARY KEY,ts INTEGER,body TEXT)')
  db.run('INSERT INTO news VALUES(?,?,?)', article.id, article.date, JSON.stringify(article))
  const n = new News(link)
  bot.ai.chat = async () => output
  await n.tick(saturday)
  assert.equal(sent.length, 0)
  configure(db, g, { news: true })
  db.set('stop', true)
  await n.tick(saturday)
  db.set('stop', false)
  await n.tick(saturday - 60000)
  assert.equal(sent.length, 0)
  await Promise.all([n.tick(saturday), n.tick(saturday)])
  await new News(link).tick(saturday + 20000)
  assert.equal(sent.length, 1)
  assert.ok(sent[0].text.includes('שבוע טוב'))
})

test('weekly source file is opt-in and omits all unverified stories', async () => {
  const { db, bot, link, sent } = fixture()
  const n = new News(link)
  db.set('news-scan', { at: saturday - 1000 })
  for (const x of [
    article,
    { ...article, id: 'tip', state: 'דיווח', title: 'rumour', proof: 'https://hidden.example.org/' },
  ])
    db.run('INSERT INTO news VALUES(?,?,?)', x.id, x.date, JSON.stringify(x))
  bot.ai.chat = async () => output
  configure(db, g, { news: true, newsIndex: true })
  await n.tick(saturday)
  await new News(link).tick(saturday + 10000)
  assert.equal(sent.length, 2)
  assert.ok(sent[1].document.toString().includes(article.url))
  assert.ok(!sent[1].document.toString().includes('hidden.example'))
})

function quotedReply(text, actor, stanzaId, embedded, group = g) {
  const m = msg('', randomUUID(), actor, group)
  m.message = {
    extendedTextMessage: {
      text,
      contextInfo: {
        participant: '678@lid',
        stanzaId,
        quotedMessage: embedded ? { conversation: embedded } : undefined,
      },
    },
  }
  return m
}
test('Hermes: a different member quotes an old bot clarification after unrelated conversations and restart', async (t) => {
  const { db, bot, s, calls, sent } = fixture()
  const b = '345@lid'
  db.join(g, b, now - day)
  const clarify = 'אתה מתכוון ל-Hermes Agent ושואל אם אני מבוסס עליו?'
  bot.ai.chat = async (_, data) => {
    calls.push(data)
    return calls.length === 1 ? clarify : 'תשובה'
  }
  await bot.receive(quotedReply('אתה עובד על הרמס ?', a, 'intro', 'מה אני יכול לעשות כאן בקבוצה?'), s)
  const old = db.one('SELECT outid FROM turns').outid
  await bot.receive(msg('קיווי מה עם כתיבת תוכן?', randomUUID(), b), s)
  await bot.receive(msg('סתם רעש'), s)
  db.invalidate(g)
  const next = new Bot(db, bot.ai, null, {})
  await next.receive(quotedReply('כן', b, old), s)
  const x = calls.at(-1)
  assert.equal(x.reference, clarify)
  assert.equal(x.thread[0].question, 'אתה עובד על הרמס ?')
  assert.equal(x.thread[0].sameSpeaker, false)
  assert.deepEqual(x.recent, [])
  assert.doesNotMatch(JSON.stringify(x), /כתיבת תוכן|סתם רעש/)
  assert.equal(sent.length, 3)
  const last = db.one('SELECT outid FROM turns WHERE parent=?', old).outid
  await next.receive(quotedReply('תרחיב', a, last), s)
  assert.equal(calls.at(-1).thread.length, 2)
  db.edit(g, old, null)
  assert.equal(db.one('select count(*) n from turns where outid=? or parent=?', last, old).n, 0)
  await next.receive(quotedReply('כן', b, old, clarify), s)
  assert.match(sent.at(-1).text, /ישירות/)
})
test('pre-upgrade quote is used as untrusted text, unrelated context never substituted', async () => {
  const { bot, s, calls, sent } = fixture()
  await bot.receive(msg('קיווי הסבר על תוכן'), s)
  await bot.receive(quotedReply('כן', '321@lid', 'older', 'הכוונה ל-Hermes Agent?'), s)
  assert.equal(calls.at(-1).reference, 'הכוונה ל-Hermes Agent?')
  const m = quotedReply('כן', a, 'foreign', 'hidden')
  m.message.extendedTextMessage.contextInfo.remoteJid = h
  await bot.receive(m, s)
  assert.match(sent.at(-1).text, /ישירות/)
})
test('bare yes only follows an immediate open question to the same speaker', async () => {
  const { bot, s, calls, sent } = fixture()
  bot.ai.chat = async (_, data) => {
    calls.push(data)
    return 'הכוונה ל-Hermes Agent?'
  }
  await bot.receive(msg('קיווי הרמס'), s)
  await bot.receive(msg('כן'), s)
  assert.equal(calls[1].previous, 'הכוונה ל-Hermes Agent?')
  await bot.receive(msg('כן', randomUUID(), '800@lid'), s)
  await bot.receive(msg('כן'), s)
  assert.equal(sent.length, 2)
})
test('multiweek recall respects group, join, long memory switch, deletion and retention', async () => {
  const { bot, db, s, calls } = fixture()
  db.join(g, a, now - 180 * day)
  db.set('groups', { [g]: { start: now - 180 * day } })
  await bot.receive(msg('קיווי תזכור שבדיבוב ראיון בדקנו סנכרון', 'remember'), s)
  db.run('UPDATE notes SET ts=?', now - 90 * day)
  db.insert({ g, id: 'info', actor: a, body: 'דיבוב עם כמה דוברים', ts: now - 8 * day })
  for (let i = 0; i < 220; i++) db.insert({ g, id: String(i), actor: a, body: 'רעש', ts: now - day })
  db.clean()
  await bot.receive(msg('קיווי מה דיברנו על דיבוב?'), s)
  assert.match(calls.at(-1).groupNotes[0].body, /סנכרון/)
  assert.match(calls.at(-1).related[0].body, /דוברים/)
  await bot.receive(msg('קיווי דיבוב', randomUUID(), '999@lid'), s)
  assert.deepEqual(calls.at(-1).groupNotes, [])
  configure(db, g, { longMemory: false })
  await bot.receive(msg('קיווי דיבוב'), s)
  assert.deepEqual(calls.at(-1).groupNotes, [])
  configure(db, g, { longMemory: true })
  db.edit(g, 'remember', null)
  assert.equal(db.one('SELECT COUNT(*) n FROM notes').n, 0)
  await bot.receive(msg('קיווי תזכור את מסקנות הבדיקה'), s)
  db.clean(now + 366 * day)
  assert.equal(db.one('SELECT COUNT(*) n FROM notes').n, 0)
  assert.equal(db.one('SELECT COUNT(*) n FROM turns').n, 0)
})
test('forget and purge cover all stored threads and intentional memories', async () => {
  const { db, bot, s } = fixture()
  await bot.receive(msg('קיווי תזכור שבדקנו תאורה'), s)
  await bot.receive(msg('קיווי איך מצלמים?'), s)
  await bot.receive(msg('קיווי מחק את ההודעות שלי'), s)
  for (const table of ['notes', 'turns']) assert.equal(db.one('SELECT COUNT(*) n FROM ' + table).n, 0)
})

test('same subject after a week is recovered by speaker and not from a different topic', async () => {
  const { db, bot, s, calls } = fixture()
  db.join(g, a, now - 21 * day)
  db.set('groups', { [g]: { start: now - 21 * day } })
  await bot.receive(msg('קיווי האם Hermes Agent תומך בכלים'), s)
  db.run('UPDATE turns SET ts=?', now - 7 * day)
  db.invalidate(g)
  await bot.receive(msg('קיווי תסביר על יצירת תמונות'), s)
  await bot.receive(msg('קיווי איך הרמס מתחבר לדפדפן'), s)
  assert.match(calls.at(-1).thread[0].question, /Hermes Agent/)
  assert.doesNotMatch(JSON.stringify(calls.at(-1)), /תמונות/)
})
test('purge and disabling memory stop recall; deleting one member leaves unrelated threads intact', async () => {
  const { db, bot, s, calls, sent } = fixture()
  await bot.receive(msg('קיווי איך מחליפים צבע'), s)
  const out = db.one('SELECT outid FROM turns').outid
  await bot.receive(msg('קיווי משהו אחר', randomUUID(), '799@lid'), s)
  db.forget(g, '799@lid')
  assert.equal(db.one('SELECT COUNT(*) n FROM turns').n, 1)
  configure(db, g, { memory: false })
  const before = calls.length
  await bot.receive(quotedReply('כן', a, out), s)
  assert.equal(calls.length, before)
  db.purge(g)
  assert.equal(db.one('SELECT COUNT(*) n FROM turns').n, 0)
})

import { ckSite } from '../src/ck.js'
const baseCK = 'https://ai.ckdigital360.co.il'
function ckFixture() {
  const f = fixture(),
    site = new SiteBrain(f.db)
  site.connect(baseCK)
  const calls = [],
    entry = (type, id) => ({
      id,
      type,
      title: 'כותרת ' + id,
      url: baseCK + '/' + type + '/' + id,
      text: '## short\nתקציר ציבורי\n## about\nפרטים',
      score: 8,
    })
  f.bot.site = ckSite(site, 'test', async (name, args) => {
    calls.push([name, args])
    if (name === 'get_item') return entry(args.type, args.id)
    if (name === 'search_site') return { results: [entry(args.type, 'one'), entry(args.type, 'two')] }
    if (name === 'list_items') return { items: [entry(args.type, 'three')] }
  })
  return { ...f, site, requests: calls }
}
test('CK public search and group selection never invent gated guide steps', async () => {
  const { bot, s, sent, calls, requests } = ckFixture()
  await bot.receive(msg('חממי שלח מדריך על מטא'), s)
  assert.equal(requests[0][1].type, 'guide')
  assert.match(sent[0].text, /guide\/two/)
  await bot.receive(msg('2'), s)
  assert.deepEqual(requests[1], ['get_item', { type: 'guide', id: 'two' }])
  assert.match(sent[1].text, /תקציר ציבורי/)
  assert.match(sent[1].text, /הרשמה/)
  assert.equal(calls.length, 0)
})
test('CK lists and skill filters, no private search fields or foreign links', async () => {
  const { bot, site, requests } = ckFixture()
  await bot.site.find('אילו קורסים יש באתר?')
  assert.equal(requests[0][0], 'list_items')
  await bot.site.find('סקיל לבניית דפי נחיתה user@example.com')
  assert.equal(requests[1][1].type, 'skill')
  assert.ok(!requests[1][1].query.includes('@'))
  const ck = ckSite(site, 'key', async () => ({
    type: 'skill',
    id: 'abc',
    title: 'bad',
    url: 'https://example.com',
    text: 'hidden',
  }))
  assert.doesNotMatch((await ck.lookup('', 'skill:abc', {})).text, /hidden|example.com/)
})
test('CK unavailable falls back to a local matching link, deleted results stay deleted', async () => {
  const { site } = ckFixture()
  site.ingest({ ...page, id: 'guide:one', url: baseCK + '/x' })
  const ck = ckSite(site, 'key', async () => {
    throw Error('network')
  })
  assert.match((await ck.lookup('', 'guide:one', {})).text, /הסנכרון האחרון/)
  const removed = ckSite(site, 'key', async () => ({ error: 'not found' }))
  assert.doesNotMatch((await removed.lookup('', 'guide:one', {})).text, /הסנכרון האחרון/)
  site.db.set('site-on', false)
  assert.equal(ck.live(), false)
})

test('subscription pins Sol on thread and turn and rejects a different resolved model', async () => {
  const client = new Personal('.', 0),
    requests = []
  client.rpc = async (method, params) => {
    requests.push([method, params.model])
    if (method === 'thread/start') return { thread: { id: 'test' }, model: params.model }
    if (method === 'turn/start') {
      assert.equal(params.effort, 'high')
      queueMicrotask(() => client.turn.finish('ok'))
    }
  }
  assert.equal(await client.runTurn('test', {}), 'ok')
  assert.deepEqual(requests, [
    ['thread/start', 'gpt-6.1-sol'],
    ['turn/start', 'gpt-6.1-sol'],
  ])
  client.rpc = async () => ({ thread: { id: 'other' }, model: 'other' })
  await assert.rejects(client.runTurn('test', {}), /unexpected subscription model/)
})

function withWeb(f = fixture()) {
  const calls = []
  configure(f.db, g, { web: true, autoWeb: true })
  f.bot.ai = new AI(f.db, {})
  f.bot.ai.route({
    async chat(_, data, active, web) {
      assert.ok(active())
      calls.push({ data, web })
      return web ? 'מקור\nhttps://example.org/docs' : 'מענה רגיל'
    },
  })
  return { ...f, webCalls: calls }
}
test('explicit web takes precedence over guides; auto queries exclude group memory and quoted material', async () => {
  const { bot, s, sent, webCalls, requests } = withWeb(ckFixture())
  await bot.receive(msg('מידע פרטי בשיחה'), s)
  await bot.receive(msg('קיווי תחפש באינטרנט מדריך לכתיבה'), s)
  assert.equal(requests.length, 0)
  await bot.receive(msg('קיווי מה חדש בקלוד?'), s)
  await bot.receive(msg('קיווי כמה עולה מנוי לגוגל?'), s)
  assert.deepEqual(
    webCalls.map((c) => c.data),
    ['מדריך לכתיבה', 'מה חדש בקלוד?', 'כמה עולה מנוי לגוגל?'].map((question) => ({ question })),
  )
  assert.ok(sent.every((x) => x.text.includes('https://example.org')))
  await bot.receive(msg('קיווי מה חדש בקבוצה?'), s)
  await bot.receive(msg('קיווי חפש ברשת user@example.org'), s)
  assert.equal(webCalls.filter((x) => x.web).length, 3)
  assert.match(sent.at(-1).text, /פרטים אישיים/)
})
test('web fallback for empty site and how-to with ambiguous guides, optional Hebrew pick', async () => {
  const { bot, s, sent, webCalls, requests } = withWeb(ckFixture())
  await bot.receive(msg('קיווי איך מוצאים מדריך לטופס CRM?'), s)
  assert.match(sent[0].text, /מהרשת/)
  await bot.receive(msg('השני'), s)
  assert.equal(requests[1][1].id, 'two')
  assert.equal(webCalls.length, 1)
  bot.site = { lookup: async () => ({ miss: true, text: 'ריק' }) }
  await bot.receive(msg('קיווי שלח מדריך על CSS'), s)
  assert.match(sent.at(-1).text, /מהרשת/)
  bot.site = { lookup: async () => ({ text: 'מענה באתר' }) }
  await bot.receive(msg('קיווי שלח מדריך על Wix'), s)
  assert.equal(sent.at(-1).text, 'מענה באתר')
  assert.equal(webCalls.length, 2)
})
test('web controls, no invented search or unsupported citation', async () => {
  const { bot, s, db, sent, webCalls } = withWeb()
  configure(db, g, { autoWeb: false })
  await bot.receive(msg('קיווי מה זה CRM?'), s)
  assert.equal(webCalls[0].web, false)
  bot.ai.route({ chat: async () => 'ללא מקור' })
  await bot.receive(msg('קיווי חפש ברשת CRM'), s)
  assert.match(sent.at(-1).text, /לא הצלחתי לאמת/)
  configure(db, g, { web: false, autoWeb: true })
  await bot.receive(msg('קיווי חפש ברשת CRM'), s)
  assert.match(sent.at(-1).text, /כבויה/)
  const p = new Personal('.', 0)
  p.rpc = async (method, params) => {
    if (method === 'thread/start') {
      assert.equal(params.config.web_search, 'live')
      return { thread: { id: 'test' }, model: params.model }
    }
    if (method === 'turn/start') queueMicrotask(() => p.turn.finish('https://example.org'))
  }
  await assert.rejects(p.runTurn('web', {}, true), /turn failed/)
})

test('catalog resolves a quoted product and a correction against MCP without requesting a link', async () => {
  const { bot, s, sent, db } = fixture()
  const site = new SiteBrain(db)
  site.connect(baseCK)
  const calls = []
  const item = (type, id) => ({
    id,
    type,
    title: type === 'guide' ? 'אוטומציה לאינסטגרם עם Zernio' : id,
    url: baseCK + '/' + type + 's/' + id,
    text: 'public text',
    score: 5,
  })
  bot.site = ckSite(site, 'test', async (name, args) => {
    calls.push([name, args])
    if (name === 'get_item') return item(args.type, args.id)
    return { results: [item('guide', 'zernio-dm'), item('connection', 'zernio')] }
  })
  const correction = 'יש חיבור כזה באתר תסתכל ברשימת ה mcp'
  await bot.receive(
    quotedReply(
      'מה עם zernio?',
      a,
      'old-list',
      '1. LinkedIn Ads + Pages\n' + baseCK + '/connections/linkedin',
    ),
    s,
  )
  const out = db.one('select outid from turns where g=?', g).outid
  await bot.receive(quotedReply(correction, a, out), s)
  await bot.receive(
    quotedReply(correction, a, 'old-reply', 'אין לי כרגע מידע מאומת על *Zernio*. שלח קישור'),
    s,
  )
  await bot.receive(msg('קיווי מה עם zernio?', randomUUID(), '323@lid'), s)
  assert.equal(sent.length, 4)
  for (const m of sent) assert.match(m.text, /connections\/zernio/)
  for (const [, args] of calls.filter(([n]) => n === 'search_site').slice(0, 3)) {
    assert.equal(args.type, 'connection')
    assert.equal(args.query.toLowerCase(), 'zernio')
  }
})
test('missing quoted connection searches only the tool name, never the quoted text', async () => {
  const { bot, s, webCalls, sent } = withWeb(ckFixture())
  await bot.receive(quotedReply('מה עם OtherApp?', a, 'old', 'MCP ' + baseCK + '/connections/secret'), s)
  assert.equal(webCalls.length, 1)
  assert.equal(webCalls[0].data.question, 'חיבור MCP ל־OtherApp')
  assert.doesNotMatch(sent[0].text, /secret|connection\/one/)
})
test('write a prompt, then edit only one detail despite another speaker and a noisy catalog', async () => {
  const { bot, db, s, requests, webCalls } = withWeb(ckFixture())
  await bot.receive(msg('קיווי תכתוב לי פרומפט לתמונת שעון על חול רטוב'), s)
  await bot.receive(msg('קיווי תכתוב לי מודעה לקורס', randomUUID(), '334@lid'), s)
  await bot.receive(msg('קיווי עכשיו תחליף רק את השעון בבושם'), s)
  assert.equal(requests.length, 0)
  const follow = webCalls[2]
  assert.equal(follow.web, false)
  assert.match(follow.data.thread[0].question, /חול רטוב/)
  assert.doesNotMatch(JSON.stringify(follow.data), /קורס/)
  await bot.receive(msg('קיווי שלח פרומפט מהאתר לתמונת מוצר'), s)
  assert.equal(requests[0][1].type, 'prompt')
})
test('a repeated followup is retried once and WhatsApp receives the new answer', async () => {
  const { bot, s, sent } = fixture()
  let n = 0
  bot.ai.chat = async () => (++n < 3 ? 'תשובה קודמת' : '**דוגמה** חדשה')
  await bot.receive(msg('קיווי ספר לי על דיבוב'), s)
  await bot.receive(msg('קיווי תרחיב'), s)
  assert.equal(n, 3)
  assert.equal(sent[1].text, '*דוגמה* חדשה')
})
