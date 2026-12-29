<script setup lang="ts">
import { computed, ref } from 'vue';
import type { Dashboard } from '../vpn';
import { money } from '../../../web-shared/vpn';

const props = defineProps<{ data: Dashboard }>();
const days = ref(7);
const capacity = computed(() => props.data.offers.reduce((total,o) => total + o.capacity, 0));
const occupied = computed(() => props.data.offers.reduce((total,o) => total + o.occupied, 0));
const usage = computed(() => capacity.value ? Math.min(100, Math.round(occupied.value * 100 / capacity.value)) : 0);
const series = computed(() => {
  const totals = new Map<string, number>();
  for (const order of props.data.orders) {
    if (order.status !== 'success') continue;
    const key = new Date(order.createdAt).toDateString();
    totals.set(key, (totals.get(key) || 0) + Number(order.amount));
  }
  return Array.from({length: days.value}, (_,i) => {
    const day = new Date();
    day.setDate(day.getDate() - days.value + 1 + i);
    return { day: (day.getMonth()+1) + '/' + day.getDate(), total: totals.get(day.toDateString()) || 0 };
  });
});
const peak = computed(() => Math.max(1, ...series.value.map(d=>d.total)));
</script>
<template>
  <section class="trends">
    <div class="v-card v-stack">
      <div class="v-head"><h2>成交趋势</h2>
        <div class="v-row"><button v-for="n in [7,30]" :key="n" class="v-btn" :class="{action:n===days}" @click="days=n">{{ n }} 天</button></div>
      </div>
      <div class="bars">
        <div v-for="(item,i) in series" :key="item.day" class="bar" :title="item.day + ' · ' + money(item.total)" tabindex="0">
          <span>{{ item.day }} · {{ money(item.total) }}</span>
          <i :style="{height: (item.total / peak * 100) + '%'}"></i>
          <small v-if="days===7 || i%6===0">{{ item.day }}</small>
        </div>
      </div>
    </div>
    <div class="v-card capacity">
      <h2>销售名额</h2>
      <div class="capacity-body">
        <div class="ring" :style="{ '--used':usage + '%' }"><strong>{{ usage }}%</strong></div>
        <div>已占用 {{ occupied }} 份<small>总容量 {{ capacity }} 份</small><small>可用 {{ Math.max(0, capacity - occupied) }} 份</small></div>
      </div>
    </div>
  </section>
</template>
<style scoped>
.trends { display:none }
html[data-layout="cloud"] .trends { display:grid; grid-template-columns:minmax(0,1.8fr) minmax(300px,1fr); gap:16px }
.bars { display:flex; align-items:end; height:120px; margin:16px 0 24px; border-bottom:1px solid var(--border); background:repeating-linear-gradient(0deg,transparent 0 29px,var(--border) 29px 30px) }
.bar { flex:1; display:flex; position:relative; justify-content:center; align-items:end; height:100% }
.bar i { width:58%; max-width:42px; min-height:2px; background:linear-gradient(#3570ff,#639bff); border-radius:5px 5px 0 0 }
.bar small { position:absolute; top:104%; font-size:12px }
.bar span { display:none; position:absolute; top:-20px; z-index:1; white-space:nowrap; padding:3px 8px; background:var(--text); color:var(--surface); border-radius:6px }
.bar:is(:hover,:focus) span { display:block }
.bar:nth-child(-n+5) span { left:0 }
.bar:nth-last-child(-n+5) span { right:0; left:auto }
.capacity { display:flex; flex-direction:column; gap:14px }
.capacity-body { flex:1; display:flex; align-items:center; justify-content:space-evenly; gap:14px; flex-wrap:wrap }
.ring { border-radius:50%; width:124px; aspect-ratio:1; background:conic-gradient(var(--primary) var(--used),var(--surface-soft) 0); padding:14px }
.ring strong { display:grid; place-items:center; height:100%; background:var(--surface); border-radius:50%; font-size:24px }
@media(max-width:1080px){html[data-layout="cloud"] .trends { grid-template-columns: minmax(0,1fr) }}
</style>
