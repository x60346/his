<script setup lang="ts">
// 首頁儀表板：今日營運指標、近 7 日趨勢、依角色顯示的待辦。
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useRouter } from 'vue-router'
import {
  Droplet, Scissors, Siren,
  AlertTriangle, BedDouble, ChevronRight, ClipboardCheck, Coins, DoorOpen, FlaskConical, ScanLine, Package, PhoneCall, Pill, ShieldAlert, Receipt, Stethoscope, Truck, Users,
} from 'lucide-vue-next'
import { UBarChart, UCard, UEmpty, UQueryState, UStatCard } from '@/components/ui'
import { dashboardApi, masterApi, opdApi } from '@/services'
import { useQuery } from '@/composables/useService'
import { useToday } from '@/composables/useClock'
import { useAuth } from '@/stores/auth'
import type { Role } from '@/types'
import type { PermKey } from '@/services'
import { useCan } from '@/composables/useCan'
import DiscountRequestsCard from '@/components/DiscountRequestsCard.vue'
import LabAcksCard from '@/components/LabAcksCard.vue'
import { money } from '@/utils/labels'

const auth = useAuth()
const can = useCan()
const router = useRouter()

const { data: s, reload, loading: homeLoading, error: sError } = useQuery(() => dashboardApi.getDashboard())

// 醫師才查自己的候診清單
const isDoctor = computed(() => auth.user?.role === 'doctor' && !!auth.user.doctorId)
const todayStr = useToday()
const { data: myQueue } = useQuery(async () => (isDoctor.value ? opdApi.listQueue({ date: todayStr.value, doctorId: auth.user!.doctorId! }) : []), [todayStr])
const myWaiting = computed(() => (myQueue.value ?? []).filter((v) => (v.status === 'registered' && !v.canCheckIn) || v.status === 'in-consult').length)
const myNotArrived = computed(() => (myQueue.value ?? []).filter((v) => v.status === 'registered' && v.canCheckIn).length)

// 「時間經過」也會讓數字改變（例如給藥逾時），但資料沒變、dbVersion 不會動，所以每分鐘重查一次
let timer: ReturnType<typeof setInterval> | undefined
onMounted(() => (timer = setInterval(reload, 60_000)))
onBeforeUnmount(() => clearInterval(timer))

interface Todo {
  label: string
  count: number
  hint: string
  route: string
  query?: Record<string, string>
  icon: typeof Users
  urgent?: boolean
}

/** 依角色挑出「我現在該處理的事」 */
const todos = computed<Todo[]>(() => {
  if (!s.value) return []
  const role = auth.user?.role
  const list: (Todo & { roles: string[] })[] = [
    { roles: ['lab'], label: '備血待處理', count: s.value.bloodWork ?? 0, hint: s.value.bloodUrgent ? `其中急件 ${s.value.bloodUrgent} 張` : '待驗血型、交叉試驗還沒配滿的備血單', route: 'blood', icon: Droplet, urgent: !!s.value.bloodUrgent },
    { roles: ['doctor'], label: '輸血反應待確認', count: s.value.bloodReactions ?? 0, hint: '已停止輸血，請寫處置', route: 'ipd', query: { todo: 'bloodReactions' }, icon: Droplet, urgent: true },
    ...(s.value.consentUnscanned ? [{ roles: ['nurse'], label: '同意書紙本未掃描', count: s.value.consentUnscanned, hint: '簽超過 24 小時還沒附掃描檔（名單在「本班待辦」）', route: 'nursing', icon: Siren, urgent: false }] : []),
    ...(s.value.nursingRecordMissing ? [{ roles: ['nurse'], label: '護理紀錄缺漏', count: s.value.nursingRecordMissing, hint: '最近 6 班有漏寫（名單在「本班待辦」）', route: 'nursing', icon: Siren, urgent: false }] : []),
    { roles: ['nurse'], label: '急診待看診', count: s.value.erWaiting, hint: s.value.erOverdue ? `其中 ${s.value.erOverdue} 位超過目標等候時間` : '已檢傷、等醫師看的急診病人', route: 'er', icon: Siren, urgent: !!s.value.erOverdue },
    { roles: ['doctor'], label: '急診待看診', count: s.value.erDeciding !== undefined ? s.value.erWaiting : 0, hint: s.value.erOverdue ? `其中 ${s.value.erOverdue} 位超過目標等候時間` : '依檢傷級數叫號', route: 'opd', icon: Siren, urgent: !!s.value.erOverdue },
    { roles: ['doctor'], label: '急診待決定去向', count: s.value.erDeciding ?? 0, hint: '已看完診：離院、收住院或轉院', route: 'er', icon: Siren, urgent: true },
    { roles: ['nurse'], label: '急診待排留觀床', count: s.value.erObsBed, hint: '醫師已決定留觀，請排床、印腕帶', route: 'er', icon: Siren, urgent: true },
    { roles: ['doctor'], label: '急診留觀超過 48 小時', count: s.value.erObsOverdue ?? 0, hint: '請決定離院、收住院或轉院', route: 'er', icon: Siren, urgent: true },
    { roles: ['clerk', 'nurse'], label: '急診收住院待床', count: s.value.erBed, hint: '優先安排床位', route: 'admission', icon: Siren, urgent: true },
    ...(s.value.orFirstLate !== undefined ? [{ roles: ['nurse'], label: '首台延誤', count: s.value.orFirstLate ?? 0, hint: '過了開始時間 15 分鐘，還沒做麻醉前查核', route: 'or', icon: Scissors, urgent: true }] : []),
    ...(s.value.orPullBack !== undefined ? [{ roles: ['nurse'], label: '手術可以拉回', count: s.value.orPullBack ?? 0, hint: '急刀已取消或改期，可以拉回原時間', route: 'or', icon: Scissors, urgent: false }] : []),
    ...(s.value.delayOverflow !== undefined ? [{ roles: ['nurse'], label: '順延超過開放時段', count: s.value.delayOverflow ?? 0, hint: '被延到 20:00 以後：改期或同意加班', route: 'or', icon: Scissors, urgent: true }] : []),
    { roles: ['nurse'], label: '植入物卡待印', count: s.value.implantCardDue, hint: '出院前印給病人（「植入物」分頁）', route: 'patients', icon: Scissors, urgent: false },
    { roles: ['nurse'], label: '手術順延未讀', count: s.value.delayWardUnread, hint: '手術被急刀延後：確認新時間；禁食太久要評估點滴', route: 'or', icon: Scissors, urgent: true },
    { roles: ['doctor'], label: '手術順延未讀', count: s.value.delaySurgeonUnread ?? 0, hint: '我主刀的手術被急刀延後，請確認新時間', route: 'or', icon: Scissors, urgent: true },
    ...(s.value.cssdRecallOpen !== undefined ? [
      { roles: ['nurse'], label: '滅菌召回待通知', count: s.value.cssdRecallOpen ?? 0, hint: '用到滅菌不合格的器械：通知主刀與感控（「器械滅菌」分頁）', route: 'or', icon: ShieldAlert, urgent: true },
      { roles: ['nurse'], label: '植入物召回待通知', count: s.value.implantRecallOpen ?? 0, hint: '用到廠商召回的植入物：通知主刀（「植入物」分頁）', route: 'or', icon: ShieldAlert, urgent: true },
      { roles: ['nurse'], label: '器械包待收回', count: s.value.cssdToWithdraw ?? 0, hint: '過期或召回、還在架上（「器械滅菌」分頁）', route: 'or', icon: ShieldAlert, urgent: false },
      { roles: ['nurse'], label: '生物指示劑待判讀', count: s.value.cssdBiDue ?? 0, hint: '培養滿 24 小時：陰性放行，陽性召回（「器械滅菌」分頁）', route: 'or', icon: ShieldAlert, urgent: false },
    ] : []),
    { roles: ['doctor'], label: '住院點數接近 DRG 上限', count: (s.value.drgNear ?? 0) + (s.value.drgOver ?? 0), hint: s.value.drgOver ? `其中 ${s.value.drgOver} 位已超過上限（超出部分只給付 80%）` : '我主治的病人，點數已達上限的 80%', route: 'ipd', query: { todo: 'drg' }, icon: ShieldAlert, urgent: !!s.value.drgOver },
    ...(s.value.progressMissing ? [{ roles: ['doctor'], label: '病程紀錄缺漏', count: s.value.progressMissing, hint: '最近 7 天有漏寫，請補上', route: 'claim-cuts', icon: ShieldAlert, urgent: false }] : []),
    ...(s.value.recordIncomplete ? [{ roles: ['doctor'], label: '出院病歷待完成', count: s.value.recordIncomplete, hint: s.value.recordOverdue ? `其中 ${s.value.recordOverdue} 份出院超過 14 天` : '出院後 14 天內要完成', route: 'claim-cuts', icon: ShieldAlert, urgent: !!s.value.recordOverdue }] : []),
    ...(s.value.opdReviewToAck ? [{ roles: ['doctor'], label: '門診病歷抽審待回覆', count: s.value.opdReviewToAck, hint: '有不符合的項目，請寫改善說明', route: 'claim-cuts', icon: ShieldAlert, urgent: false }] : []),
    { roles: ['doctor'], label: '編碼已修改', count: s.value.codingChanged ?? 0, hint: '病歷室改了出院診斷編碼，請看過按已讀', route: 'claim-cuts', icon: ShieldAlert, urgent: false },
    ...(s.value.recordOverdueAll ? [{ roles: ['clerk', 'admin'], label: '病歷逾期未完成（全院）', count: s.value.recordOverdueAll, hint: '出院超過 14 天還沒完成（「病歷完整性」分頁）', route: 'coding', icon: ShieldAlert, urgent: true }] : []),
    ...(s.value.opdReviewPending ? [{ roles: ['clerk', 'admin'], label: '門診病歷待抽審', count: s.value.opdReviewPending, hint: '已抽樣、還沒審查（「門診病歷抽審」分頁）', route: 'coding', icon: ShieldAlert, urgent: false }] : []),
    ...(s.value.codingDue !== undefined ? [{ roles: ['clerk', 'admin'], label: '待編碼審查', count: s.value.codingDue ?? 0, hint: s.value.codingOverdue ? `其中 ${s.value.codingOverdue} 位出院超過 7 天` : '已出院：確認主診斷與次診斷', route: 'coding', icon: ShieldAlert, urgent: !!s.value.codingOverdue }] : []),
    { roles: ['doctor'], label: '事前審查待填寫', count: s.value.preAuthToFill ?? 0, hint: '填病情摘要與理由，或補件', route: 'claim-cuts', icon: ShieldAlert, urgent: true },
    ...(s.value.preAuthToSubmit !== undefined ? [{ roles: ['clerk', 'admin'], label: '事前審查待送審', count: s.value.preAuthToSubmit ?? 0, hint: s.value.preAuthOverdue ? `另有 ${s.value.preAuthOverdue} 件審查超過 14 天沒結果` : '主治已填好，請送審', route: 'claims', query: { tab: 'preauth' }, icon: ShieldAlert, urgent: !!s.value.preAuthOverdue }] : []),
    ...(s.value.claimCutsReplyOverdue ? [{ roles: ['doctor'], label: '核減回覆逾期', count: s.value.claimCutsReplyOverdue, hint: '已超過 14 天，請盡快申復或接受', route: 'claim-cuts', icon: ShieldAlert, urgent: true }] : []),
    ...(s.value.preAuthExpiring ? [{ roles: ['doctor'], label: '事前審查快到期', count: s.value.preAuthExpiring, hint: '30 天內到期或快用完：要續用，看診時按「續約申請」', route: 'claim-cuts', icon: ShieldAlert, urgent: false }] : []),
    ...(s.value.preAuthExpiringAll ? [{ roles: ['clerk', 'admin'], label: '事前審查快到期（全院）', count: s.value.preAuthExpiringAll, hint: '30 天內到期或快用完，請提醒主治續約', route: 'claims', query: { tab: 'preauth' }, icon: ShieldAlert, urgent: false }] : []),
    ...(s.value.claimToSubmit ? [{ roles: ['clerk', 'admin'], label: '健保申報待送出', count: s.value.claimToSubmit, hint: s.value.claimSubmitText ?? '每月 20 日前送上個月的申報', route: 'claims', icon: ShieldAlert, urgent: !!s.value.claimSubmitUrgent }] : []),
    { roles: ['doctor'], label: '健保核減待回覆', count: s.value.claimCutsToReply ?? 0, hint: '請申復或接受', route: 'claim-cuts', icon: ShieldAlert, urgent: true },
    ...(s.value.claimCutsAppealed !== undefined ? [{ roles: ['clerk', 'admin'], label: '申復結果待記錄', count: s.value.claimCutsAppealed ?? 0, hint: '健保署回覆後，記錄補付或維持', route: 'claims', query: { tab: 'cuts' }, icon: ShieldAlert, urgent: false }] : []),
    ...(s.value.claimDisputes ? [{ roles: ['clerk', 'admin'], label: '爭議審議', count: s.value.claimDisputes, hint: '申復沒全過：60 天內可申請；審議中的請記錄結果', route: 'claims', query: { tab: 'cuts' }, icon: ShieldAlert, urgent: false }] : []),
    { roles: ['nurse'], label: '手術待排程', count: s.value.surgeryToSchedule ?? 0, hint: '請排手術房與時間', route: 'or', icon: Scissors, urgent: true },
    { roles: ['nurse'], label: '術前準備未完成', count: s.value.surgeryPrepDue, hint: '今明兩天的手術：同意書、禁食、部位標記等（全院）', route: 'or', icon: Scissors, urgent: true },
    { roles: ['nurse'], label: '恢復室', count: s.value.pacuIn ?? 0, hint: s.value.pacuLong ? `其中 ${s.value.pacuLong} 位停留超過 2 小時` : '每 15 分鐘評分一次，達標轉回病房', route: 'or', icon: ShieldAlert, urgent: !!s.value.pacuLong },
    { roles: ['nurse'], label: '日間手術', count: (s.value.dayToCheckIn ?? 0) + (s.value.dayPhase2 ?? 0), hint: `今天待報到 ${s.value.dayToCheckIn ?? 0}、待出院評估 ${s.value.dayPhase2 ?? 0}（「日間手術」分頁）`, route: 'or', icon: Scissors, urgent: !!s.value.dayPhase2 },
    { roles: ['nurse'], label: '日間手術電話追蹤', count: s.value.dayFollowUp ?? 0, hint: '回家隔天打電話，確認有沒有問題', route: 'or', icon: Scissors, urgent: false },
    { roles: ['nurse'], label: '術後待接回', count: s.value.pacuToReceive ?? 0, hint: '恢復室已轉出，病房護理師在病人「手術」分頁按接回', route: 'nursing', icon: ShieldAlert, urgent: false },
    { roles: ['doctor'], label: '術後醫囑待開', count: s.value.postopDue ?? 0, hint: s.value.postopLate ? `其中 ${s.value.postopLate} 台完成超過 4 小時` : '我主刀的手術已完成，請開術後醫囑', route: 'ipd', query: { todo: 'postopDue' }, icon: Scissors, urgent: !!s.value.postopLate },
    { roles: ['doctor'], label: '病理報告待確認', count: s.value.pathAckDue ?? 0, hint: '我主刀：報告為惡性，或和術前診斷不符', route: 'ipd', query: { todo: 'pathAckDue' }, icon: Scissors, urgent: true },
    ...(s.value.frozenWaiting !== undefined ? [{ roles: ['doctor'], label: '冰凍切片待回報', count: s.value.frozenWaiting ?? 0, hint: s.value.frozenOverdue ? `其中 ${s.value.frozenOverdue} 件超過 20 分鐘：手術室在等` : '手術室在等：判讀後口頭回報', route: 'pathology', icon: Scissors, urgent: true }] : []),
    ...(s.value.pathToReport !== undefined ? [{ roles: ['doctor'], label: '病理待發報告', count: s.value.pathToReport ?? 0, hint: '檢體已收件，請寫病理報告', route: 'pathology', icon: Scissors, urgent: false }] : []),
    ...(s.value.pathToReceive !== undefined ? [{ roles: ['lab'], label: '病理檢體待收件', count: s.value.pathToReceive ?? 0, hint: s.value.pathOverdue ? `其中 ${s.value.pathOverdue} 台送出超過 4 小時` : '請逐件核對收件', route: 'pathology', icon: Scissors, urgent: !!s.value.pathOverdue }] : []),
    { roles: ['doctor'], label: '手術紀錄待寫', count: s.value.opRecordsDue ?? 0, hint: '我主刀的手術已完成，請寫紀錄', route: 'ipd', query: { todo: 'opRecordsDue' }, icon: Scissors, urgent: true },
    { roles: ['nurse'], label: '疼痛重評逾時', count: s.value.painReassessOverdue, hint: `疼痛 ≥4 處置後 1 小時還沒重評（${scopeWord.value}）`, route: 'nursing', icon: Droplet, urgent: true },
    { roles: ['nurse'], label: '管路待處理', count: s.value.lineTodo, hint: `今天還沒評估、可以移除，或留置針滿 96 小時（${scopeWord.value}）`, route: 'nursing', icon: Droplet },
    { roles: ['doctor'], label: '管路滿 7 天', count: s.value.lineAttending ?? 0, hint: '我主治的病人：請評估導尿管、CVC 是否移除', route: 'ipd', query: { todo: 'lineAttending' }, icon: Droplet, urgent: true },
    { roles: ['doctor', 'nurse', 'admin'], label: '疑似群聚待判定', count: s.value.clustersOpen ?? 0, hint: '同病房 14 天內 2 例以上：確認或排除', route: 'infection', query: { tab: 'clusters' }, icon: Droplet, urgent: true },
    { roles: ['doctor', 'nurse', 'admin'], label: '法定傳染病通報逾時', count: s.value.notifiableOverdue ?? 0, hint: '已超過通報時限', route: 'infection', query: { tab: 'notify' }, icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '抗藥菌待隔離', count: s.value.mdroAlerts ?? 0, hint: '本科病人：驗出抗藥菌，還沒開接觸隔離', route: 'ipd', query: { todo: 'mdroAlerts' }, icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '法定傳染病待通報', count: s.value.notifiablePending ?? 0, hint: '本科病人：請在時限內通報', route: 'ipd', query: { todo: 'notifiablePending' }, icon: Droplet, urgent: true },
    { roles: ['doctor', 'nurse', 'admin'], label: '院內感染待判定', count: s.value.infectionToDecide ?? 0, hint: '請判定成立或不成立', route: 'infection', icon: Droplet, urgent: true },
    { roles: ['doctor'], label: 'PCA 警示待處理', count: s.value.pcaAlerts ?? 0, hint: '本科病人：鎮靜過深或呼吸過慢', route: 'ipd', query: { todo: 'pcaAlerts' }, icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '死亡病例待審查', count: s.value.mortalityToReview ?? 0, hint: '非預期死亡：請寫審查結論與改善事項', route: 'mortality', icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '安寧照會待收案', count: s.value.palliativeRequests ?? 0, hint: '請評估後收案或婉拒', route: 'palliative', icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '安寧訪視到期', count: s.value.palliativeVisitDue ?? 0, hint: '每週至少訪視一次', route: 'palliative', icon: Droplet },
    { roles: ['doctor'], label: '快速反應待到場', count: s.value.rrtPending ?? 0, hint: '請到場評估：留原病房或轉加護病房', route: 'rrt', icon: Droplet, urgent: true },
    { roles: ['doctor'], label: 'NEWS2 警示', count: s.value.newsAlerts ?? 0, hint: '本科病人：NEWS2 達 5 分或單項 3 分，請評估', route: 'ipd', query: { todo: 'newsAlerts' }, icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '加護病房轉入待處理', count: s.value.icuRequestsPending ?? 0, hint: '請決定是否同意；已同意的等床位', route: 'icu', icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '鎮靜超出目標', count: s.value.rassOut ?? 0, hint: '本科病人：RASS 超出目標，請調整', route: 'ipd', query: { todo: 'rassOut' }, icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '今日脫離評估', count: s.value.weanDue ?? 0, hint: '本科使用呼吸器的病人：今天的 SAT／SBT 還沒做', route: 'ipd', query: { todo: 'weanDue' }, icon: Droplet },
    ...(s.value.bedsideAlerts ? [{ roles: ['doctor'], label: '床邊處置判讀異常', count: s.value.bedsideAlerts, hint: '我主治的病人：穿刺檢驗異常，請按「已知悉」', route: 'ipd', query: { todo: 'bedsideAlerts' }, icon: Siren, urgent: true }] : []),
    ...(s.value.radUnstaffedDesk ? [{ roles: ['clerk'], label: '已排的檢查那段沒有放射師', count: s.value.radUnstaffedDesk, hint: '未來 14 天：通知組長補人，或幫病人改時間', route: 'exam', icon: ScanLine, urgent: false }] : []),
    ...(s.value.radUnstaffed ? [{ roles: ['radtech', 'admin'], label: '檢查沒有放射師', count: s.value.radUnstaffed, hint: '未來 14 天已排檢查，請補人', route: 'exam', query: { roster: '1' }, icon: ScanLine, urgent: true }] : []),
    ...(s.value.radRequestsPending ? [{ roles: ['radtech', 'admin'], label: '放射師請假換班待核准', count: s.value.radRequestsPending, hint: '請核准或退回；准假後記得補人', route: 'exam', query: { roster: '1' }, icon: ScanLine, urgent: false }] : []),
    ...(s.value.bedsideAlertsEscalated ? [{ roles: ['doctor'], label: '同科病人判讀異常未知悉', count: s.value.bedsideAlertsEscalated, hint: '主治超過 2 小時還沒知悉，請代為處理', route: 'ipd', query: { todo: 'bedsideAlertsEscalated' }, icon: Siren, urgent: true }] : []),
    ...(s.value.dutyTonight ? [{ roles: ['doctor'], label: `今晚你值班：${s.value.dutyTonight.depts}`, count: s.value.dutyTonight.inpatients, hint: '主治不在時由你處理；數字是住院人數', route: 'duty', icon: Siren, urgent: false }] : []),
    ...(s.value.callsWithoutNote ? [{ roles: ['doctor'], label: '被呼叫的病人還沒寫值班紀錄', count: s.value.callsWithoutNote, hint: '已回覆護理站，交班前請補上紀錄', route: 'ipd', query: { todo: 'callsWithoutNote' }, icon: Siren, urgent: true }] : []),
    ...(s.value.callsOverdue ? [{ roles: ['nurse'], label: '緊急呼叫醫師沒回覆', count: s.value.callsOverdue, hint: '超過 15 分鐘：再找一次，或改找主治、上一級', route: 'nursing', icon: Siren, urgent: true }] : []),
    ...(s.value.dutyNotesUnread ? [{ roles: ['doctor'], label: '值班紀錄待看', count: s.value.dutyNotesUnread, hint: '值班醫師處理過我的病人，請看過接手', route: 'ipd', query: { todo: 'dutyNotesUnread' }, icon: Siren, urgent: true }] : []),
    { roles: ['doctor'], label: '傷口 2 週沒變小', count: s.value.woundStall ?? 0, hint: '本科病人：評估敷料、會診或營養', route: 'ipd', query: { todo: 'woundStall' }, icon: Droplet, urgent: true },
    { roles: ['nurse'], label: '負壓室待處理', count: s.value.negativeRoomTodo ?? 0, hint: '本班未記錄或負壓不足，處理好才能收病人', route: 'nursing', query: { tab: 'negative', ...(s.value.negativeRoomWard ? { ward: s.value.negativeRoomWard } : {}) }, icon: Droplet, urgent: true },
    { roles: ['nurse'], label: 'NEWS2 再量逾時', count: s.value.newsRecheckOverdue ?? 0, hint: 'NEWS2 偏高，1 小時內要再量生命徵象', route: 'nursing', icon: Droplet, urgent: true },
    { roles: ['nurse'], label: '重症流程表漏記', count: s.value.icuHourlyLate ?? 0, hint: '超過 75 分鐘沒記（每小時一筆）', route: 'nursing', query: { ward: masterApi.staticCodes.icuWard }, icon: Droplet, urgent: true },
    { roles: ['nurse'], label: '點滴已滴完未換', count: s.value.infusionOverdue, hint: '滴完還沒換，或醫囑已停還在滴', route: 'nursing', icon: Droplet, urgent: true },
    { roles: ['nurse'], label: 'PCA 紀錄逾時', count: s.value.pcaRecordOverdue, hint: '每 4 小時要記一次（全院）', route: 'nursing', icon: Droplet, urgent: true },
    { roles: ['nurse'], label: '別人請我換班', count: s.value.swapToRespond ?? 0, hint: '請同意或不同意', route: 'nurse-schedule', icon: Droplet, urgent: true },
    { roles: ['nurse'], label: '換班請假有結果', count: s.value.myRequestResults ?? 0, hint: '最近 24 小時內有結果', route: 'nurse-schedule', icon: Droplet },
    { roles: ['nurse', 'admin'], label: '換班請假待核准', count: s.value.shiftRequestsToApprove ?? 0, hint: '請核准或退回', route: 'nurse-schedule', icon: Droplet, urgent: true },
    { roles: ['nurse', 'admin'], label: '出院準備待篩選', count: s.value.planScreenDue ?? 0, hint: '入院 72 小時內要完成（全院）', route: 'discharge-plan', icon: Droplet },
    { roles: ['nurse', 'admin'], label: '出院後待電話追蹤', count: s.value.planFollowUp ?? 0, hint: '出院後 7 天內要打電話', route: 'discharge-plan', icon: Droplet, urgent: true },
    { roles: ['nurse'], label: '約束查核逾時', count: s.value.restraintCheckOverdue, hint: `每 2 小時要查一次（${scopeWord.value}）`, route: 'nursing', icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '譫妄陽性待確認', count: s.value.deliriumPositive ?? 0, hint: '本科病人：請找出原因並確認', route: 'ipd', query: { todo: 'deliriumPositive' }, icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '約束醫囑待補或到期', count: s.value.restraintOrder ?? 0, hint: '本科病人：補開、續開或解除', route: 'ipd', query: { todo: 'restraintOrder' }, icon: Droplet, urgent: true },
    { roles: ['nurse'], label: '營養篩檢', count: s.value.nutritionScreenDue, hint: `入院 48 小時內要完成（${scopeWord.value}）`, route: 'nursing', icon: Droplet },
    { roles: ['diet'], label: '營養師待評估', count: s.value.nutritionToAssess ?? 0, hint: '營養篩檢 ≥3 分、還沒評估的住院病人', route: 'nutrition', icon: Droplet, urgent: true },
    { roles: ['doctor'], label: '營養評估待已閱', count: s.value.nutritionUnseen ?? 0, hint: '我主治的病人：看過建議按已閱', route: 'ipd', query: { todo: 'nutritionUnseen' }, icon: Droplet },
    { roles: ['nurse'], label: '輸血待處理', count: s.value.transfusionTodo, hint: '待床邊核對，或該量 15 分鐘生命徵象（全院）', route: 'nursing', icon: Droplet, urgent: true },
    { roles: ['lab'], label: '待檢驗', count: s.value.labWork ?? 0, hint: '門診已批價、住院已採檢的，登打後發報告', route: 'lab', icon: FlaskConical, urgent: true },
    { roles: ['doctor'], label: '待確認報告', count: (s.value.labAcks ?? 0) + (s.value.imagingAcks ?? 0), hint: '在上方清單看過，按「已知悉」', route: 'home', icon: FlaskConical, urgent: true },
    { roles: ['doctor'], label: '顯影劑後暫停 Metformin', count: s.value.metforminAlerts ?? 0, hint: '腎功能不好：暫停 48 小時並複查腎功能', route: 'ipd', query: { todo: 'metforminAlerts' }, icon: ScanLine, urgent: !!s.value.metforminAlerts },
    { roles: ['doctor'], label: '影像檢查病人未到', count: s.value.examNoShow ?? 0, hint: s.value.examNoShowText ? `${s.value.examNoShowText}：請改期或聯絡病人` : '門診病人過了排程 30 分鐘沒到影像檢查室', route: 'imaging', icon: ScanLine, urgent: !!s.value.examNoShow },
    { roles: ['doctor'], label: '待判讀影像', count: s.value.imagingWork ?? 0, hint: '放射科：X 光、超音波、電腦斷層；其他醫師：自己開的心電圖', route: 'imaging', icon: ScanLine },
    { roles: ['doctor'], label: '管制性抗生素待審核', count: s.value.abxPending ?? 0, hint: s.value.abxOverdue ? `其中 ${s.value.abxOverdue} 筆超過 48 小時` : '開立後 48 小時內要審核', route: 'abx', icon: ShieldAlert, urgent: !!s.value.abxOverdue },
    { roles: ['doctor'], label: '抗生素審核未通過', count: s.value.abxRejected ?? 0, hint: '感染科不核准：停藥、改藥或申覆', route: 'ipd', query: { todo: 'abxRejected' }, icon: ShieldAlert, urgent: true },
    { roles: ['doctor'], label: '抗生素每日審視', count: s.value.abxSteward ?? 0, hint: '系統標出可能要調整的用藥：給建議或標不用介入', route: 'abx', query: { tab: 'steward' }, icon: ShieldAlert },
    { roles: ['doctor'], label: '抗生素建議待回覆', count: s.value.abxAdvice ?? 0, hint: '照建議停藥或改藥；不接受要寫原因', route: 'ipd', query: { todo: 'abxAdvice' }, icon: ShieldAlert },
    { roles: ['nurse', 'pharmacist'], label: '居家用藥待建清單', count: s.value.medRecToBuild ?? 0, hint: s.value.medRecToBuildLate ? `其中 ${s.value.medRecToBuildLate} 位入院超過 24 小時` : '新住院病人（「用藥整合」分頁）', route: 'nursing', icon: Pill, urgent: !!s.value.medRecToBuildLate },
    { roles: ['doctor'], label: '用藥整合待決定', count: s.value.medRecToDecide ?? 0, hint: s.value.medRecLate ? `其中 ${s.value.medRecLate} 位入院超過 24 小時` : '逐項決定續用、暫停或改藥', route: 'ipd', query: { todo: 'medRecToDecide' }, icon: Pill, urgent: !!s.value.medRecLate },
    { roles: ['radtech'], label: '檢查室：已報到待檢查', count: s.value.examArrived ?? 0, hint: s.value.examWaiting ? `今天還有 ${s.value.examWaiting} 筆排了還沒報到` : '確認檢查前準備，做完按「完成」', route: 'exam', icon: ScanLine },
    { roles: ['clerk', 'doctor'], label: '檢查室停機需改期', count: s.value.examNeedsReschedule ?? 0, hint: '檢查排在停機時段，請改時間', route: 'exam', icon: ScanLine, urgent: true },
    { roles: ['clerk', 'doctor'], label: '影像待排程', count: s.value.examToSchedule ?? 0, hint: s.value.examToday ? `今天已排 ${s.value.examToday} 筆還沒做完` : '請排檢查室與時間', route: 'exam', icon: ScanLine },
    { roles: ['lab'], label: '今日品管未通過', count: s.value.qcPending ?? 0, hint: s.value.qcRejected ? `其中 ${s.value.qcRejected} 項未通過：重做通過後才能發報告` : '做完品管才能發報告', route: 'lab', query: { tab: 'qc' }, icon: FlaskConical, urgent: !!s.value.qcRejected },
    { roles: ['lab'], label: '檢驗逾時未發', count: s.value.tatLate ?? 0, hint: s.value.tatWarn ? `另有 ${s.value.tatWarn} 筆快逾時（急件 60 分、一般 240 分）` : '急件 60 分鐘、一般 240 分鐘內要發', route: 'lab', icon: FlaskConical, urgent: !!s.value.tatLate },
    { roles: ['lab'], label: '危急值待通報', count: s.value.calloutPending ?? 0, hint: s.value.calloutLate ? `其中 ${s.value.calloutLate} 筆超過 30 分鐘，請立刻打電話` : '30 分鐘內打電話通報並記錄', route: 'lab', icon: FlaskConical, urgent: !!s.value.calloutPending },
    { roles: ['lab'], label: '儀器結果待審核', count: s.value.analyzerHeld ?? 0, hint: '沒通過自動審核：確認發出或重測', route: 'lab', query: { tab: 'analyzer' }, icon: FlaskConical },
    { roles: ['lab'], label: '抽血櫃台待採檢', count: s.value.deskToCollect ?? 0, hint: '門診已批價：取號、印條碼、採檢', route: 'lab', query: { tab: 'desk' }, icon: FlaskConical },
    { roles: ['lab'], label: '檢體待收件', count: s.value.specimenToReceive ?? 0, hint: s.value.specimenLate ? `其中 ${s.value.specimenLate} 支採檢超過 60 分鐘` : '掃條碼收件後才能登打', route: 'lab', icon: FlaskConical, urgent: !!s.value.specimenLate },
    { roles: ['nurse'], label: '今天待採檢', count: s.value.labToCollect ?? 0, hint: '住院病人：印條碼、採檢（「檢體」分頁）', route: 'nursing', icon: FlaskConical },
    { roles: ['nurse'], label: '急診檢驗待床邊採檢', count: s.value.erLabToCollect ?? 0, hint: '按「檢驗」印條碼、採檢，不用先批價', route: 'er', icon: FlaskConical, urgent: true },
    { roles: ['nurse'], label: '檢體退件待重新採檢', count: s.value.specimenRecollect ?? 0, hint: '檢體被退：重印條碼、重採（「檢體」分頁）', route: 'nursing', icon: FlaskConical, urgent: true },
    { roles: ['doctor'], label: '藥師建議待回覆', count: s.value.pharmCareToReply ?? 0, hint: '請接受或不接受', route: 'ipd', query: { todo: 'pharmCareToReply' }, icon: Pill },
    { roles: ['doctor'], label: '藥師疑義待回覆', count: s.value.pharmQueries ?? 0, hint: '回覆前暫停給藥：修改、停止或寫理由維持', route: 'ipd', query: { todo: 'pharmQueries' }, icon: Pill, urgent: true },
    { roles: ['doctor'], label: '預防性抗生素超過 24 小時', count: s.value.prophylaxisDue ?? 0, hint: '術後滿 24 小時還在用：請停止；有感染請寫明療程', route: 'ipd', query: { todo: 'prophylaxisDue' }, icon: ShieldAlert },
    { roles: ['doctor'], label: 'Vancomycin 谷濃度異常', count: s.value.tdmAlerts ?? 0, hint: '過高或過低，請調整劑量或頻率', route: 'ipd', query: { todo: 'tdmAlerts' }, icon: ShieldAlert, urgent: true },
    { roles: ['doctor'], label: '抗生素核准天數將到', count: s.value.abxExtend ?? 0, hint: '快到或已超過：要續用請申請', route: 'ipd', query: { todo: 'abxExtend' }, icon: ShieldAlert },
    { roles: ['doctor'], label: '待回覆會診', count: s.value.consultIncoming ?? 0, hint: s.value.consultUrgent ? `其中急會診 ${s.value.consultUrgent} 張` : '他科請本科會診的住院病人', route: 'ipd', icon: Stethoscope, urgent: !!s.value.consultUrgent },
    { roles: ['doctor'], label: '轉入申請', count: s.value.transferIncoming ?? 0, hint: '他科申請轉入本科的住院病人，待接受', route: 'ipd', icon: Stethoscope, urgent: true },
    { roles: ['doctor'], label: '待回覆門診會診', count: s.value.opdConsultIncoming ?? 0, hint: '他科請本科書面回覆，病人不必在場', route: 'opd', icon: Stethoscope, urgent: true },
    { roles: ['doctor'], label: '轉診待回覆', count: s.value.referralReplies ?? 0, hint: '已看完診，請開回覆單給原院所', route: 'opd', icon: Stethoscope },
    { roles: ['doctor'], label: '會診已回覆', count: s.value.consultReplies ?? 0, hint: '我申請的門診會診已回覆，看過按已閱', route: 'opd', icon: Stethoscope },
    { roles: ['doctor'], label: '會診醫師新開的醫囑', count: s.value.consultOrdersUnseen ?? 0, hint: '我主治的病人：看過按「已閱」', route: 'ipd', query: { todo: 'consultOrdersUnseen' }, icon: Stethoscope, urgent: true },
    { roles: ['doctor'], label: '護理師醫囑疑問', count: s.value.orderQueries ?? 0, hint: '回覆前暫停給藥', route: 'ipd', query: { todo: 'orderQueries' }, icon: Stethoscope, urgent: true },
    { roles: ['doctor'], label: '我的候診病人', count: myWaiting.value, hint: `今日全部診次・含看診中${myNotArrived.value ? `；另 ${myNotArrived.value} 位預約還沒報到` : ''}`, route: 'opd', icon: Stethoscope },
    { roles: ['clerk'], label: '待批價', count: s.value.opd.toCharge, hint: '看診完成，等待結帳', route: 'charge', icon: Receipt },
    { roles: ['clerk'], label: '住院待結帳', count: s.value.ipdToBill, hint: '已准出院，結清費用後才能離院', route: 'charge', query: { tab: 'ipd' }, icon: Receipt, urgent: true },
    ...(s.value.preAnesDue !== undefined ? [{ roles: ['doctor'], label: '麻醉前評估待做', count: s.value.preAnesDue ?? 0, hint: s.value.preAnesBrief ? `另有 ${s.value.preAnesBrief} 台急刀待補病史與麻醉計畫` : '急刀與今明兩天的手術：評估完才能做麻醉前查核', route: 'or', icon: ShieldAlert, urgent: false }] : []),
    { roles: ['admin', 'nurse'], label: '急刀待入刀房', count: s.value.emergencyWaiting ?? 0, hint: s.value.emergencyOverdue ? `其中 ${s.value.emergencyOverdue} 台已超過時限` : '請排手術房、送手術室', route: 'or', icon: ShieldAlert, urgent: !!s.value.emergencyOverdue },
    { roles: ['admin', 'nurse', 'doctor'], label: 'RCA 行動計畫過期', count: s.value.rcaOverdue ?? 0, hint: '改善行動過期，請追蹤負責人', route: 'incidents', icon: ShieldAlert, urgent: true },
    { roles: ['admin', 'nurse', 'doctor'], label: '病安事件待審查', count: s.value.incidentPending ?? 0, hint: '評定嚴重度，寫原因與改善措施', route: 'incidents', icon: ShieldAlert },
    { roles: ['clerk'], label: '醫師建議回診待預約', count: s.value.adviceToBook ?? 0, hint: s.value.adviceOverdue ? `其中 ${s.value.adviceOverdue} 位過了建議日一週還沒掛` : '醫師建議回診，請電話聯絡病人掛號', route: 'booking', query: { tab: 'advice' }, icon: PhoneCall, urgent: !!s.value.adviceOverdue },
    { roles: ['clerk'], label: '預約未到待追蹤', count: s.value.noShowsToFollow, hint: '預約沒來，請電話聯絡、改約', route: 'booking', query: { tab: 'noshow' }, icon: PhoneCall, urgent: true },
    { roles: ['clerk'], label: '建議期中繳款', count: s.value.ipdInterim, hint: '費用較高，可先收一部分，出院時扣抵', route: 'charge', query: { tab: 'ipd' }, icon: Receipt },
    { roles: ['clerk'], label: '待退費', count: s.value.pendingRefunds, hint: '退還病人差額（可能是前幾天的看診）', route: 'charge', icon: Receipt, urgent: true },
    { roles: ['clerk'], label: '停診待通知', count: s.value.suspendNoticesPending, hint: '停診退掛的病人，需電話通知', route: 'booking', icon: PhoneCall, urgent: true },
    ...((s.value.wardExpired ?? 0) + (s.value.wardExpirySoon ?? 0) ? [{ roles: ['pharmacist'], label: '病房常備效期待收回', count: (s.value.wardExpired ?? 0) + (s.value.wardExpirySoon ?? 0), hint: `${s.value.wardExpired ? `已過期 ${s.value.wardExpired} 批、` : ''}30 天內到期 ${s.value.wardExpirySoon ?? 0} 批：請收回住院藥局`, route: 'drugs', query: { tab: 'ward' }, icon: Pill, urgent: !!s.value.wardExpired }] : []),
    { roles: ['pharmacist'], label: '出院帶藥待調劑', count: s.value.dischargeRxToDispense, hint: '醫師已簽准出院：調好後櫃台才能結帳', route: 'ud', icon: Pill, urgent: true },
    { roles: ['pharmacist'], label: '住院醫囑待審核', count: s.value.pharmReview ?? 0, hint: s.value.pharmReviewStat ? `其中 ${s.value.pharmReviewStat} 筆臨時醫囑（先給後審）` : '審核通過才能調劑', route: 'ud', query: { tab: 'review' }, icon: Pill, urgent: !!s.value.pharmReviewStat },
    { roles: ['pharmacist'], label: '藥物不良反應待評估', count: s.value.adrPending ?? 0, hint: s.value.adrUrgent ? `其中 ${s.value.adrUrgent} 筆嚴重，24 小時內要評估` : '請評估和藥物的因果關係', route: 'ud', query: { tab: 'adr' }, icon: Pill, urgent: !!s.value.adrUrgent },
    { roles: ['pharmacist'], label: '住院補調劑', count: s.value.udExtra, hint: '今天的劑量還沒調劑（新開的醫囑），護理師在等', route: 'ud', icon: Pill, urgent: true },
    { roles: ['pharmacist'], label: '住院待核對', count: s.value.udVerify, hint: '已調劑的藥盒，核對通過才送病房', route: 'ud', icon: Pill, urgent: true },
    { roles: ['pharmacist'], label: '住院待退藥', count: s.value.udReturns, hint: '病房已送回，待點收入庫', route: 'ud', icon: Pill },
    { roles: ['pharmacist'], label: '病房回報不符', count: s.value.udIssues, hint: '點收時短少或破損，請處理', route: 'ud', icon: AlertTriangle, urgent: true },
    { roles: ['nurse'], label: '藥車待點收', count: s.value.udToReceive, hint: '藥局已送出，請點收（全院）', route: 'nursing', icon: Pill },
    { roles: ['pharmacist'], label: '病房常備待補充', count: s.value.wardRefillDue, hint: '低於基準量的品項', route: 'ud', icon: Pill },
    { roles: ['nurse'], label: '本班未點班', count: s.value.wardCountDue, hint: '還沒點常備藥的病房（全院）', route: 'nursing', query: { tab: 'stock' }, icon: Pill },
    { roles: ['nurse'], label: '風險評估逾時', count: s.value.riskOverdue, hint: `跌倒、壓傷評估過了期限（${scopeWord.value}）`, route: 'nursing', icon: ShieldAlert, urgent: true },
    { roles: ['nurse'], label: '待送回藥局', count: s.value.udSendBack, hint: '沒給的藥請送回，含出院病人', route: 'nursing', icon: Pill },
    { roles: ['pharmacist'], label: '待領藥', count: s.value.opd.toDispense, hint: '已批價，還沒發藥', route: 'pharmacy', icon: Pill },
    { roles: ['nurse'], label: '逾時未給藥', count: s.value.ipd.overdueMar, hint: '全院各病房合計', route: 'nursing', icon: AlertTriangle, urgent: true },
    { roles: ['clerk', 'nurse'], label: '今日待報到住院', count: s.value.ipd.reservedToday, hint: '含逾期未報到', route: 'admission', icon: DoorOpen },
    { roles: ['pharmacist'], label: '缺貨或低於安全庫存', count: s.value.lowStockDrugs, hint: '門診藥局需要補貨的藥品', route: 'drugs', query: { filter: 'short' }, icon: Package, urgent: true },
    { roles: ['pharmacist'], label: '補貨申請待到貨', count: s.value.restockOpen, hint: s.value.transferRequested !== undefined ? '已申請、門診藥局還沒簽收撥補' : '已申請、還沒到貨入庫', route: 'drugs', query: { filter: 'restock' }, icon: Truck },
    ...(s.value.transferRequested !== undefined
      ? [
          { roles: ['pharmacist'], label: '撥補待撥發', count: s.value.transferRequested, hint: '藥局請領、等藥庫撥發', route: 'drugs', query: { tab: 'transfer' }, icon: Truck },
          { roles: ['pharmacist'], label: '撥補待簽收', count: s.value.transferIssued ?? 0, hint: '運送中，簽收才入帳', route: 'drugs', query: { tab: 'transfer' }, icon: Truck },
          { roles: ['pharmacist'], label: '退回待藥庫審核', count: s.value.returnToReview ?? 0, hint: '藥局申請退回藥庫，藥庫逐批同意、少收或不收', route: 'drugs', query: { tab: 'transfer' }, icon: Truck },
          { roles: ['pharmacist'], label: '退回已核准待送出', count: s.value.returnToShip ?? 0, hint: '藥庫已同意，藥局送出才扣帳', route: 'drugs', query: { tab: 'transfer' }, icon: Truck },
        ]
      : []),
    { roles: ['pharmacist'], label: '採購單待到貨', count: s.value.purchaseOrdered, hint: '已核准訂購，貨到了對品項入庫', route: 'drugs', query: { tab: 'purchase' }, icon: Truck },
    // 管理員唯一的待辦：核准採購（開單與核准分開，是給管理員做的事）
    { roles: ['admin'], label: '採購單待核准', count: s.value.purchasePending, hint: '藥師送出、等核准才算訂購', route: 'drugs', query: { tab: 'purchase' }, icon: Truck, urgent: true },
  ]
  // 管理員不做第一線作業，下方指標卡已涵蓋其他數字；只列「核准採購」這種只有管理員能做的事
  // 點了會到「沒有權限」的不列：目標頁要權限（感染管制、死亡審查、安寧、快速反應、加護病房、出院準備…）或角色不符的
  const reachable = (name: string) => {
    const r = router.getRoutes().find((x) => x.name === name)
    return !!r && auth.canAccess(r.meta.roles as Role[] | undefined, r.meta.permission as PermKey | undefined)
  }
  return list.filter((t) => t.roles.includes(role ?? '') && reachable(t.route))
})

// 有事的排前面（緊急的再優先，其餘照原本的工作流程順序）；0 的收起來——角色的卡片多，全列出來真正要做的會被淹沒
const activeTodos = computed(() => todos.value.filter((t) => t.count > 0).sort((a, b) => Number(!!b.urgent) - Number(!!a.urgent)))
const idleTodos = computed(() => todos.value.filter((t) => !(t.count > 0)))
const showIdle = ref(false)
// 護理師這一班有分床時，疼痛、管路等只算自己的病人：說明照實寫
const scopeWord = computed(() => (s.value?.nurseScoped ? '我的病人' : '全院'))

const trend = computed(() =>
  (s.value?.trend ?? []).map((t) => ({ label: t.date.slice(5).replace('-', '/'), title: t.date, value: t.count })),
)
const deptMax = computed(() => Math.max(1, ...(s.value?.byDept ?? []).map((d) => d.count)))
</script>

<template>
  <div v-if="s" class="space-y-4">
    <!-- 待核准優免：有「可核准優免」的人才查（主管在首頁直接核准，不必到櫃台） -->
    <DiscountRequestsCard v-if="can('charge.approveDiscount')" />
    <!-- 待確認的檢驗報告（危急值、更正）：醫師在首頁直接確認 -->
    <LabAcksCard v-if="auth.user?.role === 'doctor'" />
    <!-- 我的待辦 -->
    <section v-if="todos.length">
      <h2 class="mb-2 text-sm font-semibold text-slate-600">{{ auth.user?.name }}，您目前的待辦<template v-if="!activeTodos.length">：目前都處理完了</template></h2>
      <div v-if="activeTodos.length" class="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <button
          v-for="t in activeTodos"
          :key="t.label"
          :class="[
            'group flex items-center gap-3 rounded-lg border bg-white p-4 text-left transition-colors hover:bg-slate-50',
            t.urgent && t.count > 0 ? 'border-red-200 hover:border-red-300' : 'border-slate-200 hover:border-brand-300',
          ]"
          @click="router.push({ name: t.route, query: t.query?.todo ? { ...t.query, label: t.label } : t.query })"
        >
          <div :class="['rounded-md p-2', t.urgent && t.count > 0 ? 'bg-red-50 text-red-600' : 'bg-brand-50 text-brand-600']">
            <component :is="t.icon" class="h-5 w-5" />
          </div>
          <div class="min-w-0 flex-1">
            <div class="text-sm text-slate-600">{{ t.label }}</div>
            <div class="text-xs text-slate-400">{{ t.hint }}</div>
          </div>
          <div :class="['tabular text-2xl font-semibold', t.urgent && t.count > 0 ? 'text-red-600' : 'text-slate-800']">{{ t.count }}</div>
          <ChevronRight class="h-4 w-4 text-slate-300 group-hover:text-slate-500" />
        </button>
      </div>
      <div v-if="idleTodos.length" class="mt-2">
        <button type="button" class="inline-flex items-center gap-1 text-xs text-slate-500 hover:text-brand-700" :aria-expanded="showIdle" @click="showIdle = !showIdle">
          <ChevronRight :class="['h-3.5 w-3.5 transition', showIdle && 'rotate-90']" />{{ showIdle ? '收起' : '另有' }} {{ idleTodos.length }} 項目前沒有待辦
        </button>
        <div v-if="showIdle" class="mt-2 flex flex-wrap gap-1.5">
          <button v-for="t in idleTodos" :key="t.label" type="button" class="rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs text-slate-600 hover:border-brand-300 hover:text-brand-700" :title="t.hint" @click="router.push({ name: t.route, query: t.query })">{{ t.label }} 0</button>
        </div>
      </div>
    </section>

    <!-- 門診指標 -->
    <section class="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <UStatCard label="今日掛號" :value="s.opd.total" :hint="`候診 ${s.opd.waiting}・看診中 ${s.opd.inConsult}・退掛 ${s.opd.cancelled}`" :icon="Users" />
      <UStatCard label="待批價" :value="s.opd.toCharge" hint="看診完成未結帳" :icon="Receipt" tone="amber" />
      <UStatCard label="待領藥" :value="s.opd.toDispense" hint="已批價未發藥" :icon="Pill" tone="amber" />
      <!-- 今日收入只有掛號批價與管理員看得到：其他角色服務層不回傳這筆資料 -->
      <UStatCard v-if="s.revenue" label="今日收入" :value="money(s.revenue.patientTotal)" :hint="`${s.revenue.receipts} 張收據・申報 ${s.revenue.nhiPoints.toLocaleString()} 點`" :icon="Coins" tone="emerald" />
    </section>

    <!-- 住院與藥品指標 -->
    <section class="grid grid-cols-2 gap-3 xl:grid-cols-4">
      <UStatCard label="住院中" :value="s.ipd.admitted" :hint="`今日待報到 ${s.ipd.reservedToday} 人`" :icon="BedDouble" />
      <UStatCard label="可用空床" :value="`${s.ipd.emptyBeds} / ${s.ipd.totalBeds}`" hint="不含清潔中、保留床" :icon="ClipboardCheck" tone="emerald" />
      <UStatCard label="逾時未給藥" :value="s.ipd.overdueMar" :hint="s.ipd.overdueMar ? '請護理站儘速處理' : '目前沒有逾時'" :icon="AlertTriangle" :tone="s.ipd.overdueMar ? 'red' : 'slate'" />
      <UStatCard label="缺貨或低於安全庫存" :value="s.lowStockDrugs" hint="門診藥局的藥品品項數" :icon="Package" :tone="s.lowStockDrugs ? 'amber' : 'slate'" />
    </section>

    <!-- 圖表 -->
    <section class="grid grid-cols-1 gap-4 lg:grid-cols-5">
      <UCard title="近 7 日門診人次" subtitle="不含退掛" class="lg:col-span-3">
        <UBarChart :data="trend" unit="人" :height="220" />
      </UCard>
      <UCard title="今日各科掛號" subtitle="不含退掛" class="lg:col-span-2">
        <UEmpty v-if="!s.byDept.length" title="今天還沒有掛號" />
        <!-- 類別少、只比大小：橫條最直接；數值以文字直接標示 -->
        <ul v-else class="space-y-2.5">
          <li v-for="d in s.byDept" :key="d.deptName" class="grid grid-cols-[4.5rem_1fr_2rem] items-center gap-2 text-sm">
            <span class="truncate text-slate-600">{{ d.deptName }}</span>
            <div class="h-3 rounded-r bg-slate-100">
              <div class="h-3 rounded-r bg-brand-600" :style="{ width: `${(d.count / deptMax) * 100}%` }" />
            </div>
            <span class="tabular text-right font-medium text-slate-700">{{ d.count }}</span>
          </li>
        </ul>
      </UCard>
    </section>
  </div>
  <!-- 資料回來前（或查詢失敗）不要整頁空白 -->
  <UQueryState v-else :loading="homeLoading" :ready="false" empty-title="首頁資料讀取失敗" empty-description="請重新整理頁面" :error="sError" />
</template>
