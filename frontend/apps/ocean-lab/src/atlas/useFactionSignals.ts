import { computed, onMounted, ref, watch, type ComputedRef } from 'vue';
import {
  allegiance,
  localStanding,
  readSignalReply,
  readStanding,
  signalOffers,
  soloSignal,
  waitSeconds,
  type SignalAction,
  type SignalOrder,
  type Standing,
} from './factions';
import { newCommandId, OrderRefused, requestSignal, SignInNeeded } from './marketRequest';
import type { Reading } from './sailing';
import type { SoloStore } from './soloStore';
import type { Contact } from './traffic';

export const signed = (n: number) => (n > 0 ? '+' : '') + n;
export const silver = (n: number) => (n / 100).toFixed(2) + ' silver';

// The helm needs the same flag as the open dialog. Read once on joining and again on opening.
export function useFactionStanding(online: boolean, store: SoloStore) {
  const standing = ref<Standing>();
  const failure = ref('');
  let revision = 0;
  function update(value: Standing) {
    if (standing.value && value.sequence < standing.value.sequence) return;
    ++revision;
    standing.value = value;
    failure.value = '';
  }
  async function load() {
    const read = ++revision;
    failure.value = '';
    try {
      const current = online ? readSignalReply(await requestSignal()).standing : localStanding(store);
      if (read === revision) update(current);
    } catch (e) {
      if (read === revision) failure.value = e instanceof Error ? e.message : 'Standing unavailable.';
    }
  }
  function sync(value: unknown) {
    try {
      const current = readStanding(value);
      if (!standing.value || current.sequence > standing.value.sequence) update(current);
    } catch {
      failure.value = 'Could not read faction standing.';
    }
  }
  return { standing, failure, load, update, sync };
}

export function useFactionSignals(
  props: { ship: Reading; online: boolean; store: SoloStore; reputation: ReturnType<typeof useFactionStanding> },
  target: ComputedRef<Contact | undefined>,
  pursuit: (epoch: number, receipt: { duel?: unknown; appliedAtMs: number }) => void,
) {
  const { standing, failure, load, update } = props.reputation;
  const sending = ref(false);
  const review = ref<SignalAction>();
  const retry = ref<SignalOrder>();
  const notice = ref('');
  const offers = computed(() => {
    const passage = target.value?.passage;
    return passage && standing.value ? signalOffers(standing.value, passage.faction, props.ship.utcMs) : [];
  });
  const selectedOffer = computed(() => offers.value.find((offer) => offer.action === review.value));
  const wait = computed(() =>
    standing.value && target.value ? waitSeconds(standing.value, target.value.id, props.ship.utcMs) : 0,
  );

  onMounted(load);
  watch(
    () => standing.value?.sequence,
    () => {
      review.value = undefined;
    },
  );
  watch([() => target.value?.id, () => props.ship.epoch], () => {
    review.value = undefined;
    if (!retry.value) notice.value = '';
  });

  async function send() {
    if (sending.value || !standing.value) return;
    let order = retry.value;
    if (!order) {
      const c = target.value;
      if (!c || c.kind !== 'NPC' || !selectedOffer.value || (props.online && !props.ship.epoch)) return;
      order = {
        commandId: newCommandId(),
        epoch: props.ship.epoch ?? 0,
        targetId: c.id,
        sequence: standing.value.sequence,
        action: selectedOffer.value.action,
      };
    }
    sending.value = true;
    review.value = undefined;
    notice.value = '';
    try {
      const result = props.online
        ? readSignalReply(await requestSignal(order), order)
        : soloSignal(props.store, order, props.ship.contacts, props.ship.utcMs);
      update(result.standing);
      const receipt = result.receipt!;
      if (props.online && order.action === 'menace' && 'duel' in receipt) pursuit(order.epoch, receipt);
      notice.value =
        'Signal received. ' +
        signed(receipt.change) +
        ' reputation · ' +
        silver(receipt.silverMinor) +
        ' earned. Fleet standing · ' +
        allegiance(receipt.reputation) +
        '.';
      retry.value = undefined;
    } catch (e) {
      if (props.online && !(e instanceof OrderRefused)) {
        retry.value = order;
        notice.value =
          e instanceof SignInNeeded ? e.message : 'No confirmation. Retry this signal to check the original order.';
      } else {
        retry.value = undefined;
        notice.value = e instanceof Error ? e.message : 'Signal refused.';
        await load();
      }
    } finally {
      sending.value = false;
    }
  }
  return { standing, review, offers, selectedOffer, notice, sending, retry, wait, failure, send, load };
}
