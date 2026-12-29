const $ = (s) => document.querySelector(s),
  screen = $('#screen')
let token = sessionStorage.kiwi || '',
  state = {},
  tab = 0,
  g = '',
  toast,
  last = '',
  polling = false
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (x) => '&#' + x.charCodeAt(0) + ';')
const btn = (id, label, cl = '') => `<button class="${cl}" data-do="${id}">${label}</button>`
const tabs = [
  'חיבור וחשבון',
  'קבוצות',
  'מתגים',
  'ניהול חברים',
  'הפצה',
  'יומן פעילות',
  'הגדרות AI',
  'ChatGPT ווואטסאפ',
  'מוח האתר',
  'News Brain',
]
const statuses = {
  online: 'מחובר',
  idle: 'ממתין לצימוד',
  qr: 'ממתין לסריקה',
  connecting: 'מתחבר',
  code: 'קוד מוכן',
  expired: 'פג תוקף',
  reconnecting: 'מתחבר מחדש',
  disconnected: 'החיבור נותק',
  error: 'שגיאת חיבור',
}
function msg(s) {
  clearTimeout(toast)
  $('output').textContent = s
  $('output').hidden = false
  toast = setTimeout(() => ($('output').hidden = true), 4500)
}
async function logout() {
  await api('logout', {}).catch(() => {})
  sessionStorage.removeItem('kiwi')
  token = ''
  location.reload()
}
async function api(route, data) {
  const res = await fetch('/api/' + route, {
    method: data ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
    body: data ? JSON.stringify(data) : undefined,
  })
  if (res.status === 401) {
    sessionStorage.removeItem('kiwi')
    token = ''
    $('#login').hidden = false
    $('#panel').hidden = true
    $('#stop').hidden = $('#logout').hidden = true
    screen.replaceChildren()
    throw Error('יש להתחבר מחדש')
  }
  if (!res.ok) throw Error('הפעולה נכשלה. בדוק את מצב החיבור וההרשאות.')
  return res.json()
}
function picker(all = false) {
  if (!state.groups[g] && !all) g = Object.keys(state.groups)[0] || ''
  return `<select aria-label="קבוצה" id="group">${all ? '<option value="">ברירות מחדל לכל הקבוצות</option>' : ''}${Object.entries(
    state.groups,
  )
    .map(
      ([id, r]) => `<option value="${esc(id)}" ${g === id ? 'selected' : ''}>${esc(r.subject)}</option>`,
    )
    .join('')}</select>`
}
async function refresh(force = false) {
  if (!token || (polling && !force)) return
  polling = true
  try {
    state = await api('status')
    sessionStorage.kiwi = token
    $('#login').hidden = true
    $('#panel').hidden = $('#stop').hidden = $('#logout').hidden = false
    $('#badge').textContent = state.stop ? 'פעילות מושהית' : statuses[state.status]
    $('#stop').textContent = state.stop ? 'חידוש פעילות' : 'עצירת חירום'
    if (!state.groups[g]) g = ''
    let sign = [state.status, state.qr, state.code, state.stop].join('|')
    if (force || (tab === 0 && last !== sign)) await render()
    last = sign
  } finally {
    polling = false
  }
}
function pair() {
  const online = state.status === 'online'
  return `<section class="hero"><div><h2>${online ? 'קיווי מחובר' : statuses[state.status]}</h2><p>${Object.keys(state.groups).length} קבוצות מוגדרות · ${state.count} הודעות שמורות · ${state.usage} מתוך ${state.quota} קריאות AI היום</p>${online ? btn('go', 'בחירת קבוצות') : ''}</div><img src="/kiwi.png" alt="קיווי"></section>
 ${!online ? `<section id="pair"><h2>מכשירים מקושרים</h2>${state.qr ? `<img id="qr" alt="קוד צימוד" src="${esc(state.qr)}"><p>בוואטסאפ בחר מכשירים מקושרים, קישור מכשיר וסרוק כאן.</p>` : state.code ? `<code>${esc(state.code)}</code><p>במכשירים מקושרים בחר קישור באמצעות מספר טלפון והזן את הקוד בטלפון שלך.</p>` : ['idle', 'expired', 'error'].includes(state.status) ? `<p>בחר סריקה או הזן את המספר של קיווי עם קידומת מדינה, למשל 972501234567</p><div class="actions">${btn('qr', 'הצגת QR')}<input dir="ltr" id="phone" type="tel" placeholder="972…" aria-label="מספר טלפון">${btn('phone', 'קבלת קוד', 'quiet')}</div>` : '<p>ממתין לחיבור. אם החשבון נותק, אפשר לאפס את החיבור המקומי.</p>'}</section>` : ''}
 <section><h2>שירותים מחוברים</h2>${Object.entries({
   ai: 'שפה וקול',
   site: 'אתר המדריכים',
   web: 'חיפוש ברשת',
   agent: 'סוכן טיוטות',
   webhook: 'אירועים חיצוניים',
 })
   .map(([k, v]) => `<div class="row"><span>${v}</span>${state[k] ? 'מוגדר' : 'טרם הוגדר'}</div>`)
   .join('')}<p>ההגדרות מגיעות מקובץ ‎.env בשרת. זמינות בפועל נבדקת בזמן הבקשה.</p></section>
 <section><h2>גשר ערוצים</h2><p>${state.relayReady ? 'הפעל כל כיוון בנפרד. הפעלה תעביר פוסטים בין הערוצים שהוגדרו.' : 'נדרש שירות גישור לערוצים בהגדרות השרת.'}</p>${Object.entries(
   { incoming: 'מטלגרם לערוץ וואטסאפ', outgoing: 'מערוץ וואטסאפ לטלגרם' },
 )
   .map(
     ([k, label]) =>
       `<label class="row"><span>${label}</span><input type="checkbox" data-relay="${k}" ${state.relay[k] ? 'checked' : ''} ${state.relayReady ? '' : 'disabled'}></label>`,
   )
   .join(
     '',
   )}</section><section><h2>ניהול החשבון</h2><div class="actions">${online ? btn('avatar', 'הגדרת תמונת קיווי בחשבון') : ''}${btn('reset', 'איפוס החיבור המקומי', 'warn')}</div></section>`
}
async function render() {
  $('nav').innerHTML = tabs.map((t, i) => btn('tab' + i, t, i === tab ? 'current' : '')).join('')
  screen.innerHTML = '<h1>' + tabs[tab] + '</h1>'
  let view = tab,
    html = ''
  if (tab === 8) html = siteView(await api('site'))
  if (tab === 9) {
    newsData = await api('news')
    html = newsView(newsData)
  }
  if (tab === 0) html = pair()
  if (tab === 1) {
    const list = state.status === 'online' ? await api('groups') : []
    const map = new Map(list.map((x) => [x.id, x.subject]))
    for (let [id, r] of Object.entries(state.groups)) map.set(id, r.subject)
    html =
      '<p>רק קבוצות שהופעלו ייכנסו לזיכרון של קיווי. לפני ההפעלה עדכן את החברים על שמירת השיחות.</p><section>' +
      ([...map]
        .map(
          ([id, name]) =>
            `<div class="row" data-id="${esc(id)}"><span>${esc(name)}<small>${esc(id)}</small></span>${state.groups[id] ? btn('config', 'הגדרות') + btn('disable', 'ניתוק קבוצה', 'quiet') : btn('enable', 'הפעלה')}</div>`,
        )
        .join('') || 'אחרי הצימוד תופיע כאן רשימת הקבוצות של המספר.') +
      '</section>' +
      btn('reload', 'רענון')
  }
  if (tab === 2) {
    const select = picker(true)
    const { sections, values: v, overrides: o } = await api('policy?g=' + encodeURIComponent(g))
    const field = (k, t, type = 'checkbox') =>
      `<label class="row"><span>${t}${g && o.includes(k) ? '<small>הגדרה מקומית</small>' : ''}</span><input data-flag="${k}" type="${type}" ${type === 'checkbox' ? (v[k] ? 'checked' : '') : 'value="' + esc(v[k]) + '"'}></label>`
    html = `<div class="actions">${select}${g ? btn('inherit', 'חזרה לברירות המחדל', 'quiet') : ''}</div><p>כל שינוי נשמר מיד. הגדרה מקומית גוברת על ברירת המחדל. כיבוי שמירה משאיר את ההיסטוריה הקיימת עד למחיקה.</p>
 <div class="grid">${Object.entries(sections)
   .map(
     ([k, list]) =>
       '<article><h2>' +
       k +
       '</h2>' +
       Object.entries(list)
         .map(([key, [title]]) => field(key, title))
         .join('') +
       '</article>',
   )
   .join('')}
 <article><h2>תזמון לפי שעון ישראל</h2>${field('dailyTime', 'שעה לתקציר היומי', 'time') + field('weeklyTime', 'שעה לתקציר השבועי', 'time') + field('weeklyDay', 'יום בשבוע מ־0 (ראשון) עד 6', 'number')}<p>התזמון משפיע על התקצירים בלבד.</p></article>
 <article><h2>עומס וזיכרון</h2>${field('window', 'הודעות בתקציר רגיל (1 עד 2,000)', 'number') + field('rate', 'פניות לחבר בדקה (1 עד 60)', 'number')}${g ? btn('purge', 'מחיקת היסטוריית הקבוצה', 'warn') : ''}</article></div>`
  }
  if (tab === 3) {
    html =
      picker() +
      (g
        ? `<section><h2>בקרת חברים</h2><p>יש להפעיל את המתג המתאים בקבוצה. קיווי זקוק להרשאת מנהל לביצוע פעולות ניהול.</p><div class="actions">${btn('requests', 'בקשות הצטרפות') + btn('members', 'דוח פעילות') + btn('denyList', 'רשימת חסימה', 'quiet')}</div><div id="members"></div></section>`
        : '<p>תחילה חבר קבוצה.</p>')
  }
  if (tab === 4)
    html = `<section><h2>בחירת יעדים</h2><p>ההודעה תישלח רק לקבוצות שבהן הופעל מתג ההפצות.</p>${Object.entries(
      state.groups,
    )
      .map(
        ([id, x]) =>
          `<label class="row"><span>${esc(x.subject)}</span><input type="checkbox" name="to" value="${esc(id)}"></label>`,
      )
      .join(
        '',
      )}<textarea id="copy" maxlength="3500" placeholder="תוכן ההודעה"></textarea>${btn('broadcast', 'תצוגה ואישור שליחה')}</section>`
  if (tab === 7) {
    const x = await api('personal/status', {})
    html = `<section><h2>החשבון האישי שלך</h2>
 <p>אחרי ההתחברות אפשר להפעיל תשובות וסיכומים בוואטסאפ דרך המנוי. שאלות והקשר מהקבוצות הפעילות יישלחו ל־OpenAI וייספרו במכסה שלך. במצב הזה שירותי הקול כבויים.</p>
 <p>מודל המנוי · <b dir="ltr">${esc(x.model)}</b></p>
 <h3>מענה בקבוצות</h3>
 <p class="note">${x.groups ? (x.connected ? 'פעיל דרך המנוי שלך' : 'נדרש חיבור מחדש למנוי') : x.other ? 'פעיל דרך מנוי של מנהל אחר' : x.disabled ? 'מענה המודל כבוי בקבוצות' : x.apiAvailable ? 'פעיל דרך API' : 'ממתין לחיבור'}</p>
 <div class="actions">
 ${x.connected && !x.groups ? btn('personal-groups', 'הפעלת המנוי לקבוצות וואטסאפ') : ''}
 ${x.groups || x.other || (x.apiAvailable && !x.disabled) ? btn('personal-pause', 'כיבוי המענה בקבוצות', 'quiet') : ''}
 ${x.apiAvailable && (x.groups || x.other || x.disabled) ? btn('personal-api', 'מעבר ל־API בתשלום', 'quiet') : ''}
 </div><p>אם מכסת המנוי מסתיימת קיווי עוצר את המענה דרך המודל. אין מעבר אוטומטי ל־API.</p>
 ${
   x.connected
     ? `<p class="note">מחובר ל־ChatGPT · ${esc(x.plan)}</p>
 <label>איזה מידע לצרף? <select id="personalGroup"><option value="">רק השאלה שאכתוב</option>${Object.entries(
   state.groups,
 )
   .map(([id, v]) => `<option value="${esc(id)}">${esc(v.subject)}</option>`)
   .join('')}</select></label>
 <p>בחירת קבוצה תעביר את חלון השיחה המוגדר למנוי האישי שלך. התשובה תופיע כאן בלבד.</p>
 <textarea id="question" maxlength="2500" placeholder="למשל, מה הוחלט ומה דורש טיפול?"></textarea>
 <div class="actions">${btn('personal-ask', 'שאל את קיווי')}${btn('personal-disconnect', 'ניתוק ChatGPT', 'quiet')}</div><pre dir="auto" id="personalAnswer"></pre>`
     : x.challenge
       ? `<p>באתר הרשמי מאשרים את החיבור של Codex. השתמש בקוד הזה רק אם ביקשת להתחבר בעצמך. אין לשתף את הקוד.</p>
 <code dir="ltr">${esc(x.challenge.code)}</code><div class="actions"><a href="${esc(x.challenge.url)}" target="_blank" rel="noopener noreferrer">כניסה מאובטחת ל־OpenAI</a>${btn('reload', 'בדיקת חיבור')}${btn('personal-disconnect', 'ביטול', 'quiet')}</div>`
       : `<p>אפשר להתחבר עם חשבון ChatGPT אישי. במידת הצורך מאפשרים התחברות בקוד מכשיר בהגדרות האבטחה של ChatGPT.</p>${btn('personal-connect', 'התחברות עם ChatGPT')}`
 }
 <p><a href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">בדיקת שימוש בחשבון</a></p></section>`
  }
  if (tab === 6) {
    const v = await api('settings')
    html = `<section><h2>מענה וקול</h2><p>למענה דרך מנוי יש לעבור ללשונית ChatGPT ווואטסאפ. מפתח API הוא אפשרות נפרדת ונשמר בקובץ פרטי בשרת. הוא מועבר לספק שהוגדר ב־AI_BASE. ברירת המחדל היא OpenAI.</p>
 <label class="row">מפתח חדש · ${v.hasKey ? 'קיים מפתח' : 'טרם הוגדר'}<input type="password" autocomplete="new-password" id="key" placeholder="להשאיר ריק כדי לשמור" dir="ltr"></label>
 ${v.hasOverride ? '<label class="row">הסרת המפתח המקומי וחזרה להגדרות השרת<input id="clear" type="checkbox"></label>' : ''}
 <label class="row">מודל שיחה ל־API בלבד<input dir="ltr" id="model" value="${esc(v.model)}"></label>
 <label class="row">מכסת קריאות יומית לכל הבוט<input id="calls" type="number" min="1" max="100000" value="${v.calls}"></label>
 <label class="row">כינוי נוסף במילה אחת<input id="alias" value="${esc(v.alias)}" maxlength="22"></label>
 <p>הנחיות לסגנון התשובות</p><textarea id="style" maxlength="800" placeholder="למשל, כתוב במשפטים קצרים">${esc(v.instruction)}</textarea>
 ${btn('settings', 'שמירת הגדרות')}</section>`
  }
  if (tab === 5) {
    let logs = await api('log'),
      jobs = await api('jobs')
    html =
      btn('reload', 'רענון') +
      '<section><h2>פעולות אחרונות</h2>' +
      logs
        .map((x) => {
          let d = JSON.parse(x.detail)
          return `<div class="row" data-id="${esc(x.g)}" data-actor="${esc(d.actor)}" data-mid="${esc(d.id)}"><span>${esc(x.kind)} · ${esc(state.groups[x.g]?.subject || 'מערכת')}<small>${new Date(x.ts).toLocaleString('he-IL')} ${esc(x.detail)}</small></span>${['review', 'qr-review'].includes(x.kind) ? btn('delete', 'מחיקת הודעה', 'warn') + btn('deny', 'סינון שולח', 'quiet') : ''}</div>`
        })
        .join('') +
      '</section><section><h2>משימות הפצה</h2><pre>' +
      esc(JSON.stringify(jobs, null, 2)) +
      '</pre></section>'
  }
  if (tab === view) screen.innerHTML += html
}
async function action(el) {
  let a = el.dataset.do,
    row = el.closest('.row')?.dataset || {},
    group = row.id || g
  if (a.startsWith('tab') || a === 'config' || a === 'go') {
    tab = a === 'config' ? 2 : a === 'go' ? 1 : Number(a.slice(3))
    if (a === 'config') g = group
    return render()
  }
  if (a.startsWith('brain-')) return brainAction(a.slice(6), el)
  if (a.startsWith('personal-')) {
    const op = a.slice(9)
    if (op === 'ask') {
      const answer = $('#personalAnswer'),
        q = $('#question').value.trim()
      if (!q) return msg('חסרה שאלה')
      answer.textContent = 'קיווי עובד על התשובה…'
      try {
        answer.textContent = (await api('personal/ask', { q, g: $('#personalGroup').value })).text
      } catch {
        answer.textContent = 'לא התקבלה תשובה. בדוק את החיבור, את מכסת המנוי ואת מתגי הקבוצה.'
      }
      return
    }
    if (
      op === 'groups' &&
      !confirm(
        'להשתמש במנוי שלך לתשובות ולסיכומים בכל הקבוצות שהפעלת בהן AI? בחירה זו מחליפה את החיבור הקודם.',
      )
    )
      return
    if (op === 'api' && !confirm('לעבור לחיוב נפרד דרך מפתח API?')) return
    if (op === 'disconnect' && !confirm('לנתק את חיבור ChatGPT האישי?')) return
    await api('personal/' + op, {})
    return render()
  }
  if (a === 'reload') return refresh(true)
  if (a === 'settings') {
    await api('settings', {
      model: $('#model').value.trim(),
      calls: $('#calls').valueAsNumber,
      alias: $('#alias').value.trim(),
      instruction: $('#style').value.trim(),
      key: $('#key').value.trim(),
      clear: $('#clear')?.checked,
    })
  } else if (a === 'qr' || a === 'phone') {
    let phone = a === 'phone' ? $('#phone').value.replace(/[ +()-]/g, '') : ''
    if (a === 'phone' && !/^[1-9]\d{7,14}$/.test(phone))
      throw Error('בדוק את מספר הטלפון עם קידומת המדינה')
    await api('pair', { phone })
  } else if (['requests', 'members', 'denyList'].includes(a)) {
    let rows = a === 'denyList' ? await api('deny') : await api(a, { g })
    $('#members').innerHTML =
      rows
        .map(
          (x) =>
            `<div class="row" data-actor="${esc(x.actor || x.jid || x)}"><span>${esc(x.actor || x.jid || x)}<small>${x.count != null ? x.count + ' הודעות שמורות' : ''}</small></span>${a === 'requests' ? btn('approve', 'קבלה') + btn('reject', 'דחייה', 'warn') : a === 'denyList' ? btn('allow', 'הסרת סינון') : x.role ? 'מנהל' : btn('deny', 'סינון', 'quiet') + btn('remove', 'הרחקה', 'warn')}</div>`,
        )
        .join('') || '<p>אין רשומות להצגה.</p>'
    return
  } else if (a === 'broadcast') {
    const targets = [...document.querySelectorAll('[name=to]:checked')].map((e) => e.value),
      text = $('#copy').value
    if (!text.trim() || !targets.length) throw Error('חסר יעד או תוכן')
    if (
      !confirm(
        'לשלוח עכשיו לקבוצות ' + targets.map((t) => state.groups[t].subject).join(', ') + '?\n\n' + text,
      )
    )
      return
    let out = await api('broadcast', { targets, text, id: crypto.randomUUID(), confirm: true })
    alert(
      'הודעות שקיבלו מזהה שליחה ' +
        out.filter((x) => x.state === 'sent').length +
        ' מתוך ' +
        targets.length,
    )
  } else {
    const q = {
      reset: 'למחוק את פרטי הצימוד המקומיים ולנתק את כל הקבוצות?',
      purge: 'למחוק לצמיתות את היסטוריית הקבוצה?',
      avatar: 'להחליף את תמונת החשבון בוואטסאפ?',
      enable: 'להתחיל לקלוט הודעות בקבוצה הזו?',
      disable: 'להפסיק את הפעילות בקבוצה הזו?',
      inherit: 'למחוק את ההגדרות המקומיות?',
      deny: 'לסנן את השולח בכל קבוצה שבה החסימה פעילה?',
      remove: 'להרחיק את החבר מהקבוצה?',
      delete: 'למחוק את ההודעה בוואטסאפ?',
      approve: 'לקבל את החבר לקבוצה?',
      reject: 'לדחות את בקשת ההצטרפות?',
      allow: 'להסיר את החבר מרשימת הסינון?',
    }
    if (!q[a] || !confirm(q[a] + '\n' + (state.groups[group]?.subject || '') + ' ' + (row.actor || '')))
      return
    await api(a === 'inherit' ? 'policy' : a, {
      g: group,
      actor: row.actor,
      id: row.mid,
      confirm: true,
      reset: a === 'inherit',
    })
    if (a === 'disable') g = ''
  }
  msg('הפעולה הסתיימה')
  await refresh(true)
}
document.onclick = async (e) => {
  let el = e.target.closest('[data-do]')
  if (!el) return
  el.disabled = true
  try {
    await action(el)
  } catch (err) {
    msg(err.message)
  } finally {
    el.disabled = false
  }
}
document.onchange = async (e) => {
  let x = e.target
  if (['topicFilter', 'kindFilter', 'periodFilter'].includes(x.id)) return paintNews()
  try {
    if (x.dataset.relay) {
      if (!confirm('לשנות את הגדרת הגשר?')) {
        x.checked = !x.checked
        return
      }
      await api('relay', { confirm: true, direction: x.dataset.relay, enabled: x.checked })
      await refresh(true)
    } else if (x.id === 'group') {
      g = x.value
      await render()
    } else if (x.dataset.flag) {
      x.disabled = true
      await api('policy', {
        g,
        patch: {
          [x.dataset.flag]:
            x.type === 'checkbox' ? x.checked : x.type === 'number' ? x.valueAsNumber : x.value,
        },
      })
      msg('נשמר')
      await render()
    }
  } catch (err) {
    msg(err.message)
    await render()
  }
}
$('#logout').onclick = logout
$('#stop').onclick = async () => {
  if (state.stop && !confirm('לחדש את פעילות קיווי?')) return
  try {
    await api('stop', { enabled: !state.stop })
    await refresh(true)
  } catch (e) {
    msg(e.message)
  }
}
$('form').onsubmit = async (e) => {
  e.preventDefault()
  const form = e.currentTarget
  const password = form.elements.token.value
  form.reset()
  try {
    let r = await fetch('/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password }),
    })
    if (r.status === 429) throw Error('יותר מדי ניסיונות. נסו שוב בעוד חמש דקות.')
    if (!r.ok) throw Error('סיסמה שגויה')
    token = (await r.json()).token
    await refresh(true)
  } catch (err) {
    msg(err.message)
  }
}
refresh(true).catch((e) => msg(e.message))
setInterval(() => refresh().catch(() => msg('אין חיבור לשרת')), 2500)

setInterval(async () => {
  if (!token || tab !== 7 || !$('#screen code')) return
  try {
    const x = await api('personal/status', {})
    if (tab === 7 && (x.connected || !x.challenge)) await render()
  } catch {}
}, 4500)

let newsData
const fmt = (ts) =>
  ts ? new Date(ts).toLocaleString('he-IL', { timeZone: 'Asia/Jerusalem' }) : 'טרם התקבל עדכון'
function siteView(x) {
  const live = x.ckConfigured
    ? `<section><h2>חיפוש חי באתר של קורן</h2><p>${x.live ? 'פעיל · קיווי מחפש באתר בזמן השאלה ומצרף קישור למקור.' : 'החיפוש החי מושבת.'}</p>
 <div class="actions">${x.live ? btn('brain-overview', 'בדיקת חיבור ותוכן') : ''}${x.active ? btn('brain-live', x.live ? 'מעבר לסנכרון בלבד' : 'הפעלת חיפוש חי', 'quiet') : ''}</div>
 <pre id="catalog"></pre></section>`
    : ''
  return (
    live +
    `<section><h2>חיבור אתר המדריכים</h2>
 <p>מזינים את כתובת האתר הציבורי ומפיקים מפתח עבור השרת של האתר. המפתח מאפשר לעדכן תוכן בלבד. שמרו אותו במנהל הסודות של האתר.</p>
 <label>כתובת האתר<input type="url" dir="ltr" id="origin" placeholder="https://example.com" value="${esc(x.origin || '')}" ${x.origin ? 'readonly' : ''}></label>
 <p dir="ltr">https://kiwi.getsystms.com/hooks/site/v1</p>
 <div class="actions">${btn('brain-key', x.origin ? 'החלפת מפתח' : 'הפקת מפתח')}${x.origin ? btn('brain-toggle', x.active ? 'השהיית החיפוש' : 'הפעלת החיפוש', 'quiet') + btn('brain-revoke', 'ביטול מפתח', 'warn') + btn('brain-reset', 'ניתוק ומחיקת האינדקס', 'warn') : ''}</div>
 <div id="once"></div></section>
 <section><h2>${x.count} פריטים ציבוריים</h2><p>${fmt(x.last)} · ${x.active ? 'החיפוש פעיל' : 'החיפוש מושבת'}</p>
 <div class="actions"><input id="tryQuery" placeholder="חממי, איך מחברים טופס ל־CRM?">${btn('brain-search', 'בדיקת חיפוש')}</div><pre id="matches"></pre>
 ${x.recent.map((v) => '<p>' + esc(v.title) + ' · גרסה ' + v.rev + '</p>').join('')}${btn('reload', 'רענון', 'quiet')}</section>`
  )
}
function newsView(n) {
  const r = Object.entries(n.scan?.results || {}),
    verified = n.rows.filter((x) => !['דיווח', 'הוסתר'].includes(x.state))
  return `<section><h2>מוצאי שבת · 22:00 · ישראל</h2>
 <p>סריקה כל ארבע שעות. בשבוע הנוכחי נמצאו ${n.rows.length} ידיעות, מהן ${verified.length} מועמדות למהדורה. דיווחים מחכים לאימות.</p>
 <p>קבוצות שסומנו להפצה · ${n.targets.map((g) => esc(state.groups[g]?.subject)).join(', ') || 'אין קבוצות מסומנות'}</p>
 <p>יש להפעיל מענה במודל, שליחה ומהדורת חדשות במתגי הקבוצה. הכנת המהדורה משתמשת במכסת המודל.</p>
 <div class="actions">${btn('tab2', 'מתגי הקבוצות')}${btn('brain-on', n.on ? 'עצירת איסוף והפצה' : 'הפעלת איסוף והפצה', 'quiet')}${btn('brain-collect', n.busy ? 'סריקה בתהליך' : 'סריקה עכשיו', 'quiet')}${btn('reload', 'רענון', 'quiet')}</div>
 <details><summary>סריקה אחרונה · ${fmt(n.scan?.at)} · ${r.filter(([, v]) => !v.error).length} מתוך ${r.length} מקורות</summary>
 ${r.map(([k, v]) => '<p>' + esc(k) + ' · ' + (v.error ? 'הסריקה נכשלה' : v.found + ' נמצאו, ' + v.added + ' נוספו') + '</p>').join('')}</details>
 <details><summary>מה קיווי מחפש?</summary>${n.topics.map(([k, q, v]) => '<p><b>' + esc(k) + '</b> · ' + esc(v) + '<br>' + esc(q.split('|').join(', ')) + '</p>').join('')}</details></section>
 <section><h2>תצוגה מקדימה</h2>${btn('brain-preview', 'הכנת מהדורה בלי לשלוח')}${btn('brain-sample', 'דוגמה משבעת הימים האחרונים', 'quiet')}<pre id="edition">${esc(n.preview?.text || '')}</pre></section>
 <section><h2>יומן החדשות</h2><div class="actions"><select id="periodFilter"><option>השבוע</option><option>ארכיון אחרון</option></select>
 <select id="topicFilter"><option value="">כל התחומים</option>${n.topics.map(([t]) => '<option>' + esc(t) + '</option>').join('')}</select>
 <select id="kindFilter"><option value="">כל המצבים</option>${n.states.map((s) => '<option>' + s + '</option>').join('')}</select></div>
 <input id="newsSearch" placeholder="חיפוש לפי מוצר, חברה או תוכן"><div id="items">${newsItems(n.rows)}</div></section>`
}
function newsItems(rows) {
  return (
    '<p>' +
    rows.length +
    ' תוצאות · עד 60 ראשונות</p>' +
    rows
      .slice(0, 60)
      .map(
        (
          x,
        ) => `<details data-story="${x.id}"><summary><small>${esc(x.topic)} · ${esc(x.state)} · ${fmt(x.date)}</small><b>${esc(x.title)}</b></summary>
 <a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">למקור · ${esc(x.source)}</a>
 <p>לקידום דיווח נדרשים מקור ישיר, חברה, תאריך הכרזה, פירוט השינוי ומה אומת. לזמינות ציינו מועד וקהל. ל״בדקנו״ נדרש תיעוד הניסוי.</p>
 <select data-key="state">${newsData.states.map((t) => '<option ' + (x.state === t ? 'selected' : '') + '>' + t + '</option>').join('')}</select>
 ${Object.entries(newsData.fields)
   .map(
     ([k, t]) =>
       '<label>' +
       t +
       '<textarea data-key="' +
       k +
       '" rows="2" maxlength="2000">' +
       esc(x[k] || '') +
       '</textarea></label>',
   )
   .join('')}
 ${btn('brain-edit', 'שמירת אימות')}</details>`,
      )
      .join('')
  )
}
function paintNews() {
  const query = $('#newsSearch').value.toLowerCase(),
    topic = $('#topicFilter').value,
    kind = $('#kindFilter').value
  $('#items').innerHTML = newsItems(
    ($('#periodFilter').selectedIndex ? newsData.archive : newsData.rows).filter(
      (x) =>
        (!topic || topic === x.topic) &&
        (!kind || kind === x.state) &&
        JSON.stringify(x).toLowerCase().includes(query),
    ),
  )
}
document.addEventListener('input', (e) => {
  if (e.target.id === 'newsSearch') paintNews()
})
async function brainAction(op, el) {
  if (op === 'key') {
    const origin = $('#origin').value.trim()
    if (!origin || !confirm('להפיק מפתח חדש עבור ' + origin + '? המפתח הקודם יפסיק לעבוד מיד.')) return
    const x = await api('site/key', { origin })
    $('#once').innerHTML =
      '<p>המפתח מוצג פעם אחת. העתיקו אותו עכשיו.</p><input dir="ltr" readonly value="' +
      esc(x.key) +
      '">' +
      btn('reload', 'שמרתי את המפתח')
    return
  }
  if (op === 'overview') {
    $('#catalog').textContent = (await api('site/overview', {}))
      .map((x) => x.label + ' · ' + x.count)
      .join('\n')
    return
  }
  if (op === 'live') {
    await api('site/live', { enabled: !(await api('site')).live })
    return refresh(true)
  }
  if (op === 'search') {
    $('#matches').textContent =
      (await api('site/search', { q: $('#tryQuery').value }))
        .map((x) => [x.title, x.url].filter(Boolean).join('\n'))
        .join('\n') || 'אין תוצאות'
    return
  }
  if (['toggle', 'revoke', 'reset'].includes(op)) {
    if (
      op !== 'toggle' &&
      !confirm(
        op === 'reset'
          ? 'למחוק את כל תוכן האתר המסונכרן ולבטל את המפתח?'
          : 'לבטל את המפתח ולעצור את החיפוש?',
      )
    )
      return
    await api('site/' + op, { enabled: !(await api('site')).active, confirm: true })
  } else if (op === 'preview' || op === 'sample') {
    $('#edition').textContent = 'מכין את המהדורה…'
    try {
      $('#edition').textContent =
        (await api('news/preview', { sample: op === 'sample' })).text ||
        'אין השבוע ידיעות מתאימות להפצה.'
    } catch {
      $('#edition').textContent = 'בדקו את חיבור המודל ואת מתג האיסוף.'
    }
    return
  } else if (op === 'edit') {
    const box = el.closest('details'),
      values = Object.fromEntries(
        [...box.querySelectorAll('[data-key]')].map((x) => [x.dataset.key, x.value]),
      )
    await api('news/edit', { id: box.dataset.story, state: values.state, values })
  } else if (op === 'on') await api('news/toggle', { enabled: !newsData.on })
  else if (op === 'collect') await api('news/collect', {})
  await refresh(true)
}
