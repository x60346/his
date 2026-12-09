<script setup lang="ts">
import type { Tone } from '@/utils/labels'

// wrap：長句（例：不能作廢的原因）允許換行；一般標籤不換行
withDefaults(defineProps<{ tone?: Tone; label?: string; wrap?: boolean }>(), { tone: 'gray' })

const tones: Record<Tone, string> = {
  gray: 'bg-slate-100 text-slate-700',
  blue: 'bg-blue-100 text-blue-800',
  green: 'bg-emerald-100 text-emerald-800',
  yellow: 'bg-amber-100 text-amber-800',
  red: 'bg-red-100 text-red-800',
  purple: 'bg-violet-100 text-violet-800',
  cyan: 'bg-cyan-100 text-cyan-800',
}
</script>

<template>
  <span :class="['inline-flex items-center gap-1 rounded', wrap ? 'whitespace-normal' : 'whitespace-nowrap', 'px-1.5 py-0.5 text-xs font-medium', tones[tone]]">
    <slot>{{ label }}</slot>
  </span>
</template>
