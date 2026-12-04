<script setup lang="ts">
import type { Component } from 'vue'
import { Loader2 } from 'lucide-vue-next'

const props = withDefaults(
  defineProps<{
    variant?: 'primary' | 'secondary' | 'danger' | 'success' | 'ghost' | 'danger-ghost'
    size?: 'xs' | 'sm' | 'md'
    /** 切換鈕目前是「開」的狀態（例：護理站的「本班待辦」）：藍框藍字 */
    active?: boolean
    type?: 'button' | 'submit'
    icon?: Component
    loading?: boolean
    disabled?: boolean
    block?: boolean
  }>(),
  { variant: 'primary', size: 'md', type: 'button' },
)

const variants = {
  primary: 'bg-brand-600 text-white hover:bg-brand-700 shadow-sm',
  secondary: 'bg-white text-slate-700 border border-slate-300 hover:bg-slate-50 shadow-sm',
  danger: 'bg-red-600 text-white hover:bg-red-700 shadow-sm',
  success: 'bg-emerald-600 text-white hover:bg-emerald-700 shadow-sm',
  ghost: 'text-slate-600 hover:bg-slate-100',
  // 刪除、作廢這類不可逆的次要操作
  'danger-ghost': 'text-red-700 hover:bg-red-50',
}
const ACTIVE = 'bg-white text-brand-700 border border-brand-500 ring-1 ring-brand-500 shadow-sm'
// xs：表單旁的快速帶入小鈕（例：「現在」「同上次」）
const sizes = { xs: 'h-6 px-1.5 text-xs gap-1', sm: 'h-7 px-2.5 text-xs gap-1', md: 'h-9 px-3.5 text-sm gap-1.5' }
</script>

<template>
  <!-- 文字不換行（whitespace-nowrap、shrink-0）：按鈕高度固定（h-7／h-9），被擠時換行會讓字擠出按鈕外
       （看診操作列的「過號」曾被擠成直排）；空間不夠時應由外層換行整顆按鈕，不是把按鈕裡的字拆開 -->
  <button
    :type="props.type"
    :disabled="disabled || loading"
    :class="[
      'inline-flex shrink-0 items-center justify-center whitespace-nowrap rounded-md font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
      active ? ACTIVE : variants[variant],
      sizes[size],
      block && 'w-full',
    ]"
  >
    <Loader2 v-if="loading" :class="size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'" class="animate-spin" />
    <component :is="icon" v-else-if="icon" :class="size === 'md' ? 'h-4 w-4' : 'h-3.5 w-3.5'" />
    <slot />
  </button>
</template>
