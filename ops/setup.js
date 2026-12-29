import { randomBytes } from 'node:crypto'
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
process.umask(0o077)
mkdirSync('data', { recursive: true })
if (!existsSync('.env')) {
  const raw = readFileSync('.env.example', 'utf8')
  writeFileSync('.env', raw.replace('ADMIN_TOKEN=', 'ADMIN_TOKEN=' + randomBytes(32).toString('hex')), {
    flag: 'wx',
    mode: 0o600,
  })
  console.log('Created private .env')
} else console.log('Existing .env preserved')
