import { readFileSync, writeFileSync, renameSync } from 'node:fs'
export function settings(dir, env) {
  const path = dir + '/settings.json'
  let current = {}
  try {
    current = JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    if (e.code !== 'ENOENT') throw e
  }
  const cfg = { ...env, ...current }
  function read() {
    return {
      model: cfg.AI_MODEL || 'gpt-4.1-mini',
      calls: +(cfg.DAILY_CALLS || 500),
      alias: cfg.ALIAS || '',
      instruction: cfg.STYLE || '',
      hasKey: !!cfg.AI_KEY,
      hasOverride: !!current.AI_KEY,
    }
  }
  function update({ model, calls, alias, instruction, key, clear }) {
    if (
      typeof model !== 'string' ||
      !/^[-A-Za-z0-9_.:/]{1,96}$/.test(model) ||
      !Number.isInteger(calls) ||
      calls < 1 ||
      calls > 100000 ||
      typeof alias !== 'string' ||
      !/^([א-תA-Za-z0-9]{2,22})?$/.test(alias) ||
      typeof instruction !== 'string' ||
      instruction.length > 800
    )
      throw Error('invalid')
    const next = { ...current, AI_MODEL: model, DAILY_CALLS: calls, ALIAS: alias, STYLE: instruction }
    if (clear) delete next.AI_KEY
    else if (key) {
      if (typeof key !== 'string' || !/^\S{10,500}$/.test(key)) throw Error('invalid key')
      next.AI_KEY = key
    }
    writeFileSync(path + '.tmp', JSON.stringify(next), { mode: 0o600 })
    renameSync(path + '.tmp', path)
    current = next
    Object.assign(cfg, next, { AI_KEY: next.AI_KEY || env.AI_KEY })
  }
  return { read, update, cfg }
}
