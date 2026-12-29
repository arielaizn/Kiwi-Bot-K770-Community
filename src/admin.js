import { SiteBrain, siteReceiver, siteAdmin } from './site-brain.js'
import { newsAdmin } from './news.js'
import { personalRoutes } from './personal.js'
import express from 'express'
import { access } from './access.js'
import { jidNormalizedUser as jid } from 'baileys'
import { sections, policy, configure } from './policy.js'
import { day } from './store.js'
import { recap } from './knowledge.js'
import { member, local } from './bot.js'
export async function digest(link, g, mode, now = Date.now()) {
  const { db, bot } = link,
    f = policy(db, g),
    s = link.online()
  if (!bot.allowed(g) || !f.receive || !f.memory || !f.ai || !bot.ai.enabled || !f[mode]) return
  let rows = db.history(
    g,
    Math.max(db.groups()[g].start, now - day * (mode === 'weekly' ? 7 : 1)),
    now,
    -1,
  )
  if (!rows.length) return
  let id = [g, mode, local(now).slice(0, 10)].join(':')
  if (!db.claim(g, id)) return
  const revision = db.get('rev:' + g, 0)
  const check = () => bot.allowed(g) && revision === db.get('rev:' + g, 0) && policy(db, g)[mode]
  try {
    let text =
      (mode === 'weekly' ? 'השבוע בחממה' : 'היום בחממה') +
      '\n' +
      (await recap(bot.ai, rows)).split('לציטוט כתבו')[0].replace(/\[\d+\]/g, '')
    if (!check()) return db.finish(id, 'cancelled')
    let out = await s.sendMessage(g, { text })
    if (!out?.key?.id) throw Error('receipt')
    db.finish(id)
    db.log(g, mode)
    if (f.voiceDigest && bot.ai.voiceEnabled !== false && check()) {
      let audio = await bot.ai.speech(text)
      if (check()) await s.sendMessage(g, { audio, ptt: true, mimetype: 'audio/ogg; codecs=opus' })
    }
  } catch {
    db.log(g, 'digest-error', { mode })
  }
}
export async function tick(link, now = Date.now()) {
  link.news?.tick(now).catch(() => link.db.log('', 'news-error'))
  if (link.status !== 'online') return
  link.relay?.poll(link.online()).catch(() => link.db.log('', 'relay-error'))
  let d = local(now),
    t = d.slice(11, 16)
  for (let g of Object.keys(link.db.groups())) {
    let f = policy(link.db, g)
    if (f.daily && t === f.dailyTime) await digest(link, g, 'daily', now)
    if (f.weekly && t === f.weeklyTime && new Date(d.slice(0, 10)).getUTCDay() === f.weeklyDay)
      await digest(link, g, 'weekly', now)
  }
}
export function admin(link, c, config) {
  const app = express(),
    { db, bot } = link
  if (!c.ADMIN_TOKEN || c.ADMIN_TOKEN.length < 32) throw Error('Run npm run setup')
  app.disable('x-powered-by')
  app.use((req, res, next) => {
    res.set({
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy':
        "default-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      'Referrer-Policy': 'no-referrer',
    })
    next()
  })
  app.get('/healthz', (_, res) => res.json({ ok: true }))
  app.use(express.static('public'))
  const site = new SiteBrain(db)
  siteReceiver(app, site)
  app.use('/api', express.json({ limit: '32kb' }))
  access(app, c)
  siteAdmin(app, site, bot, c.CK_SITE_MCP_KEY)
  newsAdmin(app, link)
  personalRoutes(app, c.DATA_DIR || './data', db, bot)
  app.get('/api/status', (_, res) =>
    res.json({
      status: link.status,
      qr: link.qr,
      code: link.code,
      stop: db.get('stop', false),
      groups: db.groups(),
      ai: bot.ai.enabled,
      site: !!bot.site,
      web: !!bot.ai.groupClient || !!c.TAVILY_KEY,
      agent: !!c.AGENT_URL,
      relayReady: !!link.relay?.ready,
      relay: db.get('relay', {}),
      webhook: !!c.EVENT_URL,
      count: db.one('SELECT count(*) n FROM msgs').n,
      usage: db.get('usage:' + new Date().toISOString().slice(0, 10))?.count || 0,
      quota: c.DAILY_CALLS || 500,
    }),
  )
  app.get('/api/settings', (_, res) => res.json(config.read()))
  app.get('/api/groups', async (_, res) => {
    let list = await link.online().groupFetchAllParticipating()
    res.json(Object.values(list).map(({ id, subject }) => ({ id, subject })))
  })
  app.get('/api/policy', (req, res) => {
    let g = req.query.g || ''
    res.json({ sections, values: policy(db, g), overrides: Object.keys(db.get('policy:' + g, {})) })
  })
  app.get('/api/log', (_, res) => res.json(db.all('SELECT * FROM events ORDER BY n DESC LIMIT 80')))
  app.get('/api/jobs', (_, res) =>
    res.json(db.all("SELECT * FROM jobs WHERE instr(id,':in:')=0 ORDER BY ts DESC LIMIT 40")),
  )
  app.get('/api/deny', (_, res) => res.json(db.get('deny', [])))
  app.post('/api/:action', async (req, res) => {
    let { g = '', phone, patch, actor, id, text, confirm, targets, enabled } = req.body,
      action = req.params.action
    if (typeof g !== 'string' || (g && !/^\d+(-\d+)?@g\.us$/.test(g))) throw Error('group')
    const requireConfirm = () => {
      if (confirm !== true) throw Error('confirm')
    }
    const active = () => {
      if (!g || !db.enabled(g)) throw Error('inactive')
    }
    const need = (key) => {
      active()
      if (!policy(db, g)[key]) throw Error('feature disabled')
    }
    let result = {}
    switch (action) {
      case 'settings':
        config.update(req.body)
        for (let group of Object.keys(db.groups())) db.invalidate(group)
        break
      case 'relay':
        requireConfirm()
        if (
          !['incoming', 'outgoing'].includes(req.body.direction) ||
          typeof enabled !== 'boolean' ||
          !link.relay?.ready
        )
          throw Error('relay')
        db.set('relay', { ...db.get('relay', {}), [req.body.direction]: enabled })
        break
      case 'pair':
        await link.pair(phone || '')
        break
      case 'reset':
        requireConfirm()
        await link.reset()
        break
      case 'stop':
        if (typeof enabled !== 'boolean') throw Error('invalid')
        db.set('stop', enabled)
        db.set('epoch', db.get('epoch', 0) + 1)
        for (let name of Object.keys(db.groups())) db.invalidate(name)
        break
      case 'policy':
        if (g && !db.groups()[g]) throw Error('unknown group')
        configure(db, g, patch || {}, req.body.reset === true)
        break
      case 'enable': {
        requireConfirm()
        if (!g || db.get('stop')) throw Error('invalid')
        let meta = await link.online().groupMetadata(g),
          now = Math.floor(Date.now() / 1000) * 1000
        if (meta.id !== g || db.get('stop') || db.groups()[g]) throw Error('invalid')
        for (const p of meta.participants)
          for (let a of [p.id, p.lid, p.phoneNumber].filter(Boolean)) db.join(g, jid(a), now)
        db.set('groups', { ...db.groups(), [g]: { subject: meta.subject, start: now } })
        break
      }
      case 'disable': {
        requireConfirm()
        let groups = db.groups()
        delete groups[g]
        db.set('groups', groups)
        db.invalidate(g)
        break
      }
      case 'purge':
        requireConfirm()
        if (!g) throw Error('group')
        db.purge(g)
        break
      case 'avatar':
        requireConfirm()
        if (db.get('stop')) throw Error('stopped')
        await link.online().updateProfilePicture(jid(link.online().user.id), { url: 'public/kiwi.png' })
        break
      case 'deny':
      case 'allow': {
        requireConfirm()
        if (!/^\d+@(lid|s\.whatsapp\.net)$/.test(actor)) throw Error('actor')
        let set = new Set(db.get('deny', []))
        if (action === 'deny') set.add(actor)
        else set.delete(actor)
        db.set('deny', [...set])
        break
      }
      case 'requests':
        need('requests')
        return res.json(await link.online().groupRequestParticipantsList(g))
      case 'approve':
      case 'reject': {
        need('requests')
        requireConfirm()
        let s = link.online()
        if (!(await s.groupRequestParticipantsList(g)).some((x) => x.jid === actor))
          throw Error('absent')
        need('requests')
        result = await s.groupRequestParticipantsUpdate(g, [actor], action)
        if (String(result[0]?.status) !== '200') throw Error('refused')
        break
      }
      case 'members': {
        need('cleanup')
        let m = await link.online().groupMetadata(g)
        let counts = new Map(
          db
            .all('SELECT actor,count(*) n FROM msgs WHERE g=? GROUP BY actor', g)
            .map((x) => [x.actor, x.n]),
        )
        return res.json(
          m.participants.map((p) => ({
            actor: p.id,
            role: p.admin,
            count:
              (counts.get(p.id) || 0) + (p.phoneNumber !== p.id ? counts.get(p.phoneNumber) || 0 : 0),
          })),
        )
      }
      case 'delete':
      case 'remove': {
        requireConfirm()
        need(action)
        let s = link.online(),
          meta = await s.groupMetadata(g),
          p = member(meta, actor)
        if (!p || p.admin || [s.user.id, s.user.lid].filter(Boolean).map(jid).includes(jid(actor)))
          throw Error('protected')
        need(action)
        if (action === 'delete') {
          let row = db.find(g, id)
          if (
            row?.actor !== actor &&
            !db.one(
              "SELECT n FROM events WHERE g=? AND kind IN ('review','qr-review') AND json_extract(detail,'$.id')=? AND json_extract(detail,'$.actor')=?",
              g,
              id,
              actor,
            )
          )
            throw Error('unknown')
          await s.sendMessage(g, { delete: { id, participant: actor, remoteJid: g, fromMe: false } })
          db.edit(g, id, null)
        } else {
          let out = await s.groupParticipantsUpdate(g, [p.id], 'remove')
          if (String(out[0]?.status) !== '200') throw Error('refused')
        }
        break
      }
      case 'broadcast': {
        requireConfirm()
        if (
          typeof text !== 'string' ||
          !text.trim() ||
          text.length > 3500 ||
          !Array.isArray(targets) ||
          !targets.length ||
          targets.length > 30 ||
          !/^[-\w]{10,80}$/.test(id)
        )
          throw Error('invalid')
        let results = []
        for (let target of new Set(targets)) {
          if (!bot.allowed(target) || !policy(db, target).broadcast) throw Error('target')
        }
        for (let target of new Set(targets)) {
          let job = target + ':broadcast:' + id
          if (!bot.allowed(target) || !policy(db, target).broadcast || !db.claim(target, job)) continue
          let state = 'unknown'
          try {
            if ((await link.online().sendMessage(target, { text }))?.key?.id) state = 'sent'
          } catch {}
          db.finish(job, state)
          results.push({ target, state })
          if (targets.length > 1) await new Promise((r) => setTimeout(r, 1800))
        }
        result = results
        break
      }
      default:
        return res.sendStatus(404)
    }
    db.log(g, action, action === 'settings' ? {} : { actor, id })
    res.json(result)
  })
  app.use((e, req, res, next) => {
    db.log('', 'api-error', { route: req.path.slice(0, 60) })
    res.status(400).json({ error: 'הפעולה נכשלה. בדוק את החיבור, המתגים והרשאות הניהול בקבוצה.' })
  })
  return app
}
