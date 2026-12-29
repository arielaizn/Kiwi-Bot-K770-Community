import { Link } from '../src/connection.js'
import { Store } from '../src/store.js'
import { qrText } from '../src/bot.js'
import { setTimeout as sleep } from 'node:timers/promises'
const db = new Store()
const link = new Link({ db }, ':memory:')
await link.init()
try {
  await link.pair()
  for (let i = 0; i < 25 && !link.qr; i++) await sleep(1000)
  if (!link.qr || !(await qrText(Buffer.from(link.qr.split(',')[1], 'base64'))))
    throw Error('No QR ' + link.status)
  console.log('Temporary QR decoded successfully. Nothing stored.')
} finally {
  link.close()
  db.db.close()
}
