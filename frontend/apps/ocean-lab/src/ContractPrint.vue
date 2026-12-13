<script setup lang="ts">
import type { ContractKind } from '@aos/trade-lab';
defineProps<{ kind: ContractKind }>();
// Uneven, interrupted hatch marks keep the linework legible at the size of a page heading.
const glints = Array.from(
  { length: 50 },
  (_, i) => 'M' + (((i * 149) % 570) - 14) + ' ' + (110 + ((i * 13) % 43)) + 'l' + (5 + ((i * 29) % 42)) + ' -1',
).join(' ');
const rays = Array.from({ length: 32 }, (_, i) => {
  const a = (i * Math.PI) / 31;
  const x = Math.cos(a),
    y = -Math.sin(a),
    r = 120 + (i % 6) * 13;
  return (
    'M' +
    (385 + 47 * x).toFixed(1) +
    ' ' +
    (83 + 47 * y).toFixed(1) +
    'L' +
    (385 + r * x).toFixed(1) +
    ' ' +
    (83 + r * y).toFixed(1)
  );
}).join(' ');
</script>
<template>
  <svg class="print" viewBox="0 0 568 155" fill="none" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
    <defs>
      <linearGradient id="notice-sky" x2="0" y2="1">
        <stop :stop-color="kind === 'warrant' ? '#3d6874' : '#93b4b1'" />
        <stop offset="1" :stop-color="kind === 'warrant' ? '#f0ae72' : '#ffe3a2'" />
      </linearGradient>
      <linearGradient id="notice-sea" x2="0" y2="1">
        <stop stop-color="#47868c" />
        <stop offset="1" stop-color="#114653" />
      </linearGradient>
      <g id="notice-fish" fill="#204b58" stroke="#10353f" stroke-linejoin="round">
        <path
          d="M-65 0Q-33-22 8-20L20-33 22-18Q44-14 68-3Q79-8 87-22L83 0 88 23Q73 8 68 4Q45 13 14 17L9 22 4 17Q-36 19-65 0Z"
        />
        <path d="M-63 1Q-17-1 7-5T68 1Q18 20-21 13Z" fill="#e1cf9c" />
        <path d="M-51 -3Q-12-19 38-9Q13-13 -6-10L-40-4" stroke="none" fill="#72aaa4" />
        <path d="M-39-10Q-27-1-38 10M-35-11Q-22-2-34 10M-22 0l32 11-21-13Z" />
        <circle cx="-48" cy="-3" r="3.5" fill="#ffdd90" />
        <circle cx="-48" cy="-3" r="1.5" fill="#1b3744" />
        <path v-for="i in 8" :key="i" :d="'M' + (24 + i * 4) + ' -6l-4 9'" stroke="#c3c6a9" opacity=".7" />
      </g>
    </defs>
    <path d="M0 0H568V108H0Z" fill="url(#notice-sky)" />
    <path :d="rays" stroke="#fbe8af" opacity=".38" stroke-width="1.1" />
    <circle cx="385" cy="83" r="43" fill="#ffe1a0" />
    <path
      d="M0 74 47 62 100 76 149 79 208 97 268 96 298 89 320 95 352 96 417 97 459 74 494 77 512 68 568 50V109H0Z"
      fill="#5a7878"
      opacity=".7"
    />
    <path d="m0 54 22 3 26 10 18-3 15 13 65 15 39 13H0ZM437 105l24-12 15 1 36-22 22-1 34-21v56Z" fill="#295561" />
    <path
      d="m8 58 32 9m-19-4 27 12 13-7m8 7 3 5 35 9m404-12 23-3 15-8m-58 24 24-9m-496 3 25 6 20-4m-9 5 87 9m354-7 12-4 20-1"
      stroke="#a9b49f"
    />
    <g fill="#183c48">
      <path d="M35 64 37 37H49L51 67ZM35 35 43 29 51 35ZM36 47H50V50H36Z" />
      <path
        d="m109 92 3-37 3 37m-5-25c-12 3-17-5-9-9 9-7 18-7 23-3 12 2 12 11 2 11Zm416 15 2-38 2 38m-5-21c-16-2-8-15 0-13 12-7 27 4 12 9Z"
      />
    </g>
    <path d="M39 39H47V44H39Z" fill="#f3d288" />
    <path d="M0 104Q115 100 189 105T365 104 568 103V155H0Z" fill="url(#notice-sea)" />
    <path d="m340 106 86 0-61 5 41 1-51 8 40-2-22 7 7-6-43 0 36-5-25-3Z" fill="#f4da9e" opacity=".68" />
    <path d="M0 116q45-13 111-2t99 1 81 0 148 5 142-6v41H0Z" fill="#245866" />
    <g v-if="kind === 'rescue'" stroke="#123b47" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round">
      <path d="M289 112 291 22M286 111 290 22" />
      <path d="m291 25c-24-9-46 17-70 5l-4 31c24 14 49-18 74-5Z" fill="#fff1ce" stroke-width="1" />
      <path
        d="M291 25Q276 20 255 29L253 45Q273 36 291 40ZM218 46Q231 54 253 45L252 60Q227 69 217 61Z"
        fill="#b13d2a"
        stroke="none"
      />
      <path d="m291 26-85 81m85-61 53 60" stroke-width="1.1" />
      <g fill="#163947">
        <circle cx="244" cy="86" r="6" />
        <path d="m232 109 5-15 12-3 5 17" />
        <circle cx="306" cy="76" r="6" />
        <path d="M300 107 299 84 310 83 317 111M305 90 317 81 325 63M302 88 290 93" stroke-width="5" />
        <circle cx="267" cy="91" r="5" />
        <path d="m261 110 0-12 13-1 6 15" />
      </g>
      <path d="M174 98Q257 117 360 95L341 119Q249 141 189 117Z" fill="#d69651" />
      <path d="M180 104Q263 122 355 101L339 121 201 125Z" fill="#142f3a" />
      <path d="M196 108Q273 125 351 106" stroke="#e9c985" stroke-width="2" />
      <path d="m219 94 60 39m30-30 50 30" stroke-width="4" />
      <path d="m267 125 25 14m56-12 19 11" stroke-width="7" />
    </g>
    <g v-else-if="kind === 'catch'">
      <use href="#notice-fish" transform="translate(331 55) rotate(-8) scale(-1 .97)" />
      <use href="#notice-fish" transform="translate(192 70) rotate(-17) scale(-.74 .74)" />
      <use href="#notice-fish" transform="translate(251 97) rotate(-6) scale(-.59 .59)" />
      <path
        d="M120 103q44-66 89-66m-87 55q25-42 57-47m29 54q44-75 151-77m-100 91q53-38 84-37m-190 42-19-13 17 2-6-17 18 15 5-8 7 13"
        stroke="#f0ddac"
        stroke-width="2"
      />
    </g>
    <g v-else stroke="#142f39" stroke-linejoin="round">
      <path d="M254 111 251 16M300 113 299 19M213 111V47M165 91l58 23" stroke-width="3" />
      <path d="M216 48 164 93 251 16 302 103 298 17 358 106M215 45 324 104 253 28 216 110 300 18 257 104" />
      <path d="M177 94Q269 119 365 90L346 116Q276 138 204 117Z" fill="#102f39" stroke-width="3" />
      <path d="M187 100Q278 123 357 96M219 114Q274 125 341 111" stroke="#e0b778" stroke-width="1.6" />
      <path
        d="M224 59 273 54Q268 69 283 91L218 97Q230 79 224 59ZM230 33 268 30Q265 44 274 51L225 55Q234 44 230 33ZM278 54 319 51Q314 68 329 85L285 90Q289 78 278 54ZM280 29 315 27Q313 41 320 47L278 50Q286 41 280 29ZM171 89 214 55 206 95ZM320 48 358 88 331 91Z"
        fill="#a74431"
        stroke-width="2"
      />
      <path
        d="m233 36 34-3m-36 30 39-5m14 0 32-3m-31-23 27-2m-72 39-7 22m15-23-1 24m9-24 6 21m40-26 8 20"
        stroke="#da8458"
        stroke-width="1.5"
      />
      <path d="m251 17-39-8 15 9-14 6 38 1Z" fill="#162d36" />
      <path d="M336 99h6m2-1h5" stroke="#ffd389" stroke-width="4" />
    </g>
    <path d="M0 129q41-10 90 0t99-4 104 5 104-2 76 3 95-5v29H0Z" fill="#0c3a49" />
    <path :d="glints" stroke="#ecd099" stroke-width="1.5" opacity=".72" />
    <path
      d="M95 35q10-2 14 5 4-9 13-9m-41-7q9 0 10 5 4-8 11-8m333 19q8-1 12 6 3-9 14-9m-39-12q7-3 11 3 3-6 10-6"
      stroke="#224552"
      stroke-width="2.2"
    />
  </svg>
</template>
<style scoped>
.print {
  display: block;
  width: 100%;
  height: auto;
}
</style>
