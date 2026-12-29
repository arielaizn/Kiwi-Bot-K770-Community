import { settings } from './settings.js'
import { mkdirSync } from 'node:fs'
import { Store } from './store.js'
import { AI, guides } from './knowledge.js'
import { Bot } from './bot.js'
import { Link } from './connection.js'
import { admin, tick } from './admin.js'
process.umask(0o077)
const dir = process.env.DATA_DIR || './data'
mkdirSync(dir, { recursive: true })
const config = settings(dir, process.env),
  c = config.cfg
const db = new Store(dir + '/kiwi.sqlite'),
  bot = new Bot(db, new AI(db, c), guides(c), c),
  link = new Link(bot, dir + '/auth.sqlite')
const app = admin(link, c, config)
const server = app.listen(Number(c.PORT || 7700), c.BIND || '127.0.0.1', async () => {
  db.clean()
  link.news.tick(Date.now()).catch(() => db.log('', 'news-error'))
  await link.init()
  console.log('Kiwi admin ready')
})
setInterval(() => db.clean(), 3600000)
setInterval(() => tick(link).catch(() => db.log('', 'scheduler-error')), 20000)
for (const sig of ['SIGINT', 'SIGTERM'])
  process.on(sig, () => {
    server.close()
    link.close()
    db.db.close()
    process.exit(0)
  })
