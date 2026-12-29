import { drafting, revision, whatsapp } from './dialogue.js'
import {
  explicitSearch,
  practical,
  informational,
  topical,
  privateContext,
  publicQuery,
  searchWeb,
} from './web.js'
function selection(q, ctx) {
  const index = [/^(1|ה?ראשו(?:ן|נה))$/, /^(2|ה?שני(?:יה|ה)?)$/, /^(3|ה?שלישי(?:ת)?)$/].findIndex((r) =>
    r.test(q.replace(/[.!?]+$/, '')),
  )
  return ctx.choices?.[index]
}
import {
  currentThread,
  autoFollow,
  remember,
  shortReply,
  noteCommand,
  contextAnswer,
  savedNotes,
  relevant,
} from './memory.js'
import { catalogTopic, wantsCK } from './ck.js'
import { policy } from './policy.js'
import { jidNormalizedUser as jid, normalizeMessageContent, downloadMediaMessage } from 'baileys'
import sharp from 'sharp'
import jsQR from 'jsqr'
import { day } from './store.js'
import { safe, recap, lookup, http } from './knowledge.js'
export const help =
  'היי, אני קיווי של חממת K770. אפשר לשאול אותי ככה\n• קיווי, מה פספסתי?\n• חממי, שלח סקיל לדף נחיתה\n• קיווי, איך מחברים טופס ל־CRM?\n• קיווי, חפש ברשת מה חדש בקלוד\n• קיווי, תציע כותרת למודעה\n\nלשמירת מסקנה בקבוצה עד שנה כתבו ״קיווי תזכור״ ואז את המסקנה.\nלפרטי השמירה כתבו ״קיווי פרטיות״.'
const privacy =
  'בקבוצה פעילה אני שומר הודעות, תשובות ותמלולים עד 30 יום, גם בלי פנייה אליי. מסקנות שנשמרו במפורש בפקודת ״תזכור״ זמינות בקבוצה עד שנה. בקשות וסיכומים עשויים לעבור לספקי AI שהמנהל הגדיר. כשחיפוש ברשת פעיל, השאלה עשויה לעבור לשירות חיפוש חיצוני. אל תכללו בה פרטים אישיים או סודות. כתבו ״קיווי מחק את ההודעות שלי״ למחיקת ההיסטוריה שלי עליכם בקבוצה. עותקים שנשלחו למכשירים אחרים יישארו שם.'
const trigger = /^(?:(?:היי|תגיד|שלום)[ ,]+)?(?:קיווי|קיוי|חממי|kiwi)(?=$|[\s,!?;:.\-])/iu
const summary =
  /פספסתי|מה (?:דיבר|דובר|סגר|נאמר|החלט|היה|קרה|חדש)|תקציר|סכם|סיכום|תסכם|מי שלח|מה כתבו|מי דיבר|על מה דיבר|מה עלה|מה הוחלט|מה הוחמץ|catch up|recap/i
const guide = /מדרי[ךכ]|סקיל|הורד|התקנ|איך מחבר|איך מתקינ|חיבור ל|skill|guide|מהאתר/i
export function parse(m, user = {}) {
  const x = normalizeMessageContent(m.message) || {}
  let node =
    x.extendedTextMessage || x.imageMessage || x.audioMessage || x.videoMessage || x.documentMessage
  let ctx = node?.contextInfo || {},
    who = [user.id, user.lid].filter(Boolean).map(jid)
  let body = (x.conversation || node?.text || node?.caption || '').trim()
  const quoted = ctx.stanzaId || '',
    mention = (ctx.mentionedJid || []).some((a) => who.includes(jid(a))),
    reply = !!ctx.participant && who.includes(jid(ctx.participant))
  let q = (mention ? body.replace(/@\d+\s*/g, '') : body)
    .trim()
    .replace(/[\u0591-\u05c7]/gu, (a) => (a === '־' ? a : ''))
  let named = trigger.test(q),
    called = named || reply || mention
  q = q.replace(trigger, '').replace(/^[ ,:!?.-]+/, '')
  const embedded = ctx.quotedMessage
  const snippet =
    !ctx.remoteJid || ctx.remoteJid === m.key?.remoteJid
      ? safe(
          embedded?.conversation ||
            embedded?.extendedTextMessage?.text ||
            embedded?.imageMessage?.caption ||
            embedded?.videoMessage?.caption,
        ).slice(0, 1800)
      : ''
  return {
    q,
    named,
    reply,
    mention,
    called,
    quoted,
    body,
    snippet,
    audio: x.audioMessage,
    image: x.imageMessage,
  }
}
export function risk(text) {
  return /chat\.whatsapp\.com\/|wa\.me\/|t\.me\/\+|רווח מובטח|תשואה מובטחת|הצטרפו עכשיו/i.test(text)
}
const identity = (p) => [p.id, p.lid, p.phoneNumber].filter(Boolean).map(jid)
export const member = (meta, a) => meta.participants.find((p) => identity(p).includes(jid(a)))
export function local(ts) {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jerusalem',
    dateStyle: 'short',
    timeStyle: 'medium',
  }).format(ts)
}
export function startFor(q, now, rows, actor, quote) {
  let d = local(now),
    date = d.slice(0, 10)
  if (/אתמול/.test(q)) date = local(now - day).slice(0, 10)
  if (/מאז ההודעה שלי/.test(q)) return rows.findLast((x) => x.actor === actor)?.ts ?? Infinity
  if (quote && /מפה|מכאן|מאז ההודעה/.test(q)) return rows.find((x) => x.id === quote)?.ts ?? Infinity
  let h = q.match(/מאז (?:השעה )?(\d{1,2})(?::(\d\d))?/)
  if (h || /היום|אתמול|מהבוקר/.test(q)) {
    const target =
      date + ' ' + (h ? h[1].padStart(2, '0') : /מהבוקר/.test(q) ? '06' : '00') + ':' + (h?.[2] || '00')
    return rows.find((r) => local(r.ts) >= target)?.ts ?? Infinity
  }
  return null
}
export async function media(m, max) {
  const stream = await downloadMediaMessage(m, 'stream', {}, undefined)
  let size = 0,
    chunks = []
  for await (const chunk of stream) {
    size += chunk.length
    if (size > max) throw Error('oversize')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks)
}
export async function qrText(buf) {
  let { data, info } = await sharp(buf, { limitInputPixels: 24000000 })
    .resize(1200, 1200, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return jsQR(new Uint8ClampedArray(data), info.width, info.height)?.data || ''
}
export class Bot {
  constructor(db, ai, site, c) {
    Object.assign(this, { db, ai, site, c })
    this.rates = new Map()
    this.queues = new Map()
  }
  enqueue(m, s) {
    const g = m.key.remoteJid
    if (!this.db.enabled(g) || !policy(this.db, g).receive) return
    const epoch = this.db.get('epoch', 0)
    let op = (this.queues.get(g) || Promise.resolve())
      .then(() => epoch === this.db.get('epoch', 0) && this.receive(m, s))
      .catch(() => this.db.log(g, 'handler-error'))
    this.queues.set(g, op)
    op.finally(() => {
      if (this.queues.get(g) === op) this.queues.delete(g)
    })
    return op
  }
  allowed(g) {
    return this.db.enabled(g) && !this.db.get('paused:' + g) && policy(this.db, g).send
  }
  limit(k, limit) {
    let now = Date.now(),
      times = (this.rates.get(k) || []).filter((t) => now - t < 60000)
    if (times.length >= limit) return true
    this.rates.set(k, [...times, now])
    if (this.rates.size > 5000) this.rates.delete(this.rates.keys().next().value)
    return false
  }
  async answer({ q, g, actor, ts, quoted, ctx, rows, id, start }) {
    const f = policy(this.db, g),
      ai = f.ai ? this.ai : { enabled: false, chat: async () => 'מודל השפה כבוי כרגע.' },
      off = { text: 'האפשרות הזו כבויה כרגע בקבוצה.' }
    if (!q || /^עזרה|^help$/i.test(q)) return { text: help }
    if (q === 'פרטיות') return { text: privacy }
    if (q === 'מחק את ההודעות שלי') {
      this.db.forget(g, actor)
      return { text: 'מחקתי את הודעותיך מהזיכרון שלי בקבוצה זו.' }
    }
    const save = q.match(noteCommand)
    if (save) {
      if (!f.memory || !f.longMemory) return off
      const note = save[1].trim()
      if (note.length < 4 || note.length > 1200 || /\[מספר\]|\[מוסתר\]/.test(note))
        return { text: 'כתבו מסקנה קצרה בלי מספרי טלפון או סודות.' }
      this.db.run('INSERT OR IGNORE INTO notes VALUES(?,?,?,?,?)', g, id, actor, note, ts)
      return {
        text: 'שמרתי את המסקנה לשימוש בקבוצה עד שנה. למחיקה כשחיפוש ברשת פעיל, השאלה עשויה לעבור לשירות חיפוש חיצוני. אל תכללו בה פרטים אישיים או סודות. כתבו ״קיווי מחק את ההודעות שלי״.',
        skipMemory: true,
      }
    }
    const idx = q.match(/^מקור\s*\[?(\d+)/)
    if (idx) {
      if (!f.sources || !f.memory) return off
      let row = rows.find((r) => r.id === ctx.refs?.[Number(idx[1]) - 1])
      return row
        ? { text: local(row.ts) + ' • ' + row.body.slice(0, 360), source: row }
        : { text: 'המקור אינו זמין. אפשר לבקש תקציר חדש.' }
    }
    const choice = selection(q, ctx)
    if (explicitSearch.test(q))
      return f.web && f.ai ? searchWeb(ai, this.c, q.replace(explicitSearch, '').trim()) : off
    const ref = quoted && rows.find((r) => r.id === quoted)
    const compose = drafting(q)
    const editPrevious = revision.test(q) && (ctx.thread?.length || ref)
    if (
      !choice &&
      !q.startsWith('>>') &&
      (compose || editPrevious) &&
      !/מה פספסתי|סיכום (?:של )?(?:השיחה|הקבוצה|הדיון)|מה דיברנו/.test(q)
    ) {
      if (!f.general) return off
      return contextAnswer(
        ai,
        q,
        ctx,
        ref,
        /שדיברנו|שאמרנו|לפי השיחה|לפי הדיון/.test(q) ? rows : [],
        [],
        [],
      )
    }
    const topic =
      !choice &&
      f.guides &&
      this.site?.live?.() &&
      publicQuery(q) &&
      !summary.test(q) &&
      catalogTopic(q, ctx)
    if (topic?.clarify) return { text: 'איזה כלי לחפש ברשימת חיבורי ה־MCP?' }
    const auto =
      f.web &&
      f.autoWeb &&
      f.general &&
      ai.groupClient &&
      !quoted &&
      !choice &&
      publicQuery(q) &&
      !privateContext.test(q)
    if (auto && topical.test(q) && !/באתר|מהאתר/.test(q)) return searchWeb(ai, this.c, q)
    const findGuide = async (query) => {
      let result
      try {
        result = topic
          ? await this.site.lookup(query, null, ai, topic)
          : await lookup(this.site, query, choice, ai, f.files)
      } catch (err) {
        if (!auto) throw err
        result = { offline: true, text: 'החיפוש באתר לא זמין כרגע.' }
      }
      const isolated =
        topic &&
        f.web &&
        f.autoWeb &&
        f.general &&
        ai.groupClient &&
        publicQuery(topic.name) &&
        !privateContext.test(q)
      if (
        (auto || isolated) &&
        query === q &&
        (result.offline ||
          result.miss ||
          result.insufficient ||
          ((practical.test(q) || informational.test(q)) && (result.choices || result.gated)))
      ) {
        const web = await searchWeb(
          ai,
          this.c,
          isolated && (quoted || !q.includes(topic.name))
            ? (topic.type ? 'חיבור MCP ל־' : 'מידע על ') + topic.name
            : q,
        )
        const local = result.miss ? 'לא מצאתי תשובה באתר.' : result.text
        return { ...result, q: query, text: local + '\n\n' + web.text }
      }
      return { ...result, q: query }
    }
    if (topic) return findGuide(q)

    if (shortReply.test(q) && f.general) return contextAnswer(ai, q, ctx, ref, rows, [], [])
    if (/תענה.*(זה|זו)|תסביר את זה/.test(q) && !ref && !ctx.thread?.length)
      return { text: 'אפשר להגיב ישירות להודעה שתרצה שאסביר?' }
    if (ref && /תענה.*(זה|זו)|תסביר את זה/.test(q))
      return f.general ? contextAnswer(ai, q, ctx, ref, rows, [], []) : off
    if (
      choice ||
      (guide.test(q) && !summary.test(q)) ||
      (this.site?.live && wantsCK(q) && (!summary.test(q) || /באתר|מהאתר/.test(q)))
    ) {
      if (!f.guides) return off
      if (!this.site) return findGuide(q)
      let query = choice ? ctx.q : q
      if (
        !choice &&
        ((ctx.thread?.length && /הזה|הזאת|אותו|עליו|שדיבר/.test(q)) ||
          /שדיבר|שהזכיר|ששלח|אתמול|עליו/.test(q)) &&
        ai.enabled
      ) {
        query = await ai.chat(
          'החזר רק שם פריט או מילות חיפוש רלוונטיות לאתר, בלי שמות חברים. אם לא ברור החזר סימן שאלה.',
          {
            q,
            thread: ctx.thread,
            lines: ctx.thread?.length ? [] : rows.slice(-f.window).map((r) => r.body.slice(0, 180)),
          },
        )
        if (query.includes('?')) return { text: 'מה שם הכלי או הסקיל שחיפשת?' }
      }
      return findGuide(query)
    }
    if (
      f.memory &&
      f.summary &&
      f.longMemory &&
      /מה (?:דיברנו|אמרנו|סיכמנו|החלטנו|היה|דובר).*על |מה (?:המסקנות|המסקנה).*מ/.test(q) &&
      !/אתמול|היום|מאז|מפה|מהבוקר/.test(q)
    ) {
      const related = relevant(this.db, g, start, ts, q),
        notes = savedNotes(this.db, g, actor, ts, q)
      if (related.length || notes.length) return contextAnswer(ai, q, ctx, ref, [], related, notes)
    }
    if (summary.test(q) || /מפה|מאז |מכאן/.test(q)) {
      if (!f.memory || !f.summary) return off
      let start = startFor(q, ts, rows, actor, quoted)
      let items = start === null ? rows.slice(-f.window) : rows.filter((r) => r.ts >= start)
      if (/אתמול/.test(q) && !q.includes('מאז'))
        items = items.filter((r) => local(r.ts).slice(0, 10) === local(ts - day).slice(0, 10))
      let text = await recap(ai, items, q)
      if (!f.sources) text = text.split('לציטוט כתבו')[0].replace(/\[\d+\]/g, '')
      if (guide.test(q) && f.guides && ai.enabled && items.length && this.site) {
        try {
          const query = await ai.chat('החזר שם מדריך או סקיל שהוזכר בלבד, או סימן שאלה אם אינו ברור.', {
            q,
            text,
          })
          if (!query.includes('?')) {
            const result = await lookup(this.site, query, null, ai, f.files)
            return {
              ...result,
              q: query,
              text: text + '\n\n' + result.text,
              refs: items.map((x) => x.id),
            }
          }
        } catch {
          text += '\nחיפוש המדריך אינו זמין כרגע.'
        }
      }
      return { text, refs: items.map((x) => x.id) }
    }
    if (q.startsWith('>>') && f.agent && this.c.AGENT_URL && g === this.c.AGENT_GROUP) {
      const r = await (
        await http(this.c.AGENT_URL, {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + this.c.AGENT_TOKEN, 'Content-Type': 'application/json' },
          body: JSON.stringify({ request: q.slice(2), mode: 'draft' }),
        })
      ).json()
      return { text: safe(r.text) }
    }
    if (q.startsWith('>>') || q.startsWith('חפש ברשת ')) return off
    if (!ctx.thread?.length && f.guides && this.site?.search && this.site.search(q, true).length) {
      return findGuide(q)
    }
    if (!f.general) return off
    if (
      auto &&
      (informational.test(q) || practical.test(q)) &&
      !(ctx.thread?.length && /^(?:כמה זה|מה ההבדל|ואיך|ומה|האם זה|איך זה)/.test(q))
    )
      return searchWeb(ai, this.c, q)
    const memory = f.memory && f.longMemory && !ctx.direct
    const extra = memory ? relevant(this.db, g, start, ts, q) : []
    const notes = memory ? savedNotes(this.db, g, actor, ts, q) : []
    return contextAnswer(ai, q, ctx, ref, rows, extra, notes)
  }
  async receive(m, s) {
    const { db, ai } = this,
      k = m.key,
      g = k.remoteJid,
      id = k.id,
      actor = jid(k.participant || ''),
      ts = Number(m.messageTimestamp) * 1000
    const f = policy(db, g)
    if (
      !db.enabled(g) ||
      !f.receive ||
      !actor ||
      !id ||
      k.fromMe ||
      !m.message ||
      ts < Date.now() - 30 * day ||
      !Number.isFinite(ts) ||
      ts < db.groups()[g].start ||
      ts > Date.now() + 60000 ||
      m.message.viewOnceMessage ||
      m.message.viewOnceMessageV2
    )
      return
    let node = normalizeMessageContent(m.message)
    if (node?.protocolMessage) {
      let x = node.protocolMessage
      if (x.type === 0 && x.key?.id) db.edit(g, x.key.id, null)
      return
    }
    let a = parse(m, s.user)
    if (this.c.ALIAS && a.body.split(/[ ,:!?.]+/)[0].toLowerCase() === this.c.ALIAS.toLowerCase()) {
      a.named = true
      a.q = a.body.slice(this.c.ALIAS.length).replace(/^[ ,:!?.]+/, '')
    }
    let key = 'ctx:' + g + ':' + actor,
      ctx = db.get(key, {})
    if (ctx.exp < Date.now()) ctx = {}
    if (db.find(g, id) || !db.claim(g, g + ':in:' + id)) return
    if (db.since(g, actor) === Number.MAX_SAFE_INTEGER) return
    if (!Number.isFinite(db.since(g, actor))) db.join(g, actor, ts)
    if (f.block && db.get('deny', []).includes(actor)) {
      db.log(g, 'blocked', { actor, id })
      return
    }
    const originalRev = db.get('rev:' + g, 0)
    if (a.image && f.qrScan) {
      try {
        if (risk(await qrText(await media(m, 8000000)))) {
          db.log(g, 'qr-review', { actor, id })
          return
        }
      } catch {
        db.log(g, 'qr-unreadable')
      }
    }
    if (f.spam && risk(a.body)) {
      db.log(g, 'review', { actor, id })
      return
    }
    if (!f.memory) ctx = {}
    if (!f.follow) ctx = { refs: ctx.refs }
    const implicit = f.memory && f.follow && f.replies && autoFollow(db, g, actor, a, ts)
    db.del('waiting:' + g)
    let called =
      implicit ||
      (f.names && a.named) ||
      (f.mentions && a.mention) ||
      (f.replies && a.reply) ||
      !!(!a.quoted && Date.now() < ctx.pickUntil && selection(a.q, ctx))
    if (called && !this.allowed(g)) return
    if (called && f.admins && !member(await s.groupMetadata(g), actor)?.admin) return
    if (called && (this.limit(key, f.rate) || Date.now() - ts > 300000)) return
    if (a.audio && called) {
      if (!f.stt || !f.ai) return
      try {
        if (!ai.enabled || ai.voiceEnabled === false || Number(a.audio.seconds) > 180)
          throw Error('audio')
        a.body = await ai.transcribe(await media(m, 9000000))
        a.q = a.body.replace(trigger, '').trim()
      } catch {
        if (this.allowed(g))
          await s.sendMessage(g, { text: 'התמלול לא זמין. אפשר לכתוב את השאלה?' }, { quoted: m })
        return
      }
    }
    if (!db.enabled(g) || originalRev !== db.get('rev:' + g, 0)) return
    if (!a.body && !called) return
    if (!called) {
      if (f.memory)
        db.insert({
          g,
          id,
          ts,
          actor,
          name: safe(m.pushName).slice(0, 48),
          body: safe(a.body),
          quote: a.quoted,
        })
      return
    }

    const rev = db.get('rev:' + g, 0),
      start = Math.max(db.groups()[g].start, db.since(g, actor), Date.now() - 30 * day)
    let rows = f.memory
      ? db.history(g, start, ts, /מאז|מפה|מכאן|מקור|אתמול|היום|מהבוקר/.test(a.q) ? -1 : f.window)
      : []
    if (a.quoted && f.memory && !rows.some((r) => r.id === a.quoted)) {
      const origin = db.find(g, a.quoted)
      if (origin && origin.ts >= start && origin.ts <= ts) rows.unshift(origin)
    }
    if (f.memory && f.follow)
      ctx = currentThread(db, { g, actor, start, ts, a, ctx, search: f.longMemory })
    let reply
    try {
      if (f.reaction) await s.sendMessage(g, { react: { text: '🌱', key: k } }).catch(() => {})
      if (f.typing) await s.sendPresenceUpdate('composing', g).catch(() => {})
      if (!this.allowed(g) || rev !== db.get('rev:' + g, 0)) return
      reply = await this.answer({ q: safe(a.q), g, actor, ts, quoted: a.quoted, rows, ctx, id, start })
    } catch (e) {
      db.log(g, 'answer-error')
      reply = {
        skipMemory: true,
        text:
          e.message === 'quota'
            ? 'מכסת השימוש היומית הסתיימה.'
            : 'לא הצלחתי לקבל תשובה מהשירות כרגע. אפשר לנסות שוב בעוד רגע.',
      }
    } finally {
      if (f.typing) await s.sendPresenceUpdate('paused', g).catch(() => {})
    }
    if (
      !this.allowed(g) ||
      (rev !== db.get('rev:' + g, 0) && a.q !== 'מחק את ההודעות שלי') ||
      !reply.text
    )
      return
    const quoted = reply.source
      ? {
          key: { id: reply.source.id, remoteJid: g, participant: reply.source.actor, fromMe: false },
          message: { conversation: reply.source.body },
        }
      : m
    if (!reply.source && !reply.file && !reply.choices && !/פרומפט|prompt|קוד|markdown/i.test(a.q))
      reply.text = whatsapp(reply.text)
    const receipt = await s.sendMessage(g, { text: reply.text }, { quoted })
    if (!receipt?.key?.id) {
      db.log(g, 'unknown-delivery')
      return
    }
    db.finish(g + ':in:' + id)
    if (db.get('rev:' + g, 0) !== rev || !this.allowed(g)) return
    if (f.memory && f.follow && !reply.skipMemory && !a.q.startsWith('מחק'))
      remember(db, { g, actor, id, ts, receipt, reply, ctx, q: a.q, rows, quoted: a.quoted })
    if (f.files && reply.file && this.allowed(g)) await s.sendMessage(g, reply.file, { quoted: m })
    if (db.get('rev:' + g, 0) !== rev || !this.allowed(g)) return
    if (
      f.tts &&
      f.ai &&
      /בקול|תקריא/.test(a.q) &&
      ai.enabled &&
      ai.voiceEnabled !== false &&
      this.allowed(g)
    ) {
      let audio = await ai.speech(reply.text)
      if (this.allowed(g) && db.get('rev:' + g, 0) === rev && policy(db, g).tts)
        await s.sendMessage(g, { audio, ptt: true, mimetype: 'audio/ogg; codecs=opus' })
    }
    if (db.get('rev:' + g, 0) !== rev || !this.allowed(g)) return
    if (f.webhook && this.c.EVENT_URL)
      http(this.c.EVENT_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + this.c.EVENT_TOKEN },
        body: JSON.stringify({ event: 'answered', group: g, id, ts }),
      }).catch(() => db.log(g, 'webhook-error'))
    if (f.memory && (f.follow || f.sources) && !reply.skipMemory && !a.q.startsWith('מחק'))
      db.set(key, {
        exp: Date.now() + 900000,
        pickUntil: Date.now() + 120000,
        refs: reply.refs || ctx.refs,
        choices: reply.choices,
        text: reply.text,
        q: reply.q || a.q,
      })
  }
}
