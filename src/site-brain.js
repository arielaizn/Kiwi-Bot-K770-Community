import { ckSite } from './ck.js'
import express from 'express'
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { isIP } from 'node:net'
const hash = (s) => createHash('sha256').update(s).digest()
function url(s, origin) {
  const u = new URL(s)
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    !u.hostname.includes('.') ||
    isIP(u.hostname) ||
    u.hostname.endsWith('.local') ||
    u.hostname.endsWith('.internal') ||
    (origin && u.origin !== origin)
  )
    throw Error('origin')
  if (u.searchParams.has('token') || u.searchParams.has('key') || u.searchParams.has('signature'))
    throw Error('private link')
  return u
}
const terms = (s) =>
  [
    ...new Set(
      s
        .toLowerCase()
        .replace(/[\u0591-\u05bd]/g, '')
        .match(/[\p{L}\d+#]+/gu) || [],
    ),
  ]
    .filter(
      (t) =>
        t.length > 1 &&
        !/^(שלח|את|של|מדריך|הסבר|אתר|לי|מה|על|איך|אפשר|מהאתר|יש|אתם|רוצה|תן|תסביר|לגבי|צריך|האם|בבקשה|קיווי|חממי|הזה|זה|עם|או|איזה|להוריד)$/.test(
          t,
        ),
    )
    .slice(0, 18)
export class SiteBrain {
  constructor(db) {
    this.db = db
    db.db.exec(
      'CREATE TABLE IF NOT EXISTS website(id TEXT PRIMARY KEY,rev INTEGER NOT NULL,body TEXT,stamp INTEGER)',
    )
  }
  get origin() {
    return this.db.get('site-origin')
  }
  get assets() {
    return this.origin
  }
  get active() {
    return !!this.origin && !!this.db.get('site-key') && this.db.get('site-on', true)
  }
  connect(s) {
    const origin = url(s).origin
    if (this.origin && this.origin !== origin) throw Error('reset first')
    const key = 'kiwi_' + randomBytes(32).toString('base64url')
    this.db.set('site-origin', origin)
    this.db.set('site-key', hash(key).toString('hex'))
    this.db.set('site-on', true)
    return key
  }
  ingest(x) {
    const { id, revision: rev, op } = x
    if (
      typeof id !== 'string' ||
      !id.trim() ||
      id.length > 160 ||
      !Number.isSafeInteger(rev) ||
      rev < 1 ||
      !['delete', 'upsert'].includes(op)
    )
      throw Error('event')
    let body = null
    if (op === 'upsert' && x.public === true && x.published === true) {
      const str = (s, n) => {
        if (typeof s !== 'string' || s.length > n) throw Error('field')
        return s.trim()
      }
      const title = str(x.title, 300),
        content = str(x.content, 180000)
      if (!title || !content || !Number.isFinite(Date.parse(x.updatedAt))) throw Error('item')
      const canonicalUrl = url(x.url, this.origin).href
      let assets = []
      if (x.file) {
        const name = str(x.file.name, 150)
        const mimeType = {
          zip: 'application/zip',
          md: 'text/markdown',
          pdf: 'application/pdf',
          txt: 'text/plain',
        }[name.split('.').pop()]
        if (
          !mimeType ||
          !/^[-\w.א-ת ]+\.(zip|md|pdf|txt)$/.test(name) ||
          !/^[a-f0-9]{64}$/.test(x.file.sha256)
        )
          throw Error('file')
        assets = [
          {
            id: 'main',
            name,
            mimeType,
            url: url(x.file.url, this.origin).href,
            sha256: x.file.sha256,
            public: true,
          },
        ]
      }
      body = JSON.stringify({
        id,
        version: rev,
        title,
        content,
        description: str(x.description || content.slice(0, 280), 900),
        tool: str(x.tool || '', 150),
        canonicalUrl,
        updatedAt: new Date(x.updatedAt).toISOString(),
        assets,
        public: true,
        published: true,
      })
    }
    const old = this.db.one('SELECT rev,body FROM website WHERE id=?', id)
    if (old && old.rev === rev && old.body !== body) return { conflict: true }
    const applied = this.db.run(
      'INSERT INTO website VALUES(?,?,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,body=excluded.body,stamp=excluded.stamp WHERE excluded.rev>website.rev',
      id,
      rev,
      body,
      Date.now(),
    ).changes
    if (applied) this.db.set('site-change', Date.now())
    return { applied: !!applied, revision: Math.max(rev, old?.rev || 0) }
  }
  item(id) {
    return JSON.parse(this.db.one('SELECT body FROM website WHERE id=?', id)?.body || 'null')
  }
  search(q, strict = false) {
    const keys = terms(q)
    if (!keys.length || !this.active) return []
    const best = []
    for (const row of this.db.db
      .prepare('SELECT body FROM website WHERE body IS NOT NULL ORDER BY stamp DESC')
      .iterate()) {
      const x = JSON.parse(row.body),
        title = (x.title + ' ' + x.tool).toLowerCase(),
        body = (x.description + ' ' + x.content).toLowerCase()
      let score = 0,
        hits = 0
      for (const word of keys) {
        const variants = [word]
        if (/^[בהלומשכ]/.test(word) && word.length > 3) variants.push(word.slice(1))
        const w = variants.some((v) => title.includes(v))
          ? 5
          : variants.some((v) => body.includes(v))
            ? 1
            : 0
        score += w
        if (w) hits++
      }
      if (!score || (strict && (score < 5 || hits < Math.ceil(keys.length / 2)))) continue
      best.push({ id: x.id, title: x.title, score, public: true, published: true })
      best.sort((a, b) => b.score - a.score)
      best.length = Math.min(best.length, 3)
    }
    return best.filter((x) => x.score >= best[0].score * 0.75)
  }
  async call(name, a) {
    if (!this.active) throw Error('disabled')
    if (name === 'search') return { items: this.search(a.query) }
    const x = this.item(a.id || a.itemId)
    if (!x || (a.version && x.version !== a.version)) return {}
    if (name === 'getItem') return { ...x, sections: x.content.match(/[\s\S]{1,1300}/g) }
    if (name === 'resolveAccess') return { allowed: true, scope: 'public', shareMode: 'file' }
    if (name === 'getAsset') return x.assets[0]
  }
}
export function siteReceiver(app, site) {
  app.post(
    '/hooks/site/v1',
    (req, res, next) => {
      const saved = site.db.get('site-key')
      if (
        !saved ||
        !timingSafeEqual(
          hash(req.headers.authorization?.replace(/^Bearer /, '') || ''),
          Buffer.from(saved, 'hex'),
        ) ||
        !req.headers.authorization?.startsWith('Bearer ')
      )
        return res.sendStatus(401)
      next()
    },
    express.json({ limit: '256kb' }),
    (req, res) => {
      const result = site.ingest(req.body)
      res.status(result.conflict ? 409 : 200).json(result)
    },
  )
}
export function siteAdmin(app, site, bot, key) {
  const ck = key ? ckSite(site, key) : null
  const db = site.db,
    legacy = bot.site
  const apply = () => {
    bot.site = site.origin ? (site.active ? (ck?.live() ? ck : site) : null) : legacy
  }
  apply()
  app.get('/api/site', (_, res) =>
    res.json({
      origin: site.origin,
      live: !!ck?.live(),
      ckConfigured: !!ck && site.origin === 'https://ai.ckdigital360.co.il',
      active: site.active,
      count: db.one('SELECT COUNT(*) n FROM website WHERE body IS NOT NULL').n,
      last: db.get('site-change'),
      recent: db.all(
        "SELECT json_extract(body,'$.title') title,rev FROM website WHERE body IS NOT NULL ORDER BY stamp DESC LIMIT 8",
      ),
    }),
  )
  app.post('/api/site/:op', async (req, res) => {
    const { op } = req.params
    if (op === 'overview' && ck?.live()) return res.json(await ck.overview())
    if (op === 'live' && ck) {
      db.set('ck-on', req.body.enabled === true)
      apply()
      return res.json({})
    }
    if (op === 'search')
      return res.json(ck?.live() ? await ck.find(req.body.q) : site.search(req.body.q))
    let key
    if (op === 'key') key = site.connect(req.body.origin)
    else if (op === 'toggle') db.set('site-on', req.body.enabled === true)
    else if (op === 'revoke') {
      db.del('site-key')
      db.set('site-on', false)
    } else if (op === 'reset' && req.body.confirm === true) {
      db.run('DELETE FROM website')
      for (const k of ['site-key', 'site-origin', 'site-change', 'site-on']) db.del(k)
    } else return res.sendStatus(400)
    apply()
    res.json({ key })
  })
}
