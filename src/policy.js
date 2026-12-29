export const sections = {
  שיחות: {
    receive: ['קליטת הודעות', true],
    send: ['שליחת תשובות', true],
    memory: ['שמירת היסטוריה', true],
    names: ['פנייה בשם קיווי או חממי', true],
    mentions: ['מענה לתיוג', true],
    replies: ['מענה בתגובה לקיווי', true],
    longMemory: ['שמירת מסקנות מפורשת עד שנה וחיפוש לפי נושא', true],
    follow: ['המשך שיחה ובחירת תוצאה', true],
    typing: ['מחוון הקלדה', true],
    reaction: ['תגובה בסמל לפנייה', false],
    admins: ['מענה למנהלים בלבד', false],
  },
  'ידע וקול': {
    ai: ['שימוש במודל השפה', true],
    general: ['שאלות כלליות', true],
    summary: ['תקציר לפי בקשה', true],
    sources: ['ציטוט הודעת מקור', true],
    guides: ['חיפוש באתר המדריכים', true],
    files: ['שליחת קובצי סקילים', false],
    web: ['חיפוש ברשת', false],
    autoWeb: ['חיפוש אוטומטי ברשת לשאלות מידע וכשחסרה תשובה באתר', false],
    agent: ['סוכן חיצוני לטיוטות', false],
    stt: ['תמלול הודעות קוליות', false],
    tts: ['הקראת תשובות', false],
  },
  'תזמון והפצה': {
    newsIndex: ['צירוף קובץ מקורות מלא למהדורת חדשות AI', false],
    news: ['מהדורת חדשות AI במוצאי שבת ב־22:00 לפי שעון ישראל', false],
    daily: ['תקציר יומי', false],
    weekly: ['תקציר שבועי', false],
    voiceDigest: ['גרסה קולית לתקצירים', false],
    broadcast: ['הפצות מהפאנל', false],
    webhook: ['אירועים לשירות חיצוני', false],
  },
  'ניהול הקבוצה': {
    spam: ['דיווח על קישורים חשודים', true],
    qrScan: ['בדיקת קוד QR בתמונות', false],
    block: ['סינון רשימת חסימה', false],
    requests: ['דיווח וטיפול בבקשות הצטרפות', false],
    cleanup: ['דוח פעילות חברים', false],
    delete: ['מחיקה ידנית של הודעות', false],
    remove: ['הרחקה ידנית של חברים', false],
  },
}
export const defaults = Object.fromEntries(
  Object.values(sections).flatMap((section) => Object.entries(section).map(([k, v]) => [k, v[1]])),
)
Object.assign(defaults, { dailyTime: '20:30', weeklyTime: '20:30', weeklyDay: 0, rate: 10, window: 200 })
export function valid(patch) {
  for (let [k, v] of Object.entries(patch)) {
    if (!Object.hasOwn(defaults, k) || typeof v !== typeof defaults[k]) throw Error('invalid')
    if (typeof v === 'string' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw Error('invalid')
    if (
      typeof v === 'number' &&
      (!Number.isInteger(v) ||
        v < (k === 'weeklyDay' ? 0 : 1) ||
        v > { weeklyDay: 6, rate: 60, window: 2000 }[k])
    )
      throw Error('invalid')
  }
  return patch
}
export const policy = (db, g) => ({ ...defaults, ...db.get('policy', {}), ...db.get('policy:' + g, {}) })
export function configure(db, g, patch, reset = false) {
  const k = g ? 'policy:' + g : 'policy'
  if (reset) db.del(k)
  else db.set(k, { ...db.get(k, {}), ...valid(patch) })
  for (let id of g ? [g] : Object.keys(db.groups())) db.invalidate(id)
  db.log(g, 'settings', { fields: Object.keys(patch), reset })
}
