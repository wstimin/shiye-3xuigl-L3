<script setup lang="ts">
import { emblem } from './branding';
import { ref, watch } from 'vue';
const props = defineProps<{ src?: string; name?: string }>();
const failed = ref(false);
watch(() => props.src, () => { failed.value = false; });
</script>
<template>
  <span class="brand-emblem" role="img" :aria-label="(name || '十夜') + '品牌标识'">
    <img v-if="src && !failed" :src="src" alt="" @error="failed = true" />
    <svg v-else viewBox="0 0 40 40" aria-hidden="true"><path :d="emblem" fill="currentColor" /></svg>
  </span>
</template>
