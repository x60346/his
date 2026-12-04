// 服務層內部：查表與組合檢視資料（相當於後端的 JOIN + DTO）。
// 頁面拿到的列表已經帶好姓名、科別等顯示欄位，不必自己再到處查。
import type { Admission, DeptTransfer, RiskLevel, Bed, ClinicSession, Diagnosis, Drug, MedicationOrder, Patient, ProcedureOrder, TubeKind, Visit } from '@/types'
import { dayWard, obsWard } from '@/mock/codes'
import { planUnreferred } from './discharge-plan-rules'
import { db } from '@/mock/db'
import { doseUnitOf } from './billing'
import { ageOf, diffDays, today } from '@/utils/date'
import { outstandingOf, type BillingLookup } from './billing'
import { fail, must } from './http'
import { openQuery } from './nursing-rules'
import { checkInProblem } from './queue-rules'
import { normalizeRxTiming } from './drug-rules'
import { prepayAvailable } from './money'
import { afterDischargeCopayEligible } from './followup-rules'
import { latestRisk } from './risk-work'
import { flagsOf, type PatientFlags } from './flag-work'

export const find = {
  patient: (id: string) => db.patients.find((p) => p.id === id),
  doctor: (id: string) => db.doctors.find((d) => d.id === id),
  dept: (id: string) => db.departments.find((d) => d.id === id),
  identity: (code: string) => db.identities.find((x) => x.code === code),
  drug: (id: string) => db.drugs.find((d) => d.id === id),
  procedure: (id: string) => db.procedures.find((p) => p.id === id),
  freq: (code: string) => db.frequencies.find((f) => f.code === code),
  session: (id: string) => db.sessions.find((s) => s.id === id),
  room: (roomNo: string) => db.rooms.find((r) => r.roomNo === roomNo),
  visit: (id: string) => db.visits.find((v) => v.id === id),
  encounterOfVisit: (visitId: string) => db.encounters.find((e) => e.visitId === visitId),
  bed: (id: string) => db.beds.find((b) => b.id === id),
  tubeFormula: (id: string) => db.tubeFormulas.find((x) => x.id === id),
  admission: (id: string) => db.admissions.find((a) => a.id === id),
  user: (id: string) => db.users.find((u) => u.id === id),
}

/**
 * 「可以拿來開新單」的主檔項目：存在、而且未停用。
 * 開立處方、醫囑、診斷一律走 usable；顯示歷史紀錄用 find（停用的項目在舊病歷上照常顯示）。
 * 集中在這裡，各服務就不會有的檢查、有的忘了檢查。
 */
export const usable = {
  drug(id: string) {
    const d = must(find.drug(id), `藥品 ${id}`)
    if (!d.active) fail(`${d.name} 已停用，不能開立`)
    if (d.pca) fail(`${d.name}是病人自控止痛（PCA）藥袋：請在住院醫囑「PCA」分頁開立`)
    if (d.vaso) fail(`${d.name}是升壓劑：請在住院醫囑「加護病房」分頁開立（劑量換算流速）`)
    if (d.crash) fail(`${d.name}是急救車用藥：請在「急救」分頁記錄（自動開醫囑、扣帳）`)
    return d
  },
  procedure(id: string) {
    const p = must(find.procedure(id), `醫令 ${id}`)
    if (!p.active) fail(`${p.name} 已停用，不能開立`)
    // 病房費、護理費、住院診察費：出院結帳依住院天數自動算，不能當醫令開（會重複收）
    if (p.dailyFee) fail(`${p.name}是住院每日計費項目，出院結帳時自動帶入，不能另外開立`)
    // 交叉試驗、血品：備血單由血庫配血、發血，住院帳單依血庫紀錄帶入
    if (p.palliative) fail(`${p.name}是安寧共同照護計費項目：安寧訪視時自動帶入`)
    if (p.bedside) fail(`${p.name}是床邊處置計費項目：在住院醫囑「床邊處置」分頁登錄處置時自動帶入`)
    if (p.codeBlue) fail(`${p.name}是急救計費項目：急救紀錄開始 CPR 時自動帶入`)
    if (p.er) fail(`${p.name}是急診計費項目，急診就醫依紀錄自動帶入`)
    if (p.surgery || p.anesthesiaFee) fail(`${p.name}是手術或麻醉計費項目：請在住院醫囑「手術」分頁申請手術，做完依手術室紀錄自動列入帳單`)
    if (p.implant) fail(`${p.name}是植入物：手術室登記批號使用，帳單依使用紀錄自動帶入`)
    if (p.recordCopy) fail(`${p.name}是病歷影本計費項目，申請病歷影本時自動帶入`)
    if (p.meal) fail(`${p.name}是伙食費，住院帳單依每天的飲食醫囑自動帶入`)
    if (p.blood) fail(`${p.name}是輸血計費項目，請開備血單（住院醫囑「輸血」分頁），帳單依血庫紀錄自動帶入`)
    return p
  },
  icd(code: string) {
    const c = must(db.icdCodes.find((x) => x.code === code), `診斷碼 ${code}`)
    if (c.active === false) fail(`診斷碼 ${c.code} ${c.name} 已停用`)
    return c
  },
}

/**
 * 把一批舊的診斷／藥品／處置帶進新處方之前，濾掉已停用的（組套、同前次共用同一份判斷）。
 * 和 usable.* 同一個標準，只是不丟錯：停用的列在 skipped，讓頁面告訴醫師哪些沒帶入。
 */
export function pickUsable(src: { diagnoses: Diagnosis[]; medications: MedicationOrder[]; procedures: ProcedureOrder[] }) {
  const skipped: string[] = []
  const keep = <X>(items: X[], ok: (x: X) => boolean, label: (x: X) => string) =>
    structuredClone(items).filter((x) => {
      if (ok(x)) return true
      skipped.push(label(x))
      return false
    })
  const medications = keep(src.medications, (m) => !!find.drug(m.drugId)?.active, (m) => find.drug(m.drugId)?.name ?? m.drugId)
  const procedures = keep(src.procedures, (p) => !!find.procedure(p.procId)?.active, (p) => find.procedure(p.procId)?.name ?? p.procId)
  const diagnoses = keep(src.diagnoses, (d) => { const c = db.icdCodes.find((x) => x.code === d.icd); return !!c && c.active !== false }, (d) => `診斷 ${d.icd}`)
  return { diagnoses, medications, procedures, skipped }
}

/**
 * 存處方（完成看診、存組套）前整理醫師指定的服用時機：不適用、和主檔一樣的拿掉，不認得的擋下。
 * 規則在 drug-rules.normalizeRxTiming；這裡只負責改資料。
 */
export function cleanRxTimings(meds: MedicationOrder[]): void {
  for (const m of meds) {
    const d = find.drug(m.drugId)
    const t = normalizeRxTiming(d?.timing, m)
    if (t === 'invalid') fail(`${d?.name ?? m.drugId} 的服用時機不正確`)
    if (t) m.timing = t
    else delete m.timing
  }
}

/**
 * 庫存地點（小型只有一個藥局；大型是藥庫＋多個藥局）。哪裡發門診藥、哪裡收採購，由地點主檔的旗標決定，
 * 各服務一律用這幾個函式，不自己寫死「藥局」——同一套程式跑兩種規模。
 */
export const stockLoc = {
  /** 門診發藥的藥局：醫師開藥看的「可用量」、藥局發藥扣的都是這裡 */
  opd: () => (db.stockLocations.find((l) => l.dispensesOpd && l.active) ?? db.stockLocations[0]).id,
  /** 住院調劑（UD）、病房常備扣的地點：大型＝住院藥局；小型＝唯一的藥局 */
  ipd: () => (db.stockLocations.find((l) => l.dispensesIpd && l.active) ?? db.stockLocations.find((l) => l.dispensesOpd && l.active) ?? db.stockLocations[0]).id,
  /** 採購到貨入庫的地點 */
  receiving: () => (db.stockLocations.find((l) => l.receivesPurchase && l.active) ?? db.stockLocations[0]).id,
  /** 病房常備地點（沒有就 undefined） */
  ward: (ward: string) => db.stockLocations.find((l) => l.kind === 'ward' && l.ward === ward && l.active),
  /** 病房常備要點的藥：常備清單上的＋櫃子裡還有、但已不在清單上的（例：品項剛移除） */
  wardDrugIds(ward: string, locationId: string) {
    const items = db.wardStockItems.filter((x) => x.ward === ward).map((x) => x.drugId)
    const extra = [...new Set(db.drugLots.filter((l) => l.locationId === locationId && l.qty > 0).map((l) => l.drugId))].filter((id) => !items.includes(id))
    return [...items, ...extra]
  },
  /** 一般作業的地點（不含待報廢區、病房常備）：地點選單、「是不是多地點」都看這個 */
  isWork: (l: { kind: string }) => l.kind === 'warehouse' || l.kind === 'pharmacy',
  /** 指定的地點（沒指定＝門診藥局）；不存在或停用就擋 */
  usable(id?: string, opts: { quarantine?: boolean } = {}) {
    const loc = must(db.stockLocations.find((l) => l.id === (id || stockLoc.opd())), '庫存地點')
    if (!loc.active) fail(`${loc.name}已停用`)
    // 待報廢區只能報廢或放回可用；病房常備只能補充、點班、給藥扣帳——進貨、盤點、撥補、查庫存清單都不行
    // （記帳本身 postStock 帶 quarantine 才能進出）
    if (loc.kind === 'quarantine' && !opts.quarantine) fail(`${loc.name}只能報廢或放回可用`)
    if (loc.kind === 'ward' && !opts.quarantine) fail(`${loc.name}只能補充、點班、給藥扣帳（在護理站與住院藥局操作）`)
    return loc
  },
  /** 某藥在某地點的批號 */
  lots: (drugId: string, locationId: string) => db.drugLots.filter((l) => l.drugId === drugId && l.locationId === locationId),
  /**
   * 盲盤：這種藥在這個地點正在盤點（清點中、待覆核）就回傳盤點單號——帳上數量不給看。
   * 由服務層遮掉（回 0 並標出單號），不是畫面藏起來：資料根本不出去
   */
  counting: (drugId: string, locationId: string) =>
    db.stocktakes.find((s) => (s.status === 'counting' || s.status === 'submitted') && s.locationId === locationId && s.lines.some((l) => l.drugId === drugId))?.no,
  /** 撥往這個地點、運送中還沒簽收的量（藥庫已扣、藥局還沒入；庫存頁另外標出來） */
  inTransit: (drugId: string, locationId: string) =>
    db.transfers.filter((x) => x.status === 'issued' && x.toLocationId === locationId).flatMap((x) => x.lines).filter((l) => l.drugId === drugId).reduce((n, l) => n + (l.issuedQty ?? 0), 0),
  /** 某藥在某地點的安全庫存（沒設定就用藥品主檔的值） */
  safety: (drug: Pick<Drug, 'id' | 'safetyStock'>, locationId: string) => db.safetyStocks.find((x) => x.locationId === locationId && x.drugId === drug.id)?.qty ?? drug.safetyStock,
}

/** 檢驗項目用哪種採血管（主檔沒設定當紅頭管）：門診、急診、補開檢驗共用 */
export const tubeOf = (procId: string): TubeKind => find.procedure(procId)?.tube ?? 'red'

/** 取住院紀錄且必須還在住院中：住院中才能做的動作共用同一個守門，訊息一致 */
export function admittedOf(admissionId: string): Admission {
  const a = must(find.admission(admissionId), '住院紀錄')
  if (a.status !== 'admitted') fail('病人目前不在住院中', 'CONFLICT')
  return a
}

export const nameOf = {
  doctor: (id?: string) => (id ? find.doctor(id)?.name ?? id : ''),
  dept: (id?: string) => (id ? find.dept(id)?.name ?? id : ''),
  identity: (code?: string) => (code ? find.identity(code)?.name ?? code : ''),
  user: (id?: string) => (id ? find.user(id)?.name ?? id : ''),
  location: (id?: string) => (id ? db.stockLocations.find((l) => l.id === id)?.name ?? id : ''),
  patient: (id?: string) => (id ? find.patient(id)?.name ?? id : ''),
}

export function billingLookup(identityCode: string): BillingLookup {
  return {
    identity: find.identity(identityCode) ?? find.identity('01')!,
    settings: db.billingSettings,
    drug: find.drug,
    procedure: find.procedure,
    referredOf: copayReferredOf,
  }
}

const SEEN: Visit['status'][] = ['in-consult', 'consulted', 'charged', 'dispensed']
/**
 * 基本部分負擔比照經轉診的原因：持外院轉診單 → 經轉診；醫師出院時約的回診、出院後 30 天內、這次住院第一次實際就醫 → 出院後回診。
 * 還在住院中（預約、印掛號單時）以今天出院估
 */
export function copayReferredOf(v: Visit): '經轉診' | '出院後回診' | undefined {
  if (v.referralIn) return '經轉診'
  if (!v.afterDischarge) return undefined
  const a = find.admission(v.afterDischarge.admissionId)
  const dischargedOn = a?.status === 'discharged' ? a.dischargedAt?.slice(0, 10) : a?.status === 'admitted' ? today() : undefined
  const earlierSeen = db.visits.some((x) => x.id !== v.id && x.afterDischarge?.admissionId === a?.id && SEEN.includes(x.status) && (x.date < v.date || (x.date === v.date && x.seqNo < v.seqNo)))
  return afterDischargeCopayEligible(v, dischargedOn, earlierSeen) ? '出院後回診' : undefined
}

/** 列表中顯示病患的精簡資訊 */
export interface PatientBrief {
  patientId: string
  chartNo: string
  patientName: string
  gender: Patient['gender']
  birthDate: string
  age: number
  allergies: string[]
  /** 尚欠金額（所有未作廢收據的欠款 − 已收回）；0 = 沒欠。掛號、批價時提醒櫃台收回 */
  debt: number
  /** 重要標記：隔離中、DNR（病人資訊列、清單、床位圖都顯示） */
  flags: PatientFlags
}

/** 病人目前尚欠多少（跨所有就醫） */
export const debtOf = (patientId: string) =>
  db.charges.filter((c) => c.patientId === patientId).reduce((s, c) => s + outstandingOf(c), 0)

export function patientBrief(patientId: string): PatientBrief {
  const p = find.patient(patientId)
  return {
    patientId,
    chartNo: p?.chartNo ?? '',
    patientName: p?.name ?? '（未知病患）',
    gender: p?.gender ?? 'M',
    birthDate: p?.birthDate ?? '',
    age: p ? ageOf(p.birthDate) : 0,
    allergies: p?.allergies ?? [],
    debt: debtOf(patientId),
    flags: flagsOf(patientId),
  }
}

/** 掛號預收的摘要（VisitView 用） */
export interface VisitPrepaySummary {
  amount: number
  receiptNo: string
  /** 還沒用掉、也還沒退還的 */
  available: number
}

export interface VisitView extends Visit, PatientBrief {
  /** 掛號預收（有收才有） */
  prepaid?: VisitPrepaySummary
  doctorName: string
  deptName: string
  identityName: string
  period: ClinicSession['period']
  roomNo: string
  /** 診間位置（掛號單用） */
  roomLocation: string
  /** 現在可以報到（今天、候診中、還沒報到；規則 checkInProblem，服務層 checkIn 用同一條） */
  canCheckIn: boolean
  /** 醫師預約的回診：預約的醫師 */
  followUpByName?: string
  /** 出院後回診：預約的醫師、住院號 */
  afterDischargeByName?: string
  afterDischargeAdmitNo?: string
  /** 基本部分負擔比照經轉診的原因（掛號單預估、櫃台標示） */
  copayReferred?: '經轉診' | '出院後回診'
}

export function visitView(v: Visit): VisitView {
  const s = find.session(v.sessionId)
  return {
    ...v,
    ...(v.followUpOf ? { followUpByName: nameOf.doctor(v.followUpOf.doctorId) } : {}),
    ...(v.afterDischarge ? { afterDischargeByName: nameOf.doctor(v.afterDischarge.doctorId), afterDischargeAdmitNo: find.admission(v.afterDischarge.admissionId)?.admitNo ?? '' } : {}),
    ...(() => {
      const r = copayReferredOf(v)
      return r ? { copayReferred: r } : {}
    })(),
    ...patientBrief(v.patientId),
    doctorName: nameOf.doctor(v.doctorId),
    deptName: nameOf.dept(v.deptId),
    identityName: nameOf.identity(v.identityCode),
    period: s?.period ?? 'AM',
    roomNo: s?.roomNo ?? '',
    roomLocation: s ? (find.room(s.roomNo)?.location ?? '') : '',
    canCheckIn: !checkInProblem(v, today()),
    ...(v.prepay ? { prepaid: { amount: v.prepay.amount, receiptNo: v.prepay.receiptNo, available: prepayAvailable(v) } } : {}),
  }
}

export interface AdmissionView extends Admission, PatientBrief {
  /** 從急診收住院（住院中心待報到清單標「急診」，優先安排床位） */
  fromEr: boolean
  /** 急診留觀：open 留觀中（急診看板結束留觀）、waiting-bed 留觀後收住院、還在留觀床上（住院中心要轉床） */
  obsStage?: 'open' | 'waiting-bed'
  /** 出院準備：收案、有需求，還沒有送出的轉介（醫師簽准出院時提醒，不擋） */
  planUnreferred?: boolean
  /** 出院帶藥（給人看的一行一項：藥名、劑量、頻率、途徑、天數、總量）；dischargeRxStatus：pending 待藥局調劑、dispensed 已調劑 */
  dischargeMedTexts?: string[]
  dischargeRxStatus?: 'pending' | 'dispensed'
  doctorName: string
  deptName: string
  bed?: Bed
  /** 住院天數（報到當天算第 1 天） */
  days: number
  /** 醫師已准予出院（病摘已簽署），等住院中心辦理 */
  dischargeReady: boolean
  /** 病摘撰寫醫師 */
  summaryDoctorName?: string
  /** 待醫師回覆的醫囑疑問數 */
  openQueries: number
  /** 會診醫師開的、本科還沒按已閱的醫囑數（醫師的住院病人清單標出來） */
  consultOrdersUnseen: number
  /** 最近一筆轉科申請（申請中、或剛被婉拒／接受／撤回的那筆）；從未申請過沒有 */
  lastTransfer?: DeptTransferView
  /** 最新一次跌倒、壓傷風險評估的等級（沒評過沒有）：護理站、醫師都看得到標記 */
  riskLevels: { fall?: RiskLevel; pressure?: RiskLevel }
}

export interface DeptTransferView extends DeptTransfer {
  fromDeptName: string
  toDeptName: string
  fromDoctorName: string
  toDoctorName?: string
  requestedByName: string
  decidedByName?: string
}

/** 申請中的轉科（同一時間最多一筆） */
export const openDeptTransfer = (a: Pick<Admission, 'deptTransfers'>) => a.deptTransfers?.find((x) => x.status === 'pending')

export const deptTransferView = (x: DeptTransfer): DeptTransferView => ({
  ...x,
  fromDeptName: nameOf.dept(x.fromDeptId),
  toDeptName: nameOf.dept(x.toDeptId),
  fromDoctorName: nameOf.doctor(x.fromDoctorId),
  ...(x.toDoctorId ? { toDoctorName: nameOf.doctor(x.toDoctorId) } : {}),
  requestedByName: nameOf.user(x.requestedBy),
  ...(x.decidedBy ? { decidedByName: nameOf.user(x.decidedBy) } : {}),
})

/** 護理站的單位：有床＝床的病房；日間手術（沒轉住院、沒床）＝「日間手術」 */
export const wardOf = (a: Pick<Admission, 'bedId' | 'day'>): string | undefined => (a.bedId ? find.bed(a.bedId)?.ward : a.day && !a.day.converted ? dayWard : undefined)

/** 住院第幾天（入院當天算第 1 天；出院了算到出院日）：住院清單、床位圖共用 */
export const hospitalDayOf = (a: Pick<Admission, 'admittedAt' | 'dischargedAt'>): number => (a.admittedAt ? diffDays(a.admittedAt, a.dischargedAt ?? today()) + 1 : 0)

export function admissionView(a: Admission): AdmissionView {
  return {
    ...a,
    ...patientBrief(a.patientId),
    doctorName: nameOf.doctor(a.doctorId),
    deptName: nameOf.dept(a.deptId),
    bed: a.bedId ? find.bed(a.bedId) : undefined,
    days: hospitalDayOf(a),
    dischargeReady: a.status === 'admitted' && !a.death && !!a.dischargeSummary?.signedAt,
    fromEr: !!(a.fromVisitId && find.visit(a.fromVisitId)?.er),
    ...(a.obs && !a.obs.endAt ? { obsStage: 'open' as const } : a.obs?.outcome === 'admit' && a.status === 'admitted' && find.bed(a.bedId ?? '')?.ward === obsWard ? { obsStage: 'waiting-bed' as const } : {}),
    ...(planUnreferred(db.dischargePlans.find((p) => p.admissionId === a.id)) ? { planUnreferred: true } : {}),
    summaryDoctorName: a.dischargeSummary ? nameOf.doctor(a.dischargeSummary.doctorId) : undefined,
    ...(a.dischargeSummary?.meds?.length
      ? {
          dischargeMedTexts: a.dischargeSummary.meds.map((m) => {
            const d = find.drug(m.drugId)
            return `${d?.name ?? m.drugId}・每次 ${m.dose} ${d ? doseUnitOf(d) : ''}・${find.freq(m.freq)?.label ?? m.freq}・${m.route}・${m.days} 天，共 ${m.qty} ${d?.unit ?? ''}`
          }),
          dischargeRxStatus: a.dischargeRx ? ('dispensed' as const) : ('pending' as const),
        }
      : {}),
    // 護理師提出、待醫師回覆的醫囑疑問（醫師的住院病人清單標出來）
    openQueries: db.ipdOrders.filter((o) => o.admissionId === a.id && !!openQuery(o)).length,
    consultOrdersUnseen: db.ipdOrders.filter((o) => o.admissionId === a.id && o.consultId && !o.consultSeenAt).length,
    ...(a.deptTransfers?.length ? { lastTransfer: deptTransferView(a.deptTransfers[a.deptTransfers.length - 1]) } : {}),
    riskLevels: { fall: latestRisk(a.id, 'fall')?.level, pressure: latestRisk(a.id, 'pressure')?.level },
  }
}

/** 文字比對（不分大小寫） */
export const contains = (text: string | undefined, kw: string) => (text ?? '').toLowerCase().includes(kw.toLowerCase())
