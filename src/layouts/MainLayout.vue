<script setup lang="ts">
// 主版面：側邊選單（依角色過濾）、頂端列、展示資料過期提示。
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { AlertTriangle, Eye, Hospital, KeyRound, Lock, LogOut, Menu, RotateCcw, X } from 'lucide-vue-next'
import { UButton, UDialog } from '@/components/ui'
import { appRoutes, menuGroups } from '@/router/routes'
import { authApi, codeApi, dbVersion, masterApi, storageIssue, storageMode, type CodeView } from '@/services'
import { errorMessage } from '@/composables/useService'
import { isNavigationFailure } from 'vue-router'
import type { Role } from '@/types'
import { useAuth } from '@/stores/auth'
import { useUi } from '@/stores/ui'
import { roleLabel } from '@/utils/labels'
import { toRoc, weekdayLabel } from '@/utils/date'
import { useToday } from '@/composables/useClock'
import { useIdleLock } from '@/composables/useIdleLock'
import LockScreen from '@/components/LockScreen.vue'
import ForcePasswordScreen from '@/components/ForcePasswordScreen.vue'
import PasswordChangeForm from '@/components/PasswordChangeForm.vue'

const auth = useAuth()
const ui = useUi()
const route = useRoute()
const router = useRouter()

// 選單直接由路由表產生，並以「與路由守衛相同」的 canAccess 過濾，兩邊不會對不上
const menu = computed(() =>
  menuGroups
    .map((group) => ({
      group,
      items: appRoutes.filter((r) => r.meta?.group === group && auth.canAccess(r.meta.roles, r.meta.permission)),
    }))
    .filter((g) => g.items.length),
)

// 管理員可以進入所有頁面，但臨床操作由服務層擋下（requireUser 不再對管理員放行）。
// 進入「沒有開放給管理員角色」的頁面時先提示，免得按了按鈕才發現不能做
const adminViewOnly = computed(() => auth.user?.role === 'admin' && !!route.meta.roles?.length && !route.meta.roles.includes('admin'))
const viewOnlyRoles = computed(() => route.meta.roles?.map((r) => roleLabel[r]).join('、') ?? '')

const mobileOpen = ref(false)
watch(() => route.fullPath, () => (mobileOpen.value = false))

// 登入在背景失效（帳號被停用、資料被匯入或重置）：路由守衛只在換頁時檢查，這裡直接帶回登入頁，
// 不然畫面停在原頁、各區塊只剩「請先登入」，看起來像壞掉。
// 不記原本的頁面：下一個登入的可能是別人，帶他回上一位的頁面反而會看到「沒有權限」
watch(
  () => auth.user,
  (u) => {
    if (!u && route.name !== 'login') router.replace({ name: 'login' })
  },
)

// 急救進行中：全院畫面上方紅色橫幅（資料一變就重查，另外每 30 秒查一次；點了到那位病人的「急救」分頁）
const codes = ref<CodeView[]>([])
async function loadCodes() {
  if (!auth.user) return void (codes.value = [])
  try {
    codes.value = await codeApi.activeCodes()
  } catch {
    codes.value = []
  }
}
watch([dbVersion, () => auth.user?.id], loadCodes, { immediate: true })
const codeTimer = setInterval(loadCodes, 30000)
onUnmounted(() => clearInterval(codeTimer))
function openCode(c: CodeView) {
  const role = auth.user?.role
  if (role === 'doctor') router.push({ name: 'ipd', query: { admission: c.admissionId, tab: 'code' } })
  else router.push({ name: 'nursing', query: { ward: c.ward, admission: c.admissionId, tab: 'code' } })
}

// 展示資料過期提示（dbVersion 變動時重新判斷，例如重置之後）
const seed = computed(() => (dbVersion.value, masterApi.seedInfo()))
const resetting = ref(false)
async function resetData() {
  const ok = await ui.confirm({
    title: '重置展示資料',
    message: '所有資料將還原為「以今天為基準」的初始展示資料，目前的操作紀錄會被清除。',
    okText: '重置',
    danger: true,
  })
  if (!ok) return
  resetting.value = true
  try {
    await masterApi.resetDemoData()
    ui.toast.success('已重置為今天的展示資料')
  } catch (e) {
    ui.toast.error(e instanceof Error ? e.message : '重置失敗')
  } finally {
    resetting.value = false
  }
}

async function logout() {
  await auth.logout()
  router.push({ name: 'login' })
}

// ---------- 切換作業角色（多角色帳號） ----------
// 先回首頁再切換：現在這頁換了角色可能不能用；離開有未儲存內容的頁面（例：看診）會先問，取消就不切換
const switching = ref(false)
async function onSwitchRole(role: Role) {
  if (!auth.user || role === auth.user.role) return
  // 已經在首頁就不必導覽（推同一頁會回報「重複導覽」失敗，被誤當成取消）
  if (route.name !== 'home' && isNavigationFailure(await router.push({ name: 'home' }))) return
  switching.value = true
  try {
    const u = await auth.switchRole(role)
    ui.toast.success(`已切換為「${roleLabel[u.role]}」`)
  } catch (e) {
    ui.toast.error(errorMessage(e))
  } finally {
    switching.value = false
  }
}
// 管理員拿掉了這個分頁正在用的角色：服務層已改用帳號的第一個角色，這裡說一次，免得選單突然變了不知道為什麼
watch(
  () => auth.user?.role,
  (now, before) => {
    if (now && before && now !== before && !switching.value && authApi.roleFellBack()) ui.toast.warning(`你原本使用的角色已被管理員移除，目前以「${roleLabel[now]}」身分使用`)
  },
)

// 變更自己的密碼（右上角）
const pwOpen = ref(false)

// 閒置鎖定：倒數提醒、鎖定畫面
const idle = useIdleLock()

// 頂端日期跟著時鐘走，跨過午夜會自動換日
const todayStr = useToday()
const dateText = computed(() => `${toRoc(todayStr.value)}（${weekdayLabel(todayStr.value)}）`)
</script>

<template>
  <div class="flex h-full">
    <!-- 手機版遮罩 -->
    <div v-if="mobileOpen" class="fixed inset-0 z-30 bg-slate-900/40 lg:hidden" @click="mobileOpen = false" />

    <aside
      :class="[
        'fixed inset-y-0 left-0 z-40 flex w-56 flex-col bg-slate-900 text-slate-300 transition-transform lg:static lg:translate-x-0',
        mobileOpen ? 'translate-x-0' : '-translate-x-full',
      ]"
    >
      <div class="flex h-14 items-center gap-2 px-4 text-white">
        <Hospital class="h-6 w-6 text-brand-400" />
        <span class="font-semibold tracking-wide">HIS 展示系統</span>
        <button class="ml-auto lg:hidden" aria-label="關閉選單" @click="mobileOpen = false"><X class="h-5 w-5" /></button>
      </div>
      <nav class="flex-1 space-y-4 overflow-y-auto px-2 py-3">
        <div v-for="g in menu" :key="g.group">
          <div class="px-2 pb-1 text-[11px] font-medium uppercase tracking-wider text-slate-500">{{ g.group }}</div>
          <!-- 目前這頁：實色底；其他：滑過變深（分開寫，不用 ! 蓋掉 hover） -->
          <RouterLink v-for="item in g.items" :key="String(item.name)" v-slot="{ href, navigate, isExactActive }" :to="{ name: item.name }" custom>
            <a :href="href" :aria-current="isExactActive ? 'page' : undefined" :class="['flex items-center gap-2.5 rounded-md px-2.5 py-2 text-sm', isExactActive ? 'bg-brand-600 text-white' : 'hover:bg-slate-800 hover:text-white']" @click="navigate">
              <component :is="item.meta?.icon" class="h-4 w-4" />
              {{ item.meta?.title }}
            </a>
          </RouterLink>
        </div>
      </nav>
      <div class="border-t border-slate-800 px-4 py-3 text-xs text-slate-500">所有資料皆為虛構，僅供展示</div>
    </aside>

    <div class="flex min-w-0 flex-1 flex-col">
      <header class="no-print flex h-14 shrink-0 items-center gap-3 border-b border-slate-200 bg-white px-4">
        <button class="rounded p-1.5 text-slate-500 hover:bg-slate-100 lg:hidden" aria-label="開啟選單" @click="mobileOpen = true">
          <Menu class="h-5 w-5" />
        </button>
        <h1 class="truncate text-base font-semibold text-slate-800">{{ route.meta.title }}</h1>
        <span class="hidden text-sm text-slate-500 sm:inline">{{ dateText }}</span>
        <div class="ml-auto flex items-center gap-3">
          <div class="text-right leading-tight">
            <div class="text-sm font-medium text-slate-800">{{ auth.user?.name }}</div>
            <!-- 多角色：角色名稱就是切換選單 -->
            <select
              v-if="auth.user && auth.user.roles.length > 1"
              :value="auth.user.role"
              :disabled="switching"
              aria-label="切換作業角色"
              class="cursor-pointer rounded border-0 bg-transparent p-0 pr-5 text-right text-xs text-brand-700 focus-visible:ring-2 focus-visible:ring-brand-500"
              @change="(e) => { const el = e.target as HTMLSelectElement; const v = el.value as Role; el.value = auth.user!.role; onSwitchRole(v) }"
            >
              <option v-for="x in auth.user.roles" :key="x" :value="x">{{ roleLabel[x] }}</option>
            </select>
            <div v-else class="text-xs text-slate-500">{{ auth.user ? roleLabel[auth.user.role] : '' }}</div>
          </div>
          <!-- 密碼快到期（提醒期內）：點了直接開變更密碼 -->
          <button v-if="auth.user?.passwordDaysLeft" type="button" class="rounded bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800 hover:bg-amber-200" title="密碼快到期，點此變更" @click="pwOpen = true">密碼 {{ auth.user.passwordDaysLeft }} 天後到期</button>
          <UButton variant="ghost" size="sm" :icon="KeyRound" title="變更密碼" @click="pwOpen = true"><span class="hidden sm:inline">變更密碼</span></UButton>
          <UButton variant="ghost" size="sm" :icon="LogOut" @click="logout">登出</UButton>
        </div>
      </header>

      <!-- 存不進去：一直顯示，不能讓人以為資料有存下來。原因要說對——空間滿和瀏覽器不允許的處理方式完全不同 -->
      <div v-if="storageMode === 'memory'" class="no-print flex items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800" role="alert">
        <AlertTriangle class="h-4 w-4 shrink-0" />
        <span v-if="storageIssue === 'full'"><b>資料不會被保存。</b>瀏覽器儲存空間已滿，目前以暫存模式運作：從現在起的操作，在重新整理或關閉分頁後都會消失。請管理員到「系統管理 → 展示資料」匯出備份後重置，或清除本網站的資料。</span>
        <span v-else><b>資料不會被保存。</b>這個瀏覽器不允許網站儲存資料（例如隱私設定或部分無痕模式），目前以暫存模式運作，重新整理或關閉分頁後所有操作都會消失。</span>
      </div>
      <div v-if="seed.stale" class="no-print flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-900">
        展示資料建立於 {{ seed.seededAt }}，今日的候診、住院給藥等情境可能已不連貫。
        <UButton size="sm" variant="secondary" :icon="RotateCcw" :loading="resetting" @click="resetData">重置為今天</UButton>
      </div>

      <button v-for="c in codes" :key="c.id" type="button" class="no-print flex w-full items-center gap-2 border-b border-red-700 bg-red-600 px-4 py-2 text-left text-sm font-semibold text-white hover:bg-red-700" role="alert" @click="openCode(c)">
        <AlertTriangle class="h-4 w-4 shrink-0" />
        急救進行中：{{ c.ward }} {{ c.bedNo }} {{ c.patientName }}・{{ c.startedAt.slice(11, 16) }} 開始（{{ c.minutes }} 分鐘）{{ c.leaderName ? `・${c.leaderName}帶領` : '・還沒有醫師帶領' }}
        <span class="ml-auto text-xs font-normal underline">前往急救紀錄</span>
      </button>
      <div v-if="adminViewOnly" class="no-print flex items-center gap-2 border-b border-sky-200 bg-sky-50 px-4 py-2 text-sm text-sky-900" role="status">
        <Eye class="h-4 w-4 shrink-0" />
        <span><b>唯讀</b>：系統管理員只能檢視此頁，要操作請改用{{ viewOnlyRoles }}帳號登入。</span>
      </div>
      <main class="min-h-0 flex-1 overflow-y-auto p-4 lg:p-6">
        <RouterView />
      </main>
    </div>

    <!-- 鎖定前倒數：只有點擊或按鍵算「還在用」，滑鼠滑過不算 -->
    <div v-if="idle.warning.value" class="no-print fixed bottom-4 left-1/2 z-[70] flex -translate-x-1/2 items-center gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm text-amber-900" role="alert">
      <Lock class="h-4 w-4 shrink-0" />
      <span>閒置過久，<b class="tabular">{{ idle.secondsLeft.value }}</b> 秒後鎖定畫面</span>
      <UButton size="sm" @click="idle.stayActive">繼續使用</UButton>
    </div>
    <UDialog v-model="pwOpen" title="變更密碼" size="sm">
      <p class="mb-3 text-xs text-slate-500">變更後，其他已登入你帳號的分頁會被登出（密碼外洩時，改密碼就能把別人踢出去）。</p>
      <PasswordChangeForm v-if="pwOpen" @done="pwOpen = false" />
    </UDialog>
    <LockScreen v-if="auth.lockedAt" />
    <ForcePasswordScreen v-else-if="auth.user?.mustChangePassword || auth.user?.passwordExpired" />
  </div>
</template>
