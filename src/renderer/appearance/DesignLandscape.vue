<script setup lang="ts">
import type { Appearance } from '../../shared/inventoryApi';

defineProps<{ design: Appearance['designTheme'] }>();
</script>

<template>
  <span aria-hidden="true" class="design-landscape" :data-landscape="design"></span>
</template>

<style scoped>
.design-landscape {
  display: block; aspect-ratio: 9 / 4;
  background-image: url('/design-atlas.jpg'); background-repeat: no-repeat; background-size: 200% 300%;
}
[data-landscape="standard"] { background-position: left top; }
[data-landscape="cyberpunk"] { background-position: right top; }
[data-landscape="witcher"] { background-position: left center; }
[data-landscape="sith"] { background-position: right center; }
[data-landscape="harry-potter"] { background-position: left bottom; }
[data-landscape="mass-effect"] { background-position: right bottom; }
</style>
