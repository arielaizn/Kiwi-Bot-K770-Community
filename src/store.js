import { DatabaseSync } from 'node:sqlite'
export const day = 86400000
export class Store {
  constructor(path = ':memory:') {
    this.db = new DatabaseSync(path)
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA secure_delete=ON;
 CREATE TABLE IF NOT EXISTS kv(k TEXT PRIMARY KEY,v TEXT);
 CREATE TABLE IF NOT EXISTS msgs(g TEXT,id TEXT,actor TEXT,name TEXT,body TEXT,ts INTEGER,quote TEXT,rev INTEGER DEFAULT 0,PRIMARY KEY(g,id));
 CREATE INDEX IF NOT EXISTS bytime ON msgs(g,ts);
 CREATE TABLE IF NOT EXISTS events(n INTEGER PRIMARY KEY,ts INTEGER,g TEXT,kind TEXT,detail TEXT);
 CREATE TABLE IF NOT EXISTS jobs(id TEXT PRIMARY KEY,g TEXT,state TEXT,ts INTEGER);
 CREATE TABLE IF NOT EXISTS turns(g TEXT,outid TEXT,qid TEXT,actor TEXT,ts INTEGER,q TEXT,answer TEXT,parent TEXT,meta TEXT,PRIMARY KEY(g,outid),UNIQUE(g,qid));
 CREATE INDEX IF NOT EXISTS byspeaker ON turns(g,actor,ts);
 CREATE INDEX IF NOT EXISTS byparent ON turns(g,parent);
 CREATE TABLE IF NOT EXISTS notes(g TEXT,id TEXT,actor TEXT,body TEXT,ts INTEGER,PRIMARY KEY(g,id));
 CREATE INDEX IF NOT EXISTS notetime ON notes(g,ts);
 CREATE TABLE IF NOT EXISTS removed(g TEXT,id TEXT,ts INTEGER,PRIMARY KEY(g,id));
 CREATE TABLE IF NOT EXISTS members(g TEXT,actor TEXT,joined INTEGER,PRIMARY KEY(g,actor));`)
  }
  run(q, ...a) {
    return this.db.prepare(q).run(...a)
  }
  all(q, ...a) {
    return this.db.prepare(q).all(...a)
  }
  one(q, ...a) {
    return this.db.prepare(q).get(...a)
  }
  get(k, d = null) {
    let row = this.one('SELECT v FROM kv WHERE k=?', k)
    return row ? JSON.parse(row.v) : d
  }
  set(k, v) {
    this.run('INSERT OR REPLACE INTO kv VALUES(?,?)', k, JSON.stringify(v))
  }
  del(k) {
    this.run('DELETE FROM kv WHERE k=?', k)
  }
  log(g, kind, data = {}) {
    this.run(
      'INSERT INTO events(ts,g,kind,detail) VALUES(?,?,?,?)',
      Date.now(),
      g,
      kind,
      JSON.stringify(data),
    )
  }
  groups() {
    return this.get('groups', {})
  }
  enabled(g) {
    return Object.hasOwn(this.groups(), g) && !this.get('stop', false)
  }
  join(g, actor, ts) {
    this.run('INSERT OR REPLACE INTO members VALUES(?,?,?)', g, actor, ts)
  }
  since(g, a) {
    return this.one('SELECT joined FROM members WHERE g=? AND actor=?', g, a)?.joined ?? Infinity
  }
  insert(m) {
    return (
      this.run(
        'INSERT OR IGNORE INTO msgs(g,id,actor,name,body,ts,quote) VALUES(?,?,?,?,?,?,?)',
        m.g,
        m.id,
        m.actor,
        m.name || '',
        m.body,
        m.ts,
        m.quote || '',
      ).changes > 0
    )
  }
  history(g, start, end, limit = 200) {
    return this.all(
      'SELECT * FROM msgs WHERE g=? AND ts>=? AND ts<=? ORDER BY ts DESC,rowid DESC LIMIT ?',
      g,
      start,
      end,
      limit,
    ).reverse()
  }
  find(g, id) {
    return this.one('SELECT * FROM msgs WHERE g=? AND id=?', g, id)
  }
  clearThreads(g) {
    this.run('INSERT OR REPLACE INTO removed SELECT g,outid,? FROM turns WHERE g=?', Date.now(), g)
    this.run('DELETE FROM turns WHERE g=?', g)
    this.invalidate(g)
  }
  purge(g) {
    this.run('DELETE FROM msgs WHERE g=?', g)
    this.run('DELETE FROM notes WHERE g=?', g)
    this.clearThreads(g)
  }
  edit(g, id, body) {
    this.run('DELETE FROM notes WHERE g=? AND id=?', g, id)
    this.run('INSERT OR REPLACE INTO removed VALUES(?,?,?)', g, id, Date.now())
    {
      const affected = this.all(
        "WITH RECURSIVE branch(id) AS (SELECT outid FROM turns WHERE g=? AND (qid=? OR outid=? OR EXISTS(SELECT 1 FROM json_each(turns.meta,'$.deps') WHERE value=?)) UNION SELECT t.outid FROM turns t JOIN branch b ON t.parent=b.id WHERE t.g=?) SELECT id FROM branch",
        g,
        id,
        id,
        id,
        g,
      )
      for (const row of affected) {
        this.run('INSERT OR REPLACE INTO removed VALUES(?,?,?)', g, row.id, Date.now())
        this.run('DELETE FROM turns WHERE g=? AND outid=?', g, row.id)
      }
    }
    if (body) this.run('UPDATE msgs SET body=?,rev=rev+1 WHERE g=? AND id=?', body, g, id)
    else this.run('DELETE FROM msgs WHERE g=? AND id=?', g, id)
    this.invalidate(g)
  }
  invalidate(g) {
    this.del('waiting:' + g)
    this.run('DELETE FROM kv WHERE instr(k,?)=1', 'ctx:' + g + ':')
    this.set('rev:' + g, this.get('rev:' + g, 0) + 1)
  }
  forget(g, a) {
    const turns = this.all(
      `WITH RECURSIVE
      owned(id) AS (SELECT id FROM msgs WHERE g=? AND actor=? UNION SELECT id FROM notes WHERE g=? AND actor=?),
      branch(id) AS (SELECT outid FROM turns WHERE g=? AND (actor=? OR EXISTS (SELECT 1 FROM json_each(turns.meta,'$.deps') WHERE value IN owned))
      UNION SELECT t.outid FROM turns t JOIN branch b ON t.parent=b.id WHERE t.g=?) SELECT id FROM branch`,
      g,
      a,
      g,
      a,
      g,
      a,
      g,
    )
    for (const { id } of turns) {
      this.run('INSERT OR REPLACE INTO removed VALUES(?,?,?)', g, id, Date.now())
      this.run('DELETE FROM turns WHERE g=? AND outid=?', g, id)
    }
    this.run('DELETE FROM notes WHERE g=? AND actor=?', g, a)
    this.run('DELETE FROM msgs WHERE g=? AND actor=?', g, a)
    this.invalidate(g)
    this.join(g, a, Date.now())
  }
  claim(g, id) {
    return this.run("INSERT OR IGNORE INTO jobs VALUES(?,?,'started',?)", id, g, Date.now()).changes > 0
  }
  finish(id, state = 'sent') {
    this.run('UPDATE jobs SET state=? WHERE id=?', state, id)
  }
  clean(now = Date.now()) {
    let cutoff = now - 30 * day
    this.run('DELETE FROM turns WHERE ts<?', cutoff)
    this.run('DELETE FROM removed WHERE ts<?', cutoff)
    this.run('DELETE FROM notes WHERE ts<?', now - 365 * day)
    this.run("DELETE FROM kv WHERE k LIKE 'waiting:%' AND json_extract(v,'$.ts')<?", now - 120000)
    this.run('DELETE FROM msgs WHERE ts<?', cutoff)
    this.run('DELETE FROM events WHERE ts<?', now - 90 * day)
    this.run('DELETE FROM jobs WHERE ts<?', cutoff)
    this.run(
      "DELETE FROM kv WHERE (k LIKE 'ctx:%' OR k LIKE 'usage:%') AND json_extract(v,'$.exp')<?",
      now,
    )
  }
}
