<template>
  <svg class="network-art" aria-hidden="true" viewBox="0 0 560 300" fill="none" preserveAspectRatio="xMaxYMid slice">
    <g stroke="currentColor" stroke-width=".7">
      <path v-for="i in 23" :key="i" :d="'M-15 '+(204+i*4)+' Q130 '+(80+i*10)+' 300 '+(211+i*3)+' T600 90'" opacity=".25" />
      <g transform="translate(485,161) rotate(-26)">
        <circle r="158" fill="currentColor" fill-opacity=".06" />
        <ellipse v-for="i in 14" :key="i" :rx="i*11" ry="158" opacity=".29" />
        <ellipse v-for="i in 14" :key="i" rx="158" :ry="i*11" opacity=".24" />
      </g>
      <path d="M350 80Q466 22 552 164M350 80Q346 217 485 264M485 264Q394 151 550 84" stroke-width="1.4" />
    </g>
    <g v-for="(p,i) in [[350,80],[552,164],[485,264],[550,84]]" :key="i" fill="white">
      <circle :cx="p[0]" :cy="p[1]" r="11" opacity=".2"/><circle :cx="p[0]" :cy="p[1]" r="4"/>
    </g>
  </svg>
</template>
<style scoped>
.network-art { position:absolute; inset:0; width:100%; height:100%; pointer-events:none; color:#c4e7ff; z-index:-1 }
</style>
