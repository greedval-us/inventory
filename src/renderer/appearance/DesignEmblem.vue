<script setup lang="ts">
import type { Appearance } from '../../shared/inventoryApi';

withDefaults(defineProps<{ design: Appearance['designTheme']; size?: number }>(), { size: 48 });
</script>

<template>
  <img v-if="design === 'standard'" data-design-emblem="standard" src="/inventory-icon.png"
    :width="size" :height="size" alt="" aria-hidden="true" draggable="false" />
  <svg v-else :data-design-emblem="design" viewBox="0 0 64 64" :width="size" :height="size"
    fill="none" aria-hidden="true" focusable="false">
    <g v-if="design === 'cyberpunk'">
      <!-- A cut silicon die with an offset contact rail and a lightning trace. -->
      <path fill="#071b24" stroke="#4af2e3" stroke-width="2" d="M4 19 18 5h35v6h7v36L48 59H13V48H6V34H2V23h7v-4Z" />
      <path fill="#ffec32" d="M11 19 21 9h32v6h4v24h-6v8L43 55H17v-9h-7V29h5v-5h-4Z" />
      <path fill="#132637" d="M17 21 24 14h22l6 5v16l-6 6v6H23l-7-7V28h6v-7Z" />
      <path fill="#4af2e3" d="M34 16h10L33 29h10L23 46l7-14h-8Z" />
      <path stroke="#ff497e" stroke-width="3" d="M3 39h10m38-15h11M39 52h13" />
      <path stroke="#18303a" stroke-width="2" d="M20 49v4m5-4v4m5-4v4" />
    </g>
    <g v-else-if="design === 'witcher'">
      <!-- Faceted silver wolf pendant, with oxidised recesses and garnet eyes. -->
      <path fill="#273039" stroke="#aeb8ba" stroke-width="2" stroke-linejoin="round"
        d="m4 6 19 9 9-5 9 5 19-9-4 20 5 4-10 9 3 2-12 6-6 12h-8l-6-12-12-6 3-2-10-9 5-4Z" />
      <path fill="#d9ddd5" d="m7 9 15 10-10 3Zm50 0-5 13-10-3ZM10 24l14-6-5 12 10 5-5 6-6-8-8-3-4-2Zm44 0 4 4-5 3-7 2-6 8-5-6 10-5-5-12Z" />
      <path fill="#87979b" d="m32 13 8 6-8 15-8-15ZM13 34l6 2 6 9 4 3-2 4-6-8-7-4Zm38 0-1 6-7 4-6 8-2-4 4-3 6-9Z" />
      <path fill="#e5ece5" d="m32 25 5 14-2 8 4-4-4 12h-6l-4-12 4 4-2-8Z" />
      <path fill="#172027" d="m27 46 5-2 5 2-5 5Z" />
      <path fill="#d64c41" d="m16 25 10 4 2 3-10-3Zm32 0-2 4-10 3 2-3Z" />
    </g>
    <g v-else-if="design === 'sith'">
      <!-- Paired energy blades flank a dark, split-facet obsidian crest. -->
      <path fill="#29161d" stroke="#e45664" stroke-width="1.6" d="m32 3 25 10-3 32-22 16L10 45 7 13Z" />
      <path fill="#121019" d="m32 7 20 9-2 26-18 14-18-14-2-26Z" />
      <path fill="#ee4355" d="m12 10 5 5 6 23-3 2-7-24Zm40 0-1 6-7 24-3-2 6-23Z" />
      <path stroke="#ffbbc3" stroke-width="1.5" d="m14 14 7 23m29-23-7 23" />
      <path fill="#bc3047" d="m32 13 12 14-4 8-8-5-8 5-4-8Z" />
      <path fill="#793344" d="m21 34 8 4 3-5 3 5 8-4-4 12-7 7-7-7Z" />
      <path fill="#eec2bf" d="m32 18 1.5 9-1.5 4-1.5-4ZM21 40l3-1 2 5-3 1Zm22 0-2 5-3-1 2-5Z" />
      <path fill="#120e15" d="m26 40 5 2-2 2Zm12 0-3 4-2-2Z" />
    </g>
    <g v-else-if="design === 'harry-potter'">
      <!-- A gilt-bound open spellbook and a little hand-plotted star chart. -->
      <path fill="#51243c" stroke="#d5a95b" stroke-width="2" stroke-linejoin="round"
        d="M4 24q12-5 27 1 15-8 28-3l2 29q-15-2-29 7Q18 50 4 52Z" />
      <path fill="#e7c57f" d="M7 22q11-4 23 3v27q-11-7-23-6Zm26 3q12-8 23-7l1 27q-12 0-24 7Z" />
      <path fill="#fbdfa3" d="M10 21q11-1 19 5l-1 22q-7-5-16-5Zm25 5q7-6 17-7l-1 23q-10 2-16 7Z" />
      <path d="m15 29 9 3m-9 4 7 2m17-2 5-5 5 1" stroke="#85603f" stroke-width="2" stroke-linecap="round" />
      <path fill="#8c4250" d="m37 43 6-3v15l-4-2-2 3Z" />
      <path fill="#6d384e" stroke="#f8ce78" stroke-width="1.5" d="m30 3 2.4 6.8 6.6 2.3-6.6 2.2L30 21l-2.2-6.7-6.8-2.2 6.8-2.3Z" />
      <path d="m9 16 7-7 5 2m19 2 7-6 7 3" stroke="#bb924f" stroke-width="1.4"/>
      <path fill="#eed79a" d="m8 13 3 3-3 3-3-3Zm8-6 2 2-2 2-2-2Zm31-3 3 3-3 3-3-3Zm7 5 2 2-2 2-2-2Z" />
    </g>
    <g v-else-if="design === 'mass-effect'">
      <!-- A survey frigate in a banked turn, crossing its own orbital track. -->
      <ellipse cx="32" cy="34" rx="29" ry="13" transform="rotate(-32 32 34)" stroke="#80b9d5" stroke-width="2.2" />
      <path fill="#192f49" stroke="#93c5dd" stroke-width="1.6" stroke-linejoin="round"
        d="m51 5-5 25 4 14-4 3-8-8-10 8-4 9-6-3 1-8-9 1-3-5 12-5 10-10-9-5 3-4 14 1Z" />
      <path fill="#dee9ea" d="m49 9-9 22-12 11-8 2 9-10Z" />
      <path fill="#748c9f" d="m24 19 13 1-5 6-10-5Zm19 11 5 13-2 1-8-9Zm-22 9-9 5 7-1 6-3Z" />
      <path fill="#e66d43" d="m39 17 7-6-5 9-6 6Z" />
      <path fill="#48deee" d="m18 46-9 9 12-6Zm7 5-3 8 6-7Z" />
      <path d="m6 32 5-3m42-12 4-2" stroke="#9ce6ec" stroke-width="2" stroke-linecap="round" />
    </g>
  </svg>
</template>
