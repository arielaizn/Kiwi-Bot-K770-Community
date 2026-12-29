// The watch list contains search terms, never evidence of a release.
export const topics = [
  [
    'וידאו',
    'Seedance|Kling|Veo|Runway|Sora|Wan AI|Magi video|Luma AI|Muse Video|Meta video',
    'אורך, איכות תנועה, מצלמה, דיבור, עריכה, הארכה וחיבור שוטים',
    1,
  ],
  [
    'תמונה',
    'GPT Image|Nano Banana|Seedream|Midjourney|FLUX|Firefly|Ideogram|Meta image',
    'ריאליזם, עברית, עקביות, רפרנסים, שכבות, שקיפות ורזולוציה',
    1,
  ],
  [
    'דיבוב',
    'ElevenLabs lip sync|Sync Labs|HeyGen|Synthesia|lip sync',
    'עברית, פרופיל, דוברים, שירה, תנועה, הבעות, זהות והסכמה. Sync נפרדת מ־ElevenLabs',
    1,
  ],
  [
    'קול',
    'ElevenLabs|Cartesia|Gemini TTS|OpenAI voice|speech transcription',
    'עברית, דוברים, מבטא, רגש, השהיה, הפרעות, רעש ומחיר לדקה',
    1,
  ],
  [
    'סוכנים',
    'OpenClaw|MCP|browser agent|computer use|AI agents|multi-agent',
    'ביצוע מוכח, דפדפן, מייל, יומן, מסמכים, הרשאות, אישור אנושי, זיכרון והעברת משימות',
    2,
  ],
  [
    'פיתוח',
    'Claude Code|Codex|Cursor|Lovable|AI coding|v0',
    'אפליקציה פעילה, בדיקות, תיקונים, סקירת קוד, דשבורד, מסד נתונים, סליקה, כניסה ופריסה',
    2,
  ],
  [
    'עסקים ושיווק',
    'WhatsApp Business|Instagram automation|AI marketing|agentic shopping|AI search|AI CRM',
    'מודעות, לידים, שירות, מסמכים, גבייה, חיפוש וקניות. מה נמדד ובאיזו שיטה',
    2,
  ],
  [
    'מוזיקה',
    'Suno|Udio|Lyria|ElevenLabs music|AI sound effects',
    'שירה והגייה בעברית, עריכת קטעים, הפרדת ערוצים, סנכרון וזכויות מסחריות',
    3,
  ],
  [
    'פלטפורמות הפקה',
    'Kolbo AI|Higgsfield|CapCut|Adobe|Canva|fal.ai|Replicate|Kie.ai',
    'להפריד יצרן ממפיץ. מודל, מחיר, רפרנסים, אצווה, API, תורים ויצוא',
    2,
  ],
  [
    'מודלים',
    'OpenAI|ChatGPT|Anthropic|Claude|DeepMind|Gemini|Meta AI|ByteDance|Microsoft AI|Amazon AI|NVIDIA',
    'יכולות, איכות, מהירות, זיכרון, הקשר, קבצים, עברית ומחירים',
    4,
  ],
  [
    'תשתיות ומחקר',
    'open weights|local AI|multimodal|world models|3D AI|robotics|AI chips|AI benchmark',
    'רק תוצאה משמעותית לשימוש, לפרטיות או לעלות. להפריד מדד חברה מבדיקה עצמאית',
    4,
  ],
  [
    'גישה ומדיניות',
    'AI pricing|AI subscription|API deprecation|AI outage|AI copyright|deepfake|AI regulation|AI Israel|AI Hebrew',
    'מחירים, מכסות, API, ישראל, עברית, רישוי, אימון, שמירה, אבטחה, התחזות, תקלות, רכישות ורגולציה',
    2,
  ],
]
export const feeds = [
  ['OpenAI', 'https://openai.com/news/rss.xml'],
  ['Google', 'https://blog.google/technology/ai/rss/'],
  ['DeepMind', 'https://deepmind.google/blog/rss.xml'],
  ['Microsoft', 'https://blogs.microsoft.com/feed/'],
  ['Amazon', 'https://aws.amazon.com/blogs/machine-learning/feed/'],
  ['NVIDIA', 'https://blogs.nvidia.com/feed/'],
  ['Meta', 'https://about.fb.com/news/feed/'],
  ['ElevenLabs', 'https://elevenlabs.io/blog/rss.xml'],
  ['Hugging Face', 'https://huggingface.co/blog/feed.xml'],
  ...[
    'openai/codex',
    'anthropics/claude-code',
    'openclaw/openclaw',
    'google-gemini/gemini-cli',
    'comfyanonymous/ComfyUI',
  ].map((x) => [x, 'https://github.com/' + x + '/releases.atom']),
  ...topics.map(([label, terms]) => [
    label,
    'https://news.google.com/rss/search?hl=en-US&gl=US&ceid=US:en&q=' +
      encodeURIComponent(
        '(' +
          terms
            .split('|')
            .map((v) => '"' + v + '"')
            .join(' OR ') +
          ') when:7d',
      ),
    true,
  ]),
]
