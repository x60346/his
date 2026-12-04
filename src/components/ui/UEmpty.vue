<script setup lang="ts">
import type { Component } from 'vue'
import { Inbox } from 'lucide-vue-next'

// compact：分頁、面板裡的小空白框（一行字），不放圖示
defineProps<{ title?: string; description?: string; icon?: Component; compact?: boolean }>()
</script>

<template>
  <div v-if="compact" class="rounded-md border border-slate-200 px-3 py-4 text-center text-sm text-slate-400">
    {{ title ?? '沒有資料' }}<span v-if="description" class="mt-1 block text-xs">{{ description }}</span>
    <div v-if="$slots.default" class="mt-2"><slot /></div>
  </div>
  <div v-else class="flex flex-col items-center justify-center px-4 py-12 text-center">
    <component :is="icon ?? Inbox" class="h-10 w-10 text-slate-300" />
    <p class="mt-3 text-sm font-medium text-slate-600">{{ title ?? '沒有資料' }}</p>
    <p v-if="description" class="mt-1 text-xs text-slate-500">{{ description }}</p>
    <div v-if="$slots.default" class="mt-4"><slot /></div>
  </div>
</template>
