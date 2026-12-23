<script setup lang="ts">
/** The captain in a brass medallion, in the clothes chosen ashore (port/appearance.ts). */
import { computed, useId } from 'vue';
import { resolveLook, type CaptainLook } from '../port/appearance';

const props = defineProps<{ look: CaptainLook }>();
const worn = computed(() => resolveLook(props.look));
const id = useId();
const face = computed(() =>
  worn.value.female
    ? 'M33 40c0 13 6 25 15 27 9-2 15-14 15-27 0-10-6-16-15-16s-15 6-15 16Z'
    : 'M32 40c0 11 3 19 8 24 5 4 11 4 16 0 5-5 8-13 8-24 0-10-6-16-16-16s-16 6-16 16Z',
);
</script>

<template>
  <svg class="portrait" viewBox="0 0 96 96" aria-hidden="true">
    <defs>
      <radialGradient :id="id + 'sky'" cx=".32" cy=".2" r="1">
        <stop stop-color="#f7cd8b" />
        <stop offset=".42" stop-color="#a9674f" />
        <stop offset="1" stop-color="#1d3344" />
      </radialGradient>
      <linearGradient :id="id + 'side'">
        <stop stop-color="#ffe9bd" stop-opacity=".34" />
        <stop offset=".42" stop-color="#ffe9bd" stop-opacity="0" />
        <stop offset=".55" stop-color="#180a1c" stop-opacity="0" />
        <stop offset="1" stop-color="#180a1c" stop-opacity=".5" />
      </linearGradient>
      <linearGradient :id="id + 'brim'" y2="1" x2="0">
        <stop stop-color="#35302f" />
        <stop offset="1" stop-color="#110e10" />
      </linearGradient>
      <clipPath :id="id + 'round'"><circle cx="48" cy="48" r="47" /></clipPath>
    </defs>
    <g :clip-path="`url(#${id}round)`">
      <rect width="96" height="96" :fill="`url(#${id}sky)`" />
      <path d="M0 62q24-5 48 0t48-1v36H0Z" fill="#1a3a48" opacity=".75" />
      <g :fill="worn.hair">
        <path v-if="worn.queue" d="M60 40c10 6 13 20 10 36-2 5-6 4-8 0 2-12 0-20-6-26Z" />
        <path
          :d="
            worn.female
              ? 'M30 36c-5 14-6 28-2 38l12-6 16 0 12 6c4-10 3-24-2-38l-18-14Z'
              : 'M30 34c-3 8-3 17 0 24l6-4h24l6 4c3-7 3-16 0-24l-18-12Z'
          "
        />
      </g>
      <path d="M40 56h16v18H40Z" :fill="worn.skin" />
      <path d="M40 60c5 7 11 7 16 0v14H40Z" fill="#240d12" opacity=".34" />
      <path d="M2 100c1-17 12-25 36-32l10 8 10-8c24 7 35 15 36 32Z" :fill="worn.coat" />
      <path
        d="M38 68c-2 10 2 22 8 32H26c2-12 5-22 12-32Zm20 0c2 10-2 22-8 32h20c-2-12-5-22-12-32Z"
        fill="#0a1018"
        opacity=".26"
      />
      <path d="M38 68c-6 9-9 20-10 32m30-32c6 9 9 20 10 32" fill="none" stroke="#e8bf68" stroke-width="1.7" />
      <path d="M8 84c4-7 11-9 19-9l-2 8c-6 0-12 1-16 6Zm80 0c-4-7-11-9-19-9l2 8c6 0 12 1 16 6Z" fill="#dcae55" />
      <path d="M39 67h18l3 10-7 4 2 19H41l2-19-7-4Z" fill="#f7f0dd" />
      <path d="M43 80l5-7 5 7m-9 3 1 14m7-14-1 14" fill="none" stroke="#a99b83" stroke-width="1.3" />
      <path :d="face" :fill="worn.skin" />
      <path
        v-if="worn.beard"
        d="M32 43c0 12 3 19 8 23 5 4 11 4 16 0 5-4 8-11 8-23-2 6-4 9-7 10-5-3-13-3-18 0-3-1-5-4-7-10Zm11 14c3-1 7-1 10 0-2 3-8 3-10 0Z"
        :fill="worn.hair"
        fill-rule="evenodd"
      />
      <path :d="face" :fill="`url(#${id}side)`" />
      <path
        v-if="!worn.beard"
        d="M43 57.500c3 1.5 7 1.5 10 0-2 3.5-8 3.5-10 0Z"
        :fill="worn.female ? '#a8413c' : '#8f4a3d'"
      />
      <path
        d="M48 41c-1 5-3 8-2 9.5 1 1 3 1 4.5.2"
        fill="none"
        stroke="#3a1512"
        stroke-opacity=".5"
        stroke-width="1.4"
        stroke-linecap="round"
      />
      <path d="M36.5 42.500q4.2-3.2 7.5 0-3.6 2.2-7.5 0Zm15.5 0q4.2-3.2 7.5 0-3.6 2.2-7.5 0Z" fill="#fbf2e4" />
      <g fill="#22130f">
        <circle cx="40.6" cy="42.3" r="1.7" />
        <circle cx="56" cy="42.3" r="1.7" />
      </g>
      <path
        d="M35 39q4.5-3.6 9.5-1m7 0q5-2.6 9.5 1"
        fill="none"
        :stroke="worn.hair"
        stroke-width="2"
        stroke-linecap="round"
      />
      <template v-if="worn.hat">
        <path d="M31 31c1-12 7-19 17-19s16 7 17 19q-17-8-34 0Z" :fill="`url(#${id}brim)`" />
        <path
          d="M12 33c5-13 17-15 24-13 6 1 9 5 12 9 3-4 6-8 12-9 7-2 19 0 24 13-13-5-24-3-36 1-12-4-23-6-36-1Z"
          :fill="`url(#${id}brim)`"
        />
        <path
          d="M12 33c5-13 17-15 24-13 6 1 9 5 12 9 3-4 6-8 12-9 7-2 19 0 24 13"
          fill="none"
          stroke="#edc873"
          stroke-width="2.2"
          stroke-linejoin="round"
        />
        <circle cx="66" cy="25" r="3.4" fill="#b2342a" stroke="#f3dca0" stroke-width="1.2" />
      </template>
      <path v-else d="M31 38c-1-12 6-19 17-19s18 7 17 19c-3-7-9-10-16-10-8 0-14 3-18 10Z" :fill="worn.hair" />
    </g>
  </svg>
</template>

<style scoped>
.portrait {
  display: block;
  width: 100%;
  height: 100%;
}
</style>
