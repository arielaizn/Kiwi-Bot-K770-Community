import { http } from './knowledge.js'
import { media, parse } from './bot.js'
export class Relay {
  constructor(db, c) {
    this.db = db
    this.channel = c.RELAY_CHANNEL
    this.base = c.RELAY_URL?.replace(/\/$/, '')
    this.headers = { authorization: 'Bearer ' + c.RELAY_TOKEN }
    this.ready = !!(this.base && c.RELAY_TOKEN && /^\d+@newsletter$/.test(this.channel))
  }
  active(key) {
    return this.ready && !this.db.get('stop') && this.db.get('relay', {})[key] === true
  }
  async inbound(m) {
    const id = m.key.id
    if (
      !this.active('outgoing') ||
      m.key.fromMe ||
      m.key.remoteJid !== this.channel ||
      !id ||
      !this.db.claim(this.channel, 'relay-in:' + id)
    )
      return
    let a = parse(m),
      body = { wa_id: id, text: a.body }
    for (const type of ['image', 'video', 'document']) {
      let item = m.message?.[type + 'Message']
      if (!item) continue
      let buffer = await media(m, 12000000)
      Object.assign(body, {
        media_b64: buffer.toString('base64'),
        media_type: type,
        mime_type: item.mimetype,
        file_name: item.fileName,
      })
    }
    if (!this.active('outgoing') || (!body.text && !body.media_b64)) return
    await http(this.base + '/inbound', {
      method: 'POST',
      headers: { ...this.headers, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    this.db.finish('relay-in:' + id)
  }
  async poll(s) {
    if (!this.active('incoming') || this.busy) return
    this.busy = true
    try {
      const key = 'cursor:' + this.channel
      let posts = await (
        await http(this.base + '/posts?after=' + encodeURIComponent(this.db.get(key, 0)), {
          headers: this.headers,
        })
      ).json()
      for (let p of posts.slice(0, 5)) {
        if (!this.active('incoming') || !Number.isSafeInteger(p.id) || p.id <= this.db.get(key, 0))
          continue
        const job = 'relay-out:' + p.id
        let content = { text: p.text || '' }
        if (p.media_url) {
          let url = new URL(p.media_url, this.base)
          if (
            url.origin !== new URL(this.base).origin ||
            !['video', 'image', 'document'].includes(p.media_type)
          )
            throw Error('relay asset')
          let res = await http(url, { headers: this.headers }),
            chunks = [],
            size = 0
          for await (let ch of res.body) {
            if ((size += ch.length) > 12000000) throw Error('relay size')
            chunks.push(ch)
          }
          content = {
            [p.media_type]: Buffer.concat(chunks),
            caption: p.text || '',
            ...(p.media_type === 'document'
              ? { fileName: p.file_name || 'file', mimetype: 'application/octet-stream' }
              : {}),
          }
        }
        if (!this.active('incoming')) return
        if (!this.db.claim(this.channel, job)) return
        let r = await s.sendMessage(this.channel, content)
        if (!r?.key?.id) throw Error('receipt')
        this.db.claim(this.channel, 'relay-in:' + r.key.id)
        this.db.finish(job)
        this.db.set(key, p.id)
        await new Promise((r) => setTimeout(r, 2500))
      }
    } finally {
      this.busy = false
    }
  }
}
