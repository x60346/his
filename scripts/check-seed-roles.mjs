// 示範資料一致性檢查：同一位住院病人身上的示範狀態不能互相矛盾。
// 種子常用「第一位符合條件的病人」挑示範對象，同一人容易同時被好幾段示範挑中，
// 例如「已准出院」又「敗血性休克等加護病房」。這類矛盾 smoke 抓不到（頁面照樣打得開），只有醫護人員看畫面才會發現。
// 這支腳本換模擬時鐘重複建種子（一天中多個時間點 × 多個日期 × 各醫院規模），
// 從資料推出每位住院病人的狀態標籤，再比對互斥的組合。
// 執行：npm run check:seed            （預設：每 30 分鐘、13 個日期、兩種規模）
//       node scripts/check-seed-roles.mjs --step 15 --days 0,1 --scale small
import { createServer } from 'vite'

const arg = (name, def) => {
  const i = process.argv.indexOf(`--${name}`)
  return i > 0 ? process.argv[i + 1] : def
}
const STEP = Number(arg('step', 30))
const DAYS = arg('days', '0,1,2,3,4,5,6,7,8,38,68,96,97').split(',').map(Number)
const SCALES = arg('scale', 'small,large').split(',')

const RealDate = globalThis.Date
let fixed = 0
globalThis.Date = class extends RealDate {
  constructor(...a) {
    if (a.length) super(...a)
    else super(fixed)
  }
  static now() {
    return fixed
  }
}

const server = await createServer({ server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error' })
const { buildSeed } = await server.ssrLoadModule('/src/mock/seed.ts')
const codes = await server.ssrLoadModule('/src/mock/codes.ts')
const examRules = await server.ssrLoadModule('/src/services/exam-rules.ts')

const pad = (n) => String(n).padStart(2, '0')
const fmt = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`
const hoursBetween = (a, b) => (RealDate.parse(b.replace(' ', 'T')) - RealDate.parse(a.replace(' ', 'T'))) / 3_600_000
const timeOf = (x) => x.at ?? x.createdAt ?? x.requestedAt ?? x.calledAt ?? x.startedAt ?? x.writtenAt ?? ''

// 病人身上可能出現的文字，提到這些就是病情嚴重（只看 48 小時內寫的）
const SEVERE = /敗血性休克|休克|插管|急救|譫妄|病危/
const TEXT_SOURCES = ['preAuths', 'pharmCareNotes', 'consults', 'progressNotes', 'nursingNotes', 'icuRequests', 'rrtCalls', 'handovers']

function tagsOf(db, adm, now) {
  const t = new Map() // 標籤 → 證據
  const add = (k, why) => !t.has(k) && t.set(k, why)
  const recent = (at, h) => at && hoursBetween(at, now) <= h && at <= now
  const ds = adm.dischargeSummary
  // 病摘寫「體溫正常 48 小時」這類經過：一般住院不到 3 天就准出院說不通（日間手術、留觀不算）
  if (ds?.signedAt && !adm.day && !adm.obs && adm.admittedAt && hoursBetween(adm.admittedAt, ds.signedAt) < 72) add('住院未滿 3 天', `${adm.admittedAt} 入院`)
  if (ds?.signedAt && ds.signedAt <= now) add('准出院', `病摘 ${ds.signedAt} 簽署（${ds.dischargeType}）`)
  else if (ds && /治癒|改善/.test(ds.dischargeType ?? '')) add('出院病摘草稿', `草稿 ${ds.writtenAt}「${ds.dischargeType}」`)
  if ((adm.deptTransfers ?? []).some((tr) => tr.status === 'pending')) add('轉科申請中', (adm.deptTransfers ?? []).find((tr) => tr.status === 'pending').id)
  for (const tr of adm.deptTransfers ?? [])
    if (tr.status === 'pending' && /穩定/.test(`${tr.reason} ${tr.summary?.course ?? ''}`)) add('轉科說已穩定', `${tr.id}「${tr.reason.slice(0, 30)}」`)
  for (const r of db.icuRequests) if (r.admissionId === adm.id && (r.status === 'pending' || r.status === 'accepted')) add('病情不穩', `${r.id} 等加護病房（${r.category}）`)
  for (const r of db.rrtCalls) if (r.admissionId === adm.id && recent(r.calledAt, 24)) add('病情不穩', `${r.id} 快速反應小組 ${r.calledAt}`)
  for (const c of db.codeBlues) if (c.admissionId === adm.id && recent(c.startedAt, 24)) add('病情不穩', `${c.id} 急救 ${c.startedAt}`)
  const vs = db.vitals.filter((v) => v.admissionId === adm.id && v.at <= now && v.sbp).sort((a, b) => (a.at < b.at ? 1 : -1))[0]
  if (vs && vs.sbp < 90 && recent(vs.at, 12)) add('病情不穩', `最近血壓 ${vs.sbp}/${vs.dbp}（${vs.at}）`)
  const bed = db.beds.find((b) => b.id === adm.bedId)
  if (bed?.ward === codes.icuWard) add('住加護病房', bed.id)
  for (const r of db.restraints) if (r.admissionId === adm.id && !r.endedAt && r.startedAt <= now) add('約束中', `${r.id}（${r.reason}）`)
  const dl = db.deliriumAssessments.filter((d) => d.admissionId === adm.id && d.at <= now).sort((a, b) => (a.at < b.at ? 1 : -1))[0]
  if (dl?.positive && recent(dl.at, 48)) add('譫妄', `${dl.id} ${dl.at}`)
  if (adm.death) add('死亡', '有死亡紀錄')
  for (const p of db.palliativeCases) if (p.admissionId === adm.id && p.status === 'enrolled') add('安寧收案', p.id)
  for (const s of db.surgeries)
    if (s.admissionId === adm.id && ['requested', 'scheduled', 'sent', 'in-progress'].includes(s.status)) add('待手術', `${s.no} ${s.requestedDate}`)
  for (const key of TEXT_SOURCES)
    for (const x of db[key] ?? []) {
      if (x.admissionId !== adm.id || !recent(timeOf(x), 48)) continue
      const m = JSON.stringify(x).match(SEVERE)
      if (m) add('文字寫病情嚴重', `${key} ${x.id ?? ''}「${m[0]}」`)
    }
  return t
}

// 互斥組合：[甲, 乙, 為什麼說不通]
const CONFLICTS = [
  ['准出院', '病情不穩', '准出院卻正在惡化'],
  ['准出院', '住院未滿 3 天', '住院不到 3 天就准出院（病摘寫了好幾天的經過）'],
  ['准出院', '住加護病房', '從加護病房直接准出院'],
  ['准出院', '約束中', '准出院卻還在約束'],
  ['准出院', '譫妄', '准出院卻譫妄'],
  ['准出院', '死亡', '准出院又死亡'],
  ['准出院', '安寧收案', '准出院又安寧收案'],
  ['准出院', '待手術', '准出院還有手術沒做'],
  ['准出院', '文字寫病情嚴重', '准出院但近 48 小時紀錄寫病情嚴重'],
  ['出院病摘草稿', '病情不穩', '病摘寫治癒／改善卻正在惡化'],
  ['出院病摘草稿', '住加護病房', '病摘寫治癒／改善卻在加護病房'],
  ['轉科申請中', '准出院', '轉科申請中又准出院'],
  ['轉科申請中', '出院病摘草稿', '轉科申請中又寫出院病摘'],
  ['轉科說已穩定', '病情不穩', '轉科寫已穩定卻正在惡化'],
  ['轉科說已穩定', '死亡', '轉科寫已穩定又死亡'],
]

// 常理檢查：跟住院狀態無關、但醫護人員一看就知道不對的資料
// （緊急聯絡人稱謂跟關係對不上、小孩的聯絡人是子女、小孩住內科、男性有婦產科診斷……）
const MALE_REL = /父親|兒子|丈夫/
const FEMALE_REL = /母親|女兒|妻子/
function commonSense(db, now) {
  const out = []
  const yr = Number(now.slice(0, 4))
  const age = (p) => yr - Number(p.birthDate.slice(0, 4))
  const dept = (id) => db.departments.find((x) => x.id === id)?.name ?? id
  const P = new Map(db.patients.map((p) => [p.id, p]))
  // 住院中不會同時看門診（入院隔天到出院前一天；急診、還沒來的預約不算）
  for (const a of db.admissions) {
    if (!a.admittedAt) continue
    const end = (a.dischargedAt ?? '9999').slice(0, 10)
    for (const v of db.visits)
      if (v.patientId === a.patientId && !v.er && v.status !== 'cancelled' && v.status !== 'registered' && v.date > a.admittedAt.slice(0, 10) && v.date < end && v.date <= now.slice(0, 10))
        out.push(['住院中看門診', `${P.get(a.patientId)?.name} ${a.diagnosis} ${a.admittedAt}→${a.dischargedAt ?? ''}，門診 ${v.date}`])
  }
  // 依日期會挑不到人的示範：已出院肺炎改口服、Augmentin 蕁麻疹加 Penicillin 過敏（藥師評估、抗生素指標接受率都用到）
  if (!db.adrReports.some((x) => x.id === 'ADR-SEED-2') || !db.abxInterventions.some((x) => x.id === 'ABXI-SEED-HX1')) out.push(['缺示範', '已出院肺炎 Augmentin 蕁麻疹（ADR-SEED-2、ABXI-SEED-HX1）'])
  // 還沒做的影像檢查（今天、之後）要排在那間檢查室那天的開放時段內：週末、晚上重置時才會看到「請改期」的那種錯
  for (const e of db.imagingExams) {
    if (e.cancelled || e.arrivedAt || e.doneAt || e.start.slice(0, 10) < now.slice(0, 10)) continue
    const why = examRules.outOfHours(e.start, e.minutes, examRules.examDayOf(db.examHours, db.examClosures, e.room, e.start.slice(0, 10)))
    if (why && !why.startsWith('休診')) out.push(['影像檢查排在不開的時段', `${P.get(e.patientId)?.name} ${examRules.examRoomName(e.room)} ${e.start}（${why}）`])
  }
  for (const p of db.patients) {
    const m = (p.emergencyContact || '').match(/^(.+?)（(.+)）$/)
    if (!m) continue
    const [, who, rel] = m
    if ((/先生/.test(who) && FEMALE_REL.test(rel)) || (/小姐|女士|太太/.test(who) && MALE_REL.test(rel))) out.push(['緊急聯絡人稱謂和關係對不上', `${p.name}：${p.emergencyContact}`])
    if (/兒子|女兒/.test(rel) && age(p) < 40) out.push(['太年輕，聯絡人不會是子女', `${p.name} ${age(p)} 歲：${p.emergencyContact}`])
    if (/父親|母親/.test(rel) && age(p) >= 70) out.push(['太年長，聯絡人不會是父母', `${p.name} ${age(p)} 歲：${p.emergencyContact}`])
  }
  const rows = [
    ...db.admissions.map((a) => ({ p: P.get(a.patientId), dept: dept(a.deptId), dx: [a.diagnosis], what: `住院 ${a.admittedAt ?? a.expectedDate}` })),
    ...db.encounters.map((e) => ({ p: P.get(e.patientId), dept: dept(e.deptId), dx: (e.diagnoses ?? []).map((d) => `${d.icd} ${d.name}`), what: `門診 ${e.date}` })),
  ]
  // 小孩門診：成人錠劑最多半顆（6 歲以下 1/4 顆），身高體重要跟年齡差不多
  for (const e of db.encounters) {
    const p = P.get(e.patientId)
    if (!p) continue
    const a = Number(e.date.slice(0, 4)) - Number(p.birthDate.slice(0, 4))
    if (a >= 12) continue
    for (const m of e.medications ?? []) {
      const d = db.drugs.find((x) => x.id === m.drugId)
      if (d?.unit === 'TAB' || d?.unit === 'CAP') {
        const max = a < 6 ? 0.25 : 0.5
        if (m.dose > max) out.push(['小孩吃成人劑量', `${p.name} ${a} 歲 ${e.date} ${d.name} ${m.dose} 顆`])
      }
    }
    const v = e.vitals ?? {}
    // 身高體重照生長曲線中位數（和種子同一套）：身高差 15%、體重差 25% 以上，或 BMI 不在 13.5–22 就是怪
    const fa = (Date.parse(e.date) - Date.parse(p.birthDate)) / (365.25 * 864e5)
    const [mh, mw] = fa < 1 ? [50 + 25 * fa, 3.3 + 6.7 * fa] : fa < 2 ? [75 + 12 * (fa - 1), 10 + 2.2 * (fa - 1)] : [77 + 6 * fa, fa < 6 ? 8 + 2 * fa : 3 * fa + 2]
    if (v.height && Math.abs(v.height - mh) > mh * 0.15) out.push(['小孩身高跟年齡差太多', `${p.name} ${fa.toFixed(1)} 歲 ${v.height} cm`])
    if (v.weight && Math.abs(v.weight - mw) > mw * 0.25) out.push(['小孩體重跟年齡差太多', `${p.name} ${fa.toFixed(1)} 歲 ${v.weight} kg`])
    const bmi = v.height && v.weight ? v.weight / (v.height / 100) ** 2 : 0
    if (bmi && (bmi < 13.5 || bmi > 22)) out.push(['小孩 BMI 不合理', `${p.name} ${fa.toFixed(1)} 歲 ${v.height} cm ${v.weight} kg BMI ${bmi.toFixed(1)}`])
  }
  // Penicillin 過敏的病人門診拿到 Cephalexin（和 Ampicillin 側鏈相同）
  for (const e of db.encounters) {
    const p = P.get(e.patientId)
    // 過敏是之後藥物不良反應才加的：在那之前開的不算
    const found = (db.adrReports ?? []).find((r) => r.patientId === e.patientId && r.assessment?.allergyAdded === 'Penicillin')?.onsetAt
    if (found && e.date < found.slice(0, 10)) continue
    if (p?.allergies?.includes('Penicillin') && (e.medications ?? []).some((m) => m.drugId === 'M005')) out.push(['Penicillin 過敏卻開 Cephalexin', `${p.name} ${e.date}`])
  }
  // 急診檢傷：小孩血壓比成人低（12 歲以下收縮壓超過 115、舒張壓超過 75 就是高血壓了）
  for (const v of db.visits) {
    const p = P.get(v.patientId)
    const t = v.er?.vitals
    if (!p || !t) continue
    const a = Number(v.date.slice(0, 4)) - Number(p.birthDate.slice(0, 4))
    if (a < 12 && (t.sbp > 115 || t.dbp > 75)) out.push(['小孩急診血壓是成人數值', `${p.name} ${a} 歲 ${v.date} BP ${t.sbp}/${t.dbp}`])
  }
  // 病房要和科別對得上：內科病人不住「外科病房」，外科系病人不住只寫「內科」的病房（看所有住過的床）
  const surgical = new Set(['外科', '骨科', '婦產科', '耳鼻喉科'])
  for (const adm of db.admissions) {
    const p = P.get(adm.patientId)
    const d = dept(adm.deptId)
    for (const bedId of new Set([adm.bedId, ...(adm.bedHistory ?? []).map((h) => h.bedId)].filter(Boolean))) {
      const w = db.beds.find((b) => b.id === bedId)?.ward ?? ''
      if (/外科病房/.test(w) && !/內/.test(w) && !surgical.has(d)) out.push(['內科系病人住外科病房', `${p?.name} ${d} ${w}`])
      if (/內科病房/.test(w) && !/外/.test(w) && surgical.has(d)) out.push(['外科系病人住內科病房', `${p?.name} ${d} ${w}`])
    }
  }
  for (const r of rows) {
    if (!r.p) continue
    const a = age(r.p)
    if (a < 12 && r.dept === '內科') out.push(['小孩掛內科', `${r.p.name} ${a} 歲 ${r.what}`])
    if (a >= 18 && r.dept === '小兒科') out.push(['成人掛小兒科', `${r.p.name} ${a} 歲 ${r.what}`])
    if (r.p.gender === 'M' && r.dept === '婦產科') out.push(['男性掛婦產科', `${r.p.name} ${r.what}`])
    for (const dx of r.dx) {
      if (r.p.gender === 'M' && /^(Od|N7|N8|C5[0-8])/.test(dx)) out.push(['男性有女性才有的診斷', `${r.p.name} ${dx}`])
      if (r.p.gender === 'F' && /^(N4[0-2]|C61)/.test(dx)) out.push(['女性有男性才有的診斷', `${r.p.name} ${dx}`])
    }
  }
  return out
}

// --list HH:MM：只建一次種子（第一個日期的這個時刻、第一個規模），列出每位住院病人身上所有的標籤，
// 新增示範時用來挑還沒被別的示範用掉的病人
const LIST = arg('list', '')
if (LIST) {
  const d = new RealDate()
  d.setDate(d.getDate() + DAYS[0])
  d.setHours(Number(LIST.slice(0, 2)), Number(LIST.slice(3, 5)), 0, 0)
  fixed = d.getTime()
  const db = buildSeed({ scale: SCALES[0] })
  for (const adm of db.admissions.filter((a) => a.status === 'admitted')) {
    const p = db.patients.find((x) => x.id === adm.patientId)
    const age = d.getFullYear() - Number(p.birthDate.slice(0, 4))
    const tags = [...tagsOf(db, adm, fmt(d)).keys()]
    console.log(`${adm.id} ${adm.bedId ?? '-'} ${p.name} ${age}歲 ${adm.diagnosis}${adm.obs ? '（留觀）' : ''}${adm.day ? '（日間）' : ''}：${tags.join('、') || '—'}`)
  }
  await server.close()
  process.exit(0)
}

const findings = new Map() // 鍵：規模|矛盾|病人 → 出現的時間點
let runs = 0
const t0 = RealDate.now()
for (const scale of SCALES)
  for (const dd of DAYS)
    for (let m = 0; m < 24 * 60; m += STEP) {
      const d = new RealDate()
      d.setDate(d.getDate() + dd)
      d.setHours(0, m, 0, 0)
      fixed = d.getTime()
      const now = fmt(d)
      const db = buildSeed({ scale })
      runs++
      for (const adm of db.admissions) {
        if (adm.status !== 'admitted') continue
        const tags = tagsOf(db, adm, now)
        for (const [a, b, why] of CONFLICTS) {
          if (!tags.has(a) || !tags.has(b)) continue
          const p = db.patients.find((x) => x.id === adm.patientId)
          const key = `${scale}|${why}|${p?.name}（${adm.diagnosis}）`
          if (!findings.has(key)) findings.set(key, { times: [], ev: `${tags.get(a)}；${tags.get(b)}` })
          findings.get(key).times.push(now)
        }
      }
      for (const [why, who] of commonSense(db, now)) {
        const key = `${scale}|${why}|${who}`
        if (!findings.has(key)) findings.set(key, { times: [], ev: '常理檢查' })
        findings.get(key).times.push(now)
      }
    }

console.log(`建了 ${runs} 次種子（每 ${STEP} 分鐘 × ${DAYS.length} 個日期 × ${SCALES.join('/')}），${((RealDate.now() - t0) / 1000).toFixed(0)} 秒`)
if (!findings.size) console.log('  ✔ 沒有病人身上出現互相矛盾的示範狀態，也沒有違反常理的資料')
for (const [key, f] of findings) {
  const [scale, why, who] = key.split('|')
  console.log(`  ✘ [${scale}] ${why}：${who}，${f.times.length}/${runs / SCALES.length} 個時間點（例：${f.times[0]}）\n      ${f.ev}`)
}
await server.close()
process.exit(findings.size ? 1 : 0)
