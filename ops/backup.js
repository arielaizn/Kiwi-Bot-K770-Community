import { DatabaseSync, backup } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
process.umask(0o077)
let dir = process.env.DATA_DIR || 'data',
  out = dir + '/backups/' + Date.now()
mkdirSync(out, { recursive: true })
for (const name of ['kiwi.sqlite', 'auth.sqlite']) {
  const db = new DatabaseSync(dir + '/' + name, { readOnly: true })
  await backup(db, out + '/' + name)
  db.close()
}
console.log(out)
