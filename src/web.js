import { replyStyle } from './dialogue.js'
import { http, safe } from './knowledge.js'

export const explicitSearch =
  /^(?:(?:אתה יכול|תוכל|אפשר|בבקשה)\s+)?(?:ת?חפש|חיפוש|ת?בדוק|תמצא|ברר|תברר)(?: לי)? (?:ברשת|באינטרנט|בגוגל|באתרי חדשות|בווב)(?:[\s,:-]+|$)/i
export const practical =
  /^(?:איך|כיצד|למה|תסביר איך|תעזור|צריך עזרה)|לא עובד|שגיאה|פתרון|תקלה|איך (?:אפשר|ל|מ)/
export const topical =
  /^מה (?:חדש|קרה|היה) (?!פה|כאן|היום$|אתמול$|בקבוצה|אצלנו|מאז|בשיחה|מהבוקר|השבוע$|בדיון|לאחרונה$)(?:ב|עם |ל|אצל |לגבי |בתחום )/
export const informational =
  /^(?:מה (?:ההבדל|זה|הוא|היא|הם|הן|מחיר|המחיר|העלות|הגרסה|מצב|המצב|שעת|השעה|מזג|הכלי|עדיף|קורה ב)|מהו |מהי |האם |כמה (?:עולה|עולים|זמן|משלמים)|מי (?:הוא|היא|פיתח|יצר|מנכ)|מהם |מהן |מתי |איפה |היכן |איזה |אילו |חדשות |תשווה |תן לי מידע |ספר לי על |מידע על |how |what |when |where |who )|עדכני|כרגע|נכון להיום|לאחרונה|הכי טוב|גרסה חדשה|מחירי|זמין בישראל|latest|pricing/i
export const privateContext =
  /בקבוצה|בקהילה|שדיברנו|שאמרת|ששלח|שכתבת|שסיכמנו|בשיחה|בהודעה|אצלנו|שלי(?:\s|$)|עליי|עליך|אותו|אותה|עליו|עליה|איך עושים את זה|כמה זה|מה איתו|מה איתה|אתה |את עצמך|באתר של קורן בלבד|רק (?:באתר|מהאתר)|בלי (?:חיפוש|רשת|אינטרנט)/
const sensitive =
  /\[מספר\]|\[מוסתר\]|@|https?:\/\/|www\.|סיסמ|מפתח (?:גישה|פרטי|api)|password|token|secret|api.?key\s*[=:]|kiwi_|[a-z\d_-]{32,}|\d(?:[ .()-]*\d){8}/i
export function publicQuery(q) {
  return q.length >= 2 && q.length <= 600 && !sensitive.test(q)
}
export async function searchWeb(ai, c, q) {
  if (!publicQuery(q)) return { text: 'מה לחפש ברשת? כתבו נושא קצר בלי קישורים, פרטים אישיים או סודות.' }
  try {
    let answer
    if (ai.groupClient) {
      answer = await ai.chat(
        replyStyle +
          '\n' +
          'בצע עכשיו חיפוש חי ברשת לפי הנושא הציבורי בלבד. העדף תיעוד רשמי עדכני. ענה ישירות בעברית בקצרה, עם צעדים מעשיים לשאלת ביצוע. אל תייחס תשובה לאתר הקהילה. ציין אי ודאות. צרף בסוף עד שני קישורי HTTPS מלאים לדפים שבדקת, כל קישור בשורה נפרדת בלי Markdown. עד 1800 תווים.',
        { question: q },
        true,
      )
    } else if (c.TAVILY_KEY) {
      const r = await (
        await http('https://api.tavily.com/search', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + c.TAVILY_KEY, 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: q, max_results: 3 }),
        })
      ).json()
      answer = r.results
        .filter((x) => /^https:\/\//.test(x.url))
        .map((x) => safe(x.title) + '\n' + x.url)
        .join('\n')
    }
    if (
      answer &&
      /https:\/\/[\w.-]+\.[a-z]{2,}(?:\/|[\s)]|$)/i.test(answer) &&
      !/https:\/\/\S*\[(מספר|מוסתר)\]/.test(answer)
    )
      return { text: '*מהרשת*\n' + answer }
  } catch (e) {
    if (e.message === 'quota') throw e
  }
  return { text: 'לא הצלחתי לאמת תשובה ברשת כרגע. אפשר לנסות שוב בעוד רגע.', skipMemory: true }
}
