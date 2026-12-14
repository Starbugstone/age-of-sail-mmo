<script setup lang="ts">
import { computed, useId } from 'vue';

const props = defineProps<{
  label: string;
  type: 'email' | 'password' | 'text';
  autocomplete: string;
  hint?: string;
  error?: string | undefined;
  minlength?: number;
  maxlength?: number;
}>();
const value = defineModel<string>({ required: true });
const id = useId();
const describedBy = computed(
  () => [props.hint ? `${id}-hint` : '', props.error ? `${id}-error` : ''].filter(Boolean).join(' ') || undefined,
);
</script>

<template>
  <label :for="id">
    {{ label }}
    <span v-if="hint" :id="`${id}-hint`" class="hint">{{ hint }}</span>
    <input
      :id="id"
      v-model="value"
      :type="type"
      :autocomplete="autocomplete"
      :minlength="minlength"
      :maxlength="maxlength"
      :aria-invalid="error ? 'true' : undefined"
      :aria-describedby="describedBy"
      :spellcheck="type === 'text' ? undefined : false"
      :autocapitalize="type === 'text' ? 'words' : 'off'"
      required
    />
    <span v-if="error" :id="`${id}-error`" class="field-error">{{ error }}</span>
  </label>
</template>
