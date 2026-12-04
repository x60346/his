<script setup lang="ts">
// 提示框：同一種提醒同一種樣子（顏色只代表意思，外框、圓角、內距、字級一律相同）
//   amber 注意、待處理 / red 危險、被擋下、危急 / sky 說明、資訊 / violet 藥事、流程提醒 / emerald 完成、正常 / indigo 值班、交班 / slate 中性備註
// 版面（flex、間距、外距）由使用處加 class；顏色、邊框、內距不要在使用處再蓋
export type NoticeTone = 'amber' | 'red' | 'sky' | 'violet' | 'emerald' | 'indigo' | 'slate'
withDefaults(defineProps<{ tone?: NoticeTone }>(), { tone: 'amber' })

const tones: Record<NoticeTone, string> = {
  amber: 'border-amber-300 bg-amber-50 text-amber-900',
  red: 'border-red-300 bg-red-50 text-red-900',
  sky: 'border-sky-300 bg-sky-50 text-sky-900',
  violet: 'border-violet-300 bg-violet-50 text-violet-900',
  emerald: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  indigo: 'border-indigo-300 bg-indigo-50 text-indigo-900',
  slate: 'border-slate-200 bg-slate-50 text-slate-700',
}
</script>

<template>
  <div :class="['rounded-md border px-3 py-2 text-sm', tones[tone]]">
    <slot />
  </div>
</template>
