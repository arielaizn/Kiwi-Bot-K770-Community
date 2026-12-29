import { policy } from './policy.js'
import { Relay } from './relay.js'
import makeSocket, {
  useSqliteAuthState,
  Browsers,
  DisconnectReason as D,
  jidNormalizedUser as jid,
} from 'baileys'
import QR from 'qrcode'
import pino from 'pino'
import { parse } from './bot.js'
import { safe } from './knowledge.js'
import { rmSync } from 'node:fs'
const logger = pino({ level: 'silent' })
export class Link {
  constructor(bot, path, factory = makeSocket) {
    Object.assign(this, { bot, path, factory, db: bot.db, status: 'idle', generation: 0, tries: 0 })
  }
  async init() {
    this.relay = new Relay(this.db, this.bot.c || {})
    this.auth = await useSqliteAuthState({ dbPath: this.path, driver: 'node:sqlite' })
    if (this.db.get('relink')) this.status = 'disconnected'
    else if (
      this.auth.state.creds.registered ||
      this.auth.state.creds.account ||
      this.auth.state.creds.me?.lid ||
      this.db.get('linked', false)
    )
      await this.open()
  }
  close() {
    this.generation++
    clearTimeout(this.timer)
    clearTimeout(this.timeout)
    this.qr = this.code = null
    this.sock?.end(undefined)
    this.sock = null
    this.status = 'idle'
    this.auth?.close()
    this.auth = null
  }
  async reset() {
    this.close()
    this.db.set('epoch', this.db.get('epoch', 0) + 1)
    this.db.del('linked')
    this.db.del('relink')
    for (let ext of ['', '-shm', '-wal']) rmSync(this.path + ext, { force: true })
    for (let g of Object.keys(this.db.groups())) {
      this.db.invalidate(g)
    }
    this.db.set('groups', {})
    this.db.set('relay', {})
    await this.init()
  }
  online() {
    if (this.status !== 'online') throw Error('offline')
    return this.sock
  }
  async pair(phone) {
    if (!['idle', 'expired', 'error'].includes(this.status) || this.auth.state.creds.registered)
      throw Error('busy')
    if (phone && !/^[1-9]\d{7,14}$/.test(phone)) throw Error('phone')
    this.tries = 0
    this.deadline = Date.now() + 150000
    await this.open(phone)
  }
  async open(phone) {
    const seq = ++this.generation,
      active = () => seq === this.generation
    clearTimeout(this.timer)
    clearTimeout(this.timeout)
    this.qr = this.code = null
    this.status = 'connecting'
    const sock = (this.sock = this.factory({
      auth: this.auth.state,
      logger,
      markOnlineOnConnect: false,
      browser: Browsers.ubuntu('Chrome'),
      syncFullHistory: false,
      shouldSyncHistoryMessage: () => false,
      connectTimeoutMs: 30000,
      defaultQueryTimeoutMs: 30000,
      emitOwnEvents: false,
    }))
    const on = (event, fn) =>
      sock.ev.on(event, (data) => {
        if (active())
          Promise.resolve()
            .then(() => active() && fn(data))
            .catch(() => {
              if (active()) this.db.log('', 'event-error', { event })
            })
      })
    const expire = (status) => {
      if (active()) {
        this.generation++
        this.status = status
        this.qr = this.code = null
        this.sock = null
        sock.end(undefined)
      }
    }
    if (this.deadline && this.deadline <= Date.now()) return expire('expired')
    if (this.deadline > Date.now())
      this.timeout = setTimeout(() => expire('expired'), this.deadline - Date.now())
    let requested = false,
      qrIndex = 0
    on('creds.update', () => this.auth.saveCreds())
    on('connection.update', async ({ qr, connection, lastDisconnect }) => {
      if (connection === 'open') {
        clearTimeout(this.timeout)
        this.deadline = 0
        this.tries = 0
        this.qr = this.code = null
        this.status = 'online'
        await this.auth.saveCreds()
        this.db.set('linked', true)
        this.db.log('', 'online')
        return
      }
      if (connection === 'close') {
        this.qr = this.code = null
        clearTimeout(this.timeout)
        const code = lastDisconnect?.error?.output?.statusCode
        this.db.log('', 'disconnect', { code })
        if (
          [D.loggedOut, D.forbidden, D.connectionReplaced, D.badSession, D.multideviceMismatch].includes(
            code,
          )
        ) {
          this.db.del('linked')
          this.db.set('relink', true)
          this.status = 'disconnected'
          return
        }
        if (this.deadline && Date.now() >= this.deadline) {
          this.status = 'expired'
          return
        }
        this.status = 'reconnecting'
        this.generation++
        let reconnectId = this.generation
        this.timer = setTimeout(
          () => {
            if (this.generation === reconnectId)
              this.open(code === D.restartRequired ? undefined : phone).catch(() => {
                this.status = 'error'
              })
          },
          code === D.restartRequired ? 400 : Math.min(60000, 1500 * 2 ** Math.min(6, this.tries++)),
        )
        return
      }
      if (qr) {
        if (!this.deadline) return expire('disconnected')
        if (phone) {
          if (requested) return
          requested = true
          try {
            let code = await sock.requestPairingCode(phone)
            if (active() && this.status === 'connecting') {
              this.code = code
              this.status = 'code'
            }
          } catch {
            expire('error')
          }
        } else {
          let i = ++qrIndex,
            img = await QR.toDataURL(qr, { width: 360, margin: 4 })
          if (active() && i === qrIndex && ['connecting', 'qr'].includes(this.status)) {
            this.qr = img
            this.status = 'qr'
          }
        }
      }
    })
    on('messages.upsert', ({ messages, type }) => {
      if (type === 'notify')
        for (let m of messages) {
          if (m.key.remoteJid === this.relay.channel)
            this.relay.inbound(m).catch(() => this.db.log('', 'relay-in-error'))
          else this.bot.enqueue(m, sock)
        }
    })
    on('messages.delete', (e) => {
      for (let k of e.keys || []) if (this.db.enabled(k.remoteJid)) this.db.edit(k.remoteJid, k.id, null)
      if (e.all && this.db.enabled(e.jid)) {
        this.db.purge(e.jid)
      }
    })
    on('messages.update', (list) => {
      for (let { key: k, update: u } of list) {
        if (!this.db.enabled(k.remoteJid) || !Object.hasOwn(u, 'message')) continue
        let body =
          u.message && safe(parse({ message: u.message.editedMessage?.message || u.message }).body)
        if (!u.message || body) this.db.edit(k.remoteJid, k.id, body)
      }
    })
    on('group-participants.update', ({ id: g, participants, action }) => {
      if (!this.db.enabled(g)) return
      if (['add', 'remove'].includes(action)) {
        this.db.invalidate(g)
        for (let p of participants)
          for (let a of [p.id || p, p.lid, p.phoneNumber].filter((x) => typeof x === 'string'))
            this.db.join(g, jid(a), action === 'add' ? Date.now() : Number.MAX_SAFE_INTEGER)
        this.db.log(g, 'membership', { action, count: participants.length })
      }
    })
    on('group.join-request', ({ id, participant, action }) => {
      if (this.db.enabled(id) && policy(this.db, id).requests)
        this.db.log(id, 'join-request', { participant, action })
    })
  }
}
