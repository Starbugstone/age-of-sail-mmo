<script setup lang="ts">
import { questSign, questWord, type QuestMark } from './questMark';
import './questMark.css';

defineProps<{ mark: QuestMark }>();
</script>
<template>
  <span class="quest-mark" role="img" :aria-label="questWord[mark]">{{ questSign[mark] }}</span>
</template>
