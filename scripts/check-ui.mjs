// UI 準則自動檢查：docs/ui-guide.md 第 11 節能用程式判斷的規則
// 用法：npm run check:ui（CI 也會跑，沒過不部署）
// 例外都寫在這支檔案裡、附上原因；不在畫面上加「忽略」註解，避免例外越來越多
import fs from 'node:fs'
import path from 'node:path'

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')), '..')
const SRC = path.join(ROOT, 'src')

// 列印用元件：紙本有自己的版面，可以用粗體、小字、黑色、大圓角
const PRINT = /(Print\.vue|DrugBagLabels\.vue|RegistrationSlip\.vue|ControlledRxSheet\.vue|UdCartSheetDialog\.vue|WristbandDialog\.vue|IpdInterimReceipt\.vue)$/
// 臨床編碼色：急診檢傷 TTAS 五級、採血管蓋顏色、圖表資料系列（UBarChart、ULineChart、抗生素時間軸、麻醉紀錄的生命徵象圖、品管 Levey-Jennings 圖）（準則 3.5）
const CLINICAL_COLOR = /(pages[\\/]er[\\/]ErPage\.vue|services[\\/]specimen-rules\.ts|ui[\\/]UBarChart\.vue|ui[\\/]ULineChart\.vue|AbxTimeline\.vue|surgery[\\/]AnesRecordPanel\.vue|lab[\\/]components[\\/]QcPanel\.vue)$/
// 標籤色票（準則 3.3）：blue／violet／cyan 只能透過 UBadge 的 tone 使用；
// 叫號螢幕的「優先」大字標和 UBadge purple 同義，字太大不能用 UBadge
const STATE_TONES = /(ui[\\/]UBadge\.vue|queue[\\/]QueueDisplayPage\.vue)$/
// 叫號螢幕：遠距離看的大字板（準則 4.1、5.1）
const DISPLAY = /(pages[\\/]queue[\\/]QueueDisplayPage\.vue|pages[\\/]LoginPage\.vue)$/
// 會隨容器寬度縮放的 SVG（viewBox 固定、寬度 w-full）：寫的 px 是 SVG 單位、畫面上會放大，不套最小字級
const SCALED_SVG = /(surgery[\\/]AnesRecordPanel\.vue)$/

const COLORS = 'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose|brand'
const ALLOWED = new Set(['slate', 'brand', 'red', 'amber', 'emerald', 'sky', 'indigo'])
const STATE_ONLY = new Set(['blue', 'violet', 'cyan'])
const NOTICE_TONES = new Set(['amber', 'red', 'sky', 'emerald', 'indigo', 'slate'])

const B = '(?<![\\w-])' // token 前面不是字母或 -（避免 box-shadow、text-shadow 這類 CSS 屬性名）
const RULES = [
  { id: '陰影', re: new RegExp(`${B}(?:[a-z-]+:)*shadow(?:-[a-z0-9]+)?(?![\\w-])`, 'g'), why: 'flat design 不用陰影（準則 2）' },
  { id: '漸層', re: new RegExp(`${B}(?:bg-gradient-[a-z-]+|(?:from|via|to)-(?:${COLORS}|white|black)(?:-\\d+)?)(?![\\w-])`, 'g'), why: '不用漸層（準則 2）' },
  { id: '模糊', re: new RegExp(`(?<![\\w@.-])(?:[a-z-]+:)*(?:backdrop-)?blur(?:-[a-z0-9]+)?(?![\\w-])`, 'g'), why: '不用模糊（準則 2）' },
  { id: '透明度色', re: new RegExp(`${B}(?:[a-z-]+:)*(?:bg|text|border|ring|divide|outline|fill|stroke|placeholder)-(?:(?:${COLORS})-\\d+|white|black)\\/\\d+`, 'g'), why: '顏色要實心（準則 2、3.6），遮罩 bg-slate-900/40 除外', allow: (m) => m === 'bg-slate-900/40' },
  { id: '任意色', re: new RegExp(`${B}(?:[a-z-]+:)*(?:bg|text|border|ring|fill|stroke)-\\[#[0-9a-fA-F]+\\]`, 'g'), why: '不用 #hex（準則 3.6）' },
  { id: '大圓角', re: new RegExp(`${B}(?:[a-z-]+:)*rounded(?:-[trblse]{1,2})?-(?:xl|2xl|3xl)(?![\\w-])`, 'g'), why: '圓角只有 rounded／md／lg／full（準則 5.1）', skip: (f) => DISPLAY.test(f) || PRINT.test(f) },
  { id: '粗體', re: new RegExp(`${B}(?:[a-z-]+:)*font-(?:bold|extrabold|black)(?![\\w-])`, 'g'), why: '畫面字重只用 400／500／600（準則 4.2）', skip: (f) => PRINT.test(f) || DISPLAY.test(f) },
  { id: '小字', re: new RegExp(`${B}(?:[a-z-]+:)*text-\\[(?:[0-9]|10)(?:\\.\\d+)?px\\]`, 'g'), why: '畫面不能小於 11px（準則 4.1）', skip: (f) => PRINT.test(f) || SCALED_SVG.test(f) },
]

function walk(d) {
  return fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : /\.(vue|ts|css)$/.test(e.name) ? [path.join(d, e.name)] : []))
}

const out = []
const add = (f, line, id, token, why) => out.push({ f: path.relative(ROOT, f).replace(/\\/g, '/'), line, id, token, why })

for (const f of walk(SRC)) {
  const text = fs.readFileSync(f, 'utf8')
  const lines = text.split('\n')
  lines.forEach((ln, i) => {
    // 註解行不檢查（說明文字裡會提到 shadow、rounded-xl 這些字）
    const t = ln.trim()
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') || t.startsWith('<!--')) return
    for (const r of RULES) {
      if (r.skip?.(f)) continue
      for (const m of ln.matchAll(r.re)) if (!r.allow?.(m[0])) add(f, i + 1, r.id, m[0], r.why)
    }
    // 色系
    for (const m of ln.matchAll(new RegExp(`${B}(?:[a-z-]+:)*(?:bg|text|border|ring|divide|outline|fill|stroke|from|via|to|accent|decoration|placeholder)-(${COLORS})-\\d{2,3}(?![\\w-])`, 'g'))) {
      const c = m[1]
      if (ALLOWED.has(c) || CLINICAL_COLOR.test(f)) continue
      if (STATE_ONLY.has(c) && STATE_TONES.test(f)) continue
      add(f, i + 1, '色系', m[0], STATE_ONLY.has(c) ? `${c} 只能透過 UBadge 的 tone 使用，其他地方用 3.2 的狀態色（準則 3.3）` : `不在色票上（準則 3.6）`)
    }
    // UNotice 顏色
    for (const m of ln.matchAll(/<UNotice\b[^>]*?\btone="([a-z]+)"/g)) if (!NOTICE_TONES.has(m[1])) add(f, i + 1, '提示框顏色', `tone="${m[1]}"`, 'UNotice 只用 amber／red／sky／emerald／indigo／slate（準則 6）')
    for (const m of ln.matchAll(/<UNotice\b[^>]*?:tone="([^"]+)"/g)) for (const q of m[1].matchAll(/[?:]\s*'([a-z]+)'/g)) if (!NOTICE_TONES.has(q[1])) add(f, i + 1, '提示框顏色', `'${q[1]}'`, 'UNotice 只用 amber／red／sky／emerald／indigo／slate（準則 6）')
    // 手寫實色按鈕
    if (!/[\\/]ui[\\/]/.test(f)) for (const m of ln.matchAll(/<button\b[^>]*class="(?=[^"]*\brounded\b)[^"]*\bbg-(?:brand|red|emerald)-600\b[^"]*"/g)) add(f, i + 1, '手寫按鈕', m[0].slice(0, 60), '實色動作按鈕用 UButton（準則 6）')
  })
}

if (out.length) {
  const by = {}
  for (const o of out) (by[o.id] ??= []).push(o)
  for (const [id, list] of Object.entries(by)) {
    console.log(`\n✘ ${id}（${list.length}）：${list[0].why}`)
    for (const o of (process.env.ALL ? list : list.slice(0, 40))) console.log(`  ${o.f}:${o.line}  ${o.token}`)
    if (!process.env.ALL && list.length > 40) console.log(`  …還有 ${list.length - 40} 處`)
  }
  console.log(`\n共 ${out.length} 處不符合 docs/ui-guide.md`)
  process.exit(1)
}
console.log('✔ UI 準則檢查通過（docs/ui-guide.md）')
