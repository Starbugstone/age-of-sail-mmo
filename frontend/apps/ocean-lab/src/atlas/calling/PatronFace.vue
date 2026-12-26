<script setup lang="ts">
import EngravedFace from '../company/EngravedFace.vue';
import { patronFaces } from './patronFaces';

defineProps<{ id: string }>();
</script>

<template>
  <EngravedFace :name="'patron-' + id" :layers="patronFaces[id] ?? []" />
</template>
