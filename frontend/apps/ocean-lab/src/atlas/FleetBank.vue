<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue';
import { fleetBank, type TransferOrder } from './fleetBank';
import { useReportTime } from './reportTime';

/** The game keeps this window for the whole voyage, so a transfer outlives the berth and the town it began in. */
const props = defineProps<{ epoch: number | undefined; berth?: string }>();
const open = defineModel<boolean>('open', { required: true });
const dialog = ref<HTMLDialogElement>();
const { statement, pending, busy, notice, refresh, transfer, drop } = fleetBank();
const { age } = useReportTime(() => statement.value?.serverTimeMs);
const amount = ref('');
const minor = computed(() =>
  /^\d{1,11}(\.\d{1,2})?$/.test(amount.value) ? Math.round(Number(amount.value) * 100) : 0,
);
const fee = computed(() => Math.ceil((minor.value * (statement.value?.withdrawFeeBp ?? 0)) / 10000));
const silver = (n: number) => (n / 100).toFixed(2) + ' silver';

async function send(side?: TransferOrder['side']) {
  if (await transfer(props, side && { side, amountMinor: minor.value })) amount.value = '';
}
/** What the window said when it closed. An answer that came later is still to be read. */
let said = '';
function follow() {
  if (!open.value) {
    said = notice.value;
    return dialog.value?.close();
  }
  dialog.value?.showModal();
  void refresh(notice.value !== said);
}
onMounted(follow);
watch(open, follow, { flush: 'post' });
</script>
<template>
  <dialog
    ref="dialog"
    class="m-window"
    aria-label="Fleet bank"
    @cancel="busy && $event.preventDefault()"
    @close="open = false"
  >
    <header>
      <h2>Fleet bank</h2>
      <button :disabled="busy" @click="dialog?.close()">Close bank</button>
    </header>
    <div class="m-paper m-sheet sheet">
      <p role="status">{{ busy ? 'Checking the ledger…' : notice }}</p>
      <div v-if="pending" class="waiting">
        <p>
          <strong
            >{{ pending.side === 'deposit' ? 'Deposit' : 'Withdrawal' }} of {{ silver(pending.amountMinor) }}</strong
          >
          {{
            pending.sent
              ? 'has no answer from the bank yet. A retry repeats the same transfer, so it counts once.'
              : 'has not left. A retry sends it from this port.'
          }}
        </p>
        <div class="orders">
          <button class="m-primary" :disabled="busy || (!pending.sent && !epoch)" @click="send()">
            Retry transfer
          </button>
          <button v-if="!pending.sent" :disabled="busy" @click="drop">Drop transfer</button>
        </div>
      </div>
      <template v-if="statement">
        <dl class="accounts">
          <div>
            <dt>Bank{{ ' ' }}</dt>
            <dd>{{ silver(statement.balanceMinor) }}</dd>
          </div>
          <div>
            <dt>Purse{{ ' ' }}</dt>
            <dd>{{ silver(statement.purseMinor) }}</dd>
          </div>
        </dl>
        <p>Pirates can demand a share of the purse at sea, never of the bank.</p>
        <label
          >Amount in silver
          <input
            v-model.trim="amount"
            inputmode="decimal"
            maxlength="14"
            :disabled="busy || !!pending"
            placeholder="0.00"
        /></label>
        <p>
          Withdrawal fee ({{ statement.withdrawFeeBp / 100 }}%) {{ silver(fee) }} · Total debit
          {{ silver(minor + fee) }}
        </p>
        <div v-if="!pending" class="orders">
          <button
            class="m-primary"
            :disabled="busy || !epoch || !minor || minor > statement.purseMinor"
            @click="send('deposit')"
          >
            Deposit
          </button>
          <button
            :disabled="busy || !epoch || !minor || minor + fee > statement.balanceMinor"
            @click="send('withdraw')"
          >
            Withdraw
          </button>
        </div>
        <h3>Recent movements</h3>
        <p v-if="!statement.recent.length">No movements yet.</p>
        <ol>
          <li v-for="(line, i) in statement.recent" :key="i">
            <span
              >{{
                line.counterparty === 'sink:fee'
                  ? 'Fee'
                  : line.counterparty === 'sink:commission'
                    ? 'Commission'
                    : line.delta > 0
                      ? 'Deposit'
                      : 'Withdrawal'
              }}{{ ' ' }}</span
            >
            <b :class="{ out: line.delta < 0 }">{{ silver(line.delta) }}</b>
            <small>{{ line.captain }} · {{ age(Date.parse(line.created_at.replace(' ', 'T') + 'Z')) }}</small>
          </li>
        </ol>
      </template>
      <button :disabled="busy" @click="refresh()">Refresh</button>
    </div>
  </dialog>
</template>
<style scoped>
.sheet {
  display: grid;
  gap: 0.7em;
}
.sheet > * {
  margin: 0;
}
.waiting {
  display: grid;
  gap: 0.6em;
  padding: 0.55em 0.8em;
  border: 1px solid var(--m-line);
  border-radius: 4px;
}
.waiting p {
  margin: 0;
}
.accounts {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6em;
}
.accounts div {
  padding: 0.55em 0.8em;
  border: 1px solid var(--m-line);
  border-radius: 4px;
  background: var(--m-deep);
}
.accounts :is(dt, dd) {
  margin: 0;
}
.accounts dt {
  color: var(--m-dim);
  font-size: 0.9em;
}
.accounts dd {
  color: var(--m-title);
  font: 600 1.25em/1.3 var(--m-serif);
}
label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.8em;
  font-weight: 700;
}
input {
  width: 9em;
  text-align: right;
}
.orders {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.6em;
}
ol {
  display: grid;
  gap: 1px;
  padding: 0;
  list-style: none;
}
li {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 0 0.8em;
  padding: 0.35em 0;
  border-bottom: 1px dotted var(--m-line);
}
li b {
  color: var(--m-good);
}
li b.out {
  color: var(--m-bad);
}
li small {
  grid-column: 1 / -1;
}
</style>
