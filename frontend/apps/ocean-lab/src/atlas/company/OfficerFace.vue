<script setup lang="ts">
import type { OfficerId } from './companyRules';
import EngravedFace from './EngravedFace.vue';
import { faces } from './faces';

defineProps<{ id: OfficerId; unknown?: boolean }>();
</script>

<template>
  <EngravedFace :name="id" :layers="faces[id]" :unknown="unknown" />
</template>
