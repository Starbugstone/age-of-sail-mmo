import { computed, onMounted, ref, watch, type ComputedRef } from 'vue';
import {
  allegiance,
  localStanding,
  readSignalReply,
  signalOffers,
  soloSignal,
  waitSeconds,
  type SignalAction,
  type SignalOrder,
  type Standing,
} from './factions';
import { newCommandId, OrderRefused, requestSignal } from './marketRequest';
import type { Reading } from './sailing';
import type { SoloStore } from './soloStore';
import type { Contact } from './traffic';

export const signed = (n: number) => (n > 0 ? '+' : '') + n;
export const silver = (n: number) => (n / 100).toFixed(2) + ' silver';

export function useFactionSignals(
  props: { ship: Reading; online: boolean; store: SoloStore },
  target: ComputedRef<Contact | undefined>,
) {
  const standing = ref<Standing>();
  const sending = ref(false);
  const review = ref<SignalAction>();
  const retry = ref<SignalOrder>();
  const notice = ref('');
  const failure = ref('');
  const offers = computed(() => {
    const passage = target.value?.passage;
    return passage && standing.value ? signalOffers(standing.value, passage.faction, props.ship.utcMs) : [];
  });
  const selectedOffer = computed(() => offers.value.find((offer) => offer.action === review.value));
  const wait = computed(() =>
    standing.value && target.value ? waitSeconds(standing.value, target.value.id, props.ship.utcMs) : 0,
  );

  async function load() {
    failure.value = '';
    try {
      standing.value = props.online ? readSignalReply(await requestSignal()).standing : localStanding(props.store);
    } catch (e) {
      standing.value = undefined;
      failure.value = e instanceof Error ? e.message : 'Standing unavailable.';
    }
  }
  onMounted(load);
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
      standing.value = result.standing;
      const receipt = result.receipt!;
      notice.value =
        'Signal received. ' +
        signed(receipt.change) +
        ' reputation · ' +
        silver(receipt.silverMinor) +
        ' earned. ' +
        allegiance(receipt.reputation) +
        '.';
      retry.value = undefined;
    } catch (e) {
      if (props.online && !(e instanceof OrderRefused)) {
        retry.value = order;
        notice.value = 'No confirmation. Retry this signal to check the original order.';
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
