// Mock 資料庫：記憶體物件 + localStorage 持久化。
// 服務層（src/services）是唯一可以讀寫這裡的程式；頁面一律透過服務層存取。
import { ref } from 'vue'
import type {
  MonthClose,
  DnrRecord, Isolation, BloodUnit, BloodRequest, RecordCopyRequest, Surgery, SterileBatch, InstrumentPack, ImplantLot, LabWindowSession, ClaimSubmission, ClaimExclusion, ClaimCut, OpdRecordReview, Consent, BedsideProcedure, RadShift, DutyShift, DoctorCall, RadShiftRequest, PreAuth, ImplantCardPrint, LineDevice, NutritionScreen, NutritionAssessment, TubeFormula, TubeFeedRecord, DeliriumAssessment, Restraint, NurseShift, NurseAssignment, StaffingSettings, DischargePlan, ShiftRequest, PcaOrder, InfectionCase, InfusionRun, Wound, WeanTrial, IcuRequest, RrtCall, CodeBlue, PalliativeCase, PressureLog, ClusterDecision, NotifiableReport, AbxIntervention, AdrReport, PharmCareNote, Specimen, QcRun, ImagingExam, LabCheckin, AnalyzerResult, ContrastClearance, RoomDowntime, ExamRoomHours, ExamClosure, FollowUpAdvice, Incident, DispenseMismatch,
  Admission,
  AuditLog,
  Bed,
  BillingSettings,
  Charge,
  ClinicSession,
  Department,
  DiscountRule,
  Dispense,
  Doctor,
  Drug,
  DrugLot,
  Encounter,
  Frequency,
  HandoverNote,
  IcdCode,
  Identity,
  IpdOrder,
  MarRecord, ScanMismatch, RiskAssessment, RiskSettings,
  NursingNote,
  OrderSet,
  PostopSet,
  Phrase,
  HospitalScale,
  StockLocation,
  SafetyStock,
  StocktakeSheet,
  PurchaseOrder,
  Supplier,
  TransferOrder,
  UdDispense,
  Patient,
  PreventItem,
  PreventRecord,
  Procedure,
  ProgressNote,
  StockTxn, RestockRequest,
  User,
  Visit,
  VitalRecord,
  Room,
  WeeklySlot,
  Role,
  Consult,
  WardStockItem,
  WardCount,
  DiscountRequest,
  LabReport,
  ImagingReport,
  MedicalCertificate,
  ReferralOut,
} from '@/types'
import { today } from '@/utils/date'
import { buildSeed } from './seed'

export interface Database {
  /** 資料結構版本，結構變更時遞增，舊資料會被重建 */
  schema: number
  /** 建立展示資料的日期 */
  seededAt: string
  users: User[]
  departments: Department[]
  doctors: Doctor[]
  identities: Identity[]
  /** 收費參數 */
  billingSettings: BillingSettings
  /** 優免類別 */
  discounts: DiscountRule[]
  /** 安全設定（選用：沒有就用預設值） */
  /**
   * 安全設定：閒置鎖定分鐘；twoPersonDispense＝調劑雙人核對（核對與發藥須由不同藥師）。
   * 沒有設定時用預設值（閒置 15 分、單人可完成調劑）
   */
  /** 權限的角色設定（只存和預設不同的；固定的權限不會出現在這裡）：permission-rules */
  permissionSettings?: Partial<Record<string, Role[]>>
  securitySettings?: { requireScan?: boolean; scanDemoAssist?: boolean; idleLockMin?: number; twoPersonDispense?: boolean; passwordMaxDays?: number; passwordHistory?: number; passwordGraceDays?: number }
  /** 門診診間 */
  rooms: Room[]
  weeklySlots: WeeklySlot[]
  /** 已展開的每日診次；新日期由 schedule 服務依 weeklySlots 自動產生 */
  sessions: ClinicSession[]
  patients: Patient[]
  visits: Visit[]
  encounters: Encounter[]
  charges: Charge[]
  dispenses: Dispense[]
  drugs: Drug[]
  /** 藥品批號與各批剩餘量 */
  drugLots: DrugLot[]
  /** 庫存異動帳 */
  stockTxns: StockTxn[]
  /** 補貨申請 */
  restockRequests: RestockRequest[]
  procedures: Procedure[]
  icdCodes: IcdCode[]
  frequencies: Frequency[]
  beds: Bed[]
  admissions: Admission[]
  ipdOrders: IpdOrder[]
  mar: MarRecord[]
  /** 給藥掃描不符（差點給錯）的紀錄 */
  scanMismatches: ScanMismatch[]
  /** 跌倒、壓傷風險評估 */
  riskAssessments: RiskAssessment[]
  /** 風險評估切點（選用：沒有就用預設） */
  riskSettings?: RiskSettings
  /** 隔離（病人層級） */
  isolations: Isolation[]
  /** DNR／預立醫療決定 */
  dnrRecords: DnrRecord[]
  /** 血庫的血袋 */
  bloodUnits: BloodUnit[]
  /** 備血單 */
  bloodRequests: BloodRequest[]
  /** 病歷影本申請 */
  recordCopies: RecordCopyRequest[]
  /** 手術 */
  surgeries: Surgery[]
  sterileBatches: SterileBatch[]
  instrumentPacks: InstrumentPack[]
  implantLots: ImplantLot[]
  /** 管路（導尿管、CVC、周邊留置針、鼻胃管） */
  lines: LineDevice[]
  /** 營養篩檢（護理師）、營養評估（營養師） */
  nutritionScreens: NutritionScreen[]
  nutritionAssessments: NutritionAssessment[]
  /** 管灌配方主檔、管灌紀錄 */
  tubeFormulas: TubeFormula[]
  tubeFeeds: TubeFeedRecord[]
  /** 譫妄評估（CAM）、身體約束 */
  deliriumAssessments: DeliriumAssessment[]
  restraints: Restraint[]
  /** 護理排班、責任分床、護病比上限（沒有＝預設） */
  nurseShifts: NurseShift[]
  nurseAssignments: NurseAssignment[]
  /** 換班、請假申請 */
  shiftRequests: ShiftRequest[]
  staffingSettings?: StaffingSettings
  /** 出院準備 */
  dischargePlans: DischargePlan[]
  /** 病人自控止痛 */
  pcas: PcaOrder[]
  /** 院內感染個案 */
  infectionCases: InfectionCase[]
  /** 點滴（每一瓶） */
  infusions: InfusionRun[]
  /** 傷口 */
  wounds: Wound[]
  /** 每日脫離評估（SAT／SBT） */
  weanTrials: WeanTrial[]
  /** 轉入加護病房申請 */
  icuRequests: IcuRequest[]
  /** 快速反應小組呼叫 */
  rrtCalls: RrtCall[]
  /** 急救紀錄 */
  codeBlues: CodeBlue[]
  /** 安寧共同照護 */
  palliativeCases: PalliativeCase[]
  /** 負壓隔離室壓差紀錄 */
  pressureLogs: PressureLog[]
  /** 群聚判定 */
  clusterDecisions: ClusterDecision[]
  /** 法定傳染病通報 */
  notifiableReports: NotifiableReport[]
  /** 抗生素管理介入（感染科每日審視的建議） */
  abxInterventions: AbxIntervention[]
  /** 藥物不良反應通報 */
  adrReports: AdrReport[]
  /** 藥事照護紀錄（藥師建議） */
  pharmCareNotes: PharmCareNote[]
  /** 住院檢體（條碼） */
  specimens: Specimen[]
  /** 檢驗品管紀錄 */
  qcRuns: QcRun[]
  /** 影像檢查排程 */
  imagingExams: ImagingExam[]
  /** 門診抽血櫃台報到 */
  labCheckins: LabCheckin[]
  labWindows: LabWindowSession[]
  claimSubmissions: ClaimSubmission[]
  claimExclusions: ClaimExclusion[]
  claimCuts: ClaimCut[]
  opdReviews: OpdRecordReview[]
  consents: Consent[]
  /** 同意書紙本掃描影像（JPEG data URL，一張同意書最多幾頁） */
  consentScans: { consentId: string; pages: string[] }[]
  bedsideProcedures: BedsideProcedure[]
  preAuths: PreAuth[]
  implantCardPrints: ImplantCardPrint[]
  analyzerResults: AnalyzerResult[]
  contrastClearances: ContrastClearance[]
  roomDowntimes: RoomDowntime[]
  /** 月結快照（經營月報上個月以前讀這裡） */
  monthCloses: MonthClose[]
  radShifts: RadShift[]
  dutyShifts: DutyShift[]
  doctorCalls: DoctorCall[]
  radShiftRequests: RadShiftRequest[]
  examHours: ExamRoomHours[]
  examClosures: ExamClosure[]
  followUpAdvices: FollowUpAdvice[]
  incidents: Incident[]
  dispenseMismatches: DispenseMismatch[]
  vitals: VitalRecord[]
  nursingNotes: NursingNote[]
  progressNotes: ProgressNote[]
  /** 住院會診單 */
  consults: Consult[]
  /** 病房常備品項與基準量 */
  wardStockItems: WardStockItem[]
  /** 病房點班紀錄 */
  wardCounts: WardCount[]
  /** 優免送簽 */
  discountRequests: DiscountRequest[]
  handovers: HandoverNote[]
  preventItems: PreventItem[]
  preventRecords: PreventRecord[]
  /** 檢驗報告 */
  labReports: LabReport[]
  /** 影像檢查報告 */
  imagingReports: ImagingReport[]
  /** 診斷證明書 */
  certificates: MedicalCertificate[]
  referrals: ReferralOut[]
  /** 組套（常用處方）：醫師個人或科室共用 */
  orderSets: OrderSet[]
  /** 術後醫囑組套（綁術式） */
  postopSets: PostopSet[]
  /** 醫師個人片語 */
  phrases: Phrase[]
  /** 醫院規模（重建時選） */
  hospitalScale: HospitalScale
  /** 庫存地點：小型一個、大型藥庫＋多個藥局 */
  stockLocations: StockLocation[]
  /** 各地點的安全庫存（沒設定就用藥品主檔的值） */
  safetyStocks: SafetyStock[]
  /** 盤點單 */
  stocktakes: StocktakeSheet[]
  /** 供應商主檔 */
  suppliers: Supplier[]
  /** 採購單 */
  purchaseOrders: PurchaseOrder[]
  /** 撥補單（大型醫院） */
  transfers: TransferOrder[]
  /** 住院調劑（UD） */
  udDispenses: UdDispense[]
  auditLogs: AuditLog[]
  /** 流水號計數器，例：receipt:2024-05-01 */
  counters: Record<string, number>
}

/** 資料結構或種子內容變更時遞增，使用者瀏覽器裡的舊資料會自動重建 */
export const SCHEMA_VERSION = 203
const STORAGE_KEY = 'his-demo-db'

function freshSeed(scale: HospitalScale = 'small'): Database {
  return { ...buildSeed({ scale }), schema: SCHEMA_VERSION }
}

function load(): Database {
  // 資料版本升級要重建時，沿用原本選的醫院規模（使用者選了大型，升版後不該默默變回小型）
  let scale: HospitalScale = 'small'
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw) as Database
      if (parsed.schema === SCHEMA_VERSION) return parsed
      if (parsed.hospitalScale === 'large') scale = 'large'
    }
  } catch {
    // localStorage 不可用或資料損毀時改用新的展示資料
  }
  return freshSeed(scale)
}

export let db: Database = load()

/** 資料版本號：每次寫入遞增，頁面可 watch 它來重新查詢 */
export const dbVersion = ref(0)

/**
 * 寫入失敗的原因：
 *   full    儲存空間已滿（QuotaExceededError）——清出空間或匯出後重置就能恢復
 *   blocked 瀏覽器不允許網站儲存（隱私設定、部分無痕模式，通常是 SecurityError）
 * 兩者處理方式完全不同，提示要說對原因：以前一律說「瀏覽器不允許儲存」，空間滿的使用者照著去改隱私設定也沒用。
 */
export type StorageIssue = 'full' | 'blocked'
export function classifyStorageError(e: unknown): StorageIssue {
  const err = e as { name?: string; code?: number } | null
  // 各瀏覽器的名稱與代碼：Chrome／Safari 為 QuotaExceededError（code 22），舊版 Firefox 為 NS_ERROR_DOM_QUOTA_REACHED（code 1014）
  return err && (err.name === 'QuotaExceededError' || err.name === 'NS_ERROR_DOM_QUOTA_REACHED' || err.code === 22 || err.code === 1014) ? 'full' : 'blocked'
}

/**
 * 儲存模式：
 *   persistent 正常，資料存在瀏覽器
 *   memory     存不進去，只能暫存在記憶體，重新整理就會消失——畫面會一直顯示警告（原因見 storageIssue）
 */
export const storageIssue = ref<StorageIssue | null>(null)
function probeStorage(): 'persistent' | 'memory' {
  try {
    localStorage.setItem('his-demo-probe', '1')
    localStorage.removeItem('his-demo-probe')
    return 'persistent'
  } catch (e) {
    storageIssue.value = classifyStorageError(e)
    return 'memory'
  }
}
export const storageMode = ref(probeStorage())

/** 可以儲存、但這次寫入失敗（reason：空間已滿或瀏覽器不允許） */
export class StorageWriteError extends Error {
  constructor(public reason: StorageIssue) {
    super(reason === 'full' ? '瀏覽器儲存空間已滿，資料無法儲存' : '瀏覽器不允許儲存資料')
  }
}

/**
 * 存檔。寫入失敗時丟出 StorageWriteError，由交易（mutate）回滾並告訴使用者「這次沒有完成」。
 * 以前這裡是默默吞掉錯誤：畫面顯示收款成功、給了收據號，重新整理後資料卻消失。
 */
export function commit(): void {
  if (storageMode.value === 'persistent') {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(db))
    } catch (e) {
      throw new StorageWriteError(classifyStorageError(e))
    }
  }
  dbVersion.value++
}

/** 以快照取代整個資料庫（服務層交易失敗時回滾用） */
export function replaceDatabase(next: Database): void {
  db = next
}

/** 重建為今日的展示資料 */
/** 重建展示資料；不指定規模就沿用目前的（每天自動重建也是） */
export function resetDatabase(scale: HospitalScale = db.hospitalScale ?? 'small'): void {
  db = freshSeed(scale)
  commit()
}

export function isSeedStale(): boolean {
  return db.seededAt !== today()
}

/** 取得下一個流水號 */
export function nextCounter(key: string, start = 1): number {
  const n = (db.counters[key] ?? start - 1) + 1
  db.counters[key] = n
  return n
}

let idSeq = 0
export function newId(prefix: string): string {
  idSeq = (idSeq + 1) % 1000
  return `${prefix}${Date.now().toString(36)}${idSeq.toString(36).padStart(2, '0')}`
}

// 第一次載入（含重建）時立即寫入，確保重新整理後資料一致；這時寫不進去就改用暫存模式（畫面會顯示警告）
try {
  commit()
} catch (e) {
  storageMode.value = 'memory'
  storageIssue.value = e instanceof StorageWriteError ? e.reason : classifyStorageError(e)
  dbVersion.value++
}

/**
 * 多分頁同步：其他分頁寫入 localStorage 時，這裡會收到 storage 事件（同一分頁自己的寫入不會觸發）。
 * 重新載入資料並遞增 dbVersion，頁面就會重新查詢。
 * 少了這一步，每個分頁各自握著一份舊資料，下次寫入時會把整份蓋回去——另一分頁剛建的病人就消失了。
 * （寫入是同步完成的：mutate 的「快照 → 修改 → 存檔」中間沒有 await，不會被這裡插隊改到一半。）
 */
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (e) => {
    if (e.key !== STORAGE_KEY || !e.newValue) return
    try {
      const parsed = JSON.parse(e.newValue) as Database
      if (parsed.schema !== SCHEMA_VERSION) return
      db = parsed
      dbVersion.value++
    } catch {
      // 另一分頁寫入的內容無法解析時維持現狀
    }
  })
}

/**
 * 讀取時順便產生的資料（診次、給藥排程）用這個存檔：存不進去也不影響這次讀取，
 * 下次會再產生一次。真正的寫入（使用者的操作）一律走 mutate → commit，失敗就要讓使用者知道。
 */
export function commitIfPossible(): void {
  try {
    commit()
  } catch {
    dbVersion.value++
  }
}
