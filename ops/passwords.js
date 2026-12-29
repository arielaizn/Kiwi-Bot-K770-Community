import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { encode } from '../src/access.js'
process.umask(0o077)
const passwords = readFileSync(0, 'utf8').trim().split(/\r?\n/)
if (
  passwords.length !== 2 ||
  new Set(passwords).size !== 2 ||
  passwords.some((p) => p.length < 8 || p.length > 256)
)
  throw Error('Two distinct passwords required')
const hashes = await Promise.all(passwords.map(encode))
const env = readFileSync('.env', 'utf8')
  .replace(/^ADMIN_HASHES=.*$/gm, '')
  .trim()
writeFileSync('.env.new', env + '\nADMIN_HASHES=' + hashes.join(',') + '\n', { mode: 0o600 })
renameSync('.env.new', '.env')
