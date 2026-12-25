import { computed, ref, shallowRef } from 'vue';
import {
  isKrakenReceipt,
  isNewerPlan,
  type KrakenAction,
  type KrakenOrder,
  type KrakenReceipt,
  type KrakenReport,
  type MovementPlan,
} from '@aos/net-sync';
import { newCommandId, OrderRefused, read, SignInNeeded } from '../marketRequest';

const unavailable: Record<KrakenAction, string> = {
  fire: 'Guns held. No rounds spent.',
  brace: 'The crew could not brace.',
  repair: 'Repairs held. No kit spent.',
};

/** The order response and the next poll can arrive in either order. The server
 * cursor orders combat changes and time orders equally recent cooldown readings.
 * `send` carries an order to whoever decides the fight: the server, or this page on a solo voyage. */
export function useKraken(
  onShot: (receipt: KrakenReceipt) => void,
  send: (order: KrakenOrder) => unknown = (order) => read<unknown>('movement/kraken', order),
) {
  const currentReport = shallowRef<KrakenReport>();
  // A withdrawal is sent once. Keep the receipt on deck until it is dismissed.
  const finalReport = shallowRef<KrakenReport>();
  const report = computed(() =>
    currentReport.value?.battle || currentReport.value?.waiting
      ? currentReport.value
      : (finalReport.value ?? currentReport.value),
  );
  const trajectory = shallowRef<MovementPlan>();
  const pending = ref<KrakenAction>();
  const failure = ref('');
  const stampedMs = ref(0);
  const dismissed = ref(0);
  const battle = computed(() => currentReport.value?.battle);
  /** Every Kraken still open to this captain, the nearest first. */
  const krakenWindows = computed(() => {
    const now = currentReport.value;
    return now ? [...(battle.value?.result ? [] : [now.window]), ...(now.others ?? [])] : [];
  });
  const show = computed(
    () => !!report.value?.waiting || (!!report.value?.battle && dismissed.value !== report.value.battle.id),
  );
  let retry: KrakenOrder | undefined;
  let refusalUntil = 0;

  function accept(next: KrakenReport | undefined, at: number) {
    const b = battle.value;
    const candidate = next?.battle;
    if (b && candidate?.id === b.id) {
      if (candidate.cursor < b.cursor || (candidate.cursor === b.cursor && at < stampedMs.value)) return false;
    } else if (at < stampedMs.value) return false;
    if (candidate?.revision !== b?.revision || candidate?.id !== b?.id || candidate?.result !== b?.result) {
      retry = undefined;
      failure.value = '';
    }
    // A turn or dive can close an opening between a poll and an order.
    // Only confirmed refusals expire. A lost receipt still needs its retry.
    if (!retry && at >= refusalUntil) failure.value = '';
    if (candidate?.result || candidate?.status === 'withdrawn') {
      if (candidate.result && !b?.result) dismissed.value = 0;
      finalReport.value = next;
    } else if (candidate) finalReport.value = undefined;
    currentReport.value = next;
    stampedMs.value = at;
    return true;
  }
  function plan(next: MovementPlan) {
    const previous = trajectory.value;
    if (!isNewerPlan(next, previous ?? null)) return;
    if (next.epoch !== previous?.epoch) {
      retry = undefined;
      pending.value = undefined;
      failure.value = '';
    }
    trajectory.value = next;
  }
  function sync(next: KrakenReport | undefined, at: number, accepted: MovementPlan) {
    if (accepted.epoch < (trajectory.value?.epoch ?? 0)) return;
    plan(accepted);
    accept(next, at);
  }
  async function order(action: KrakenAction) {
    const b = battle.value;
    const epoch = trajectory.value?.epoch;
    if (!epoch || pending.value || !b || b.result || b.status !== 'fighting') return;
    pending.value = action;
    failure.value = '';
    const command: KrakenOrder =
      retry?.order === action
        ? retry
        : { commandId: newCommandId(), epoch, id: b.id, revision: b.revision, order: action };
    retry = command;
    try {
      const answer = await send(command);
      if (!isKrakenReceipt(answer) || answer.commandId !== command.commandId || answer.battle.id !== command.id)
        throw new Error('No matching order receipt.');
      const current = currentReport.value;
      if (!current || current.window.startsMs !== command.id || trajectory.value?.epoch !== epoch) return;
      accept({ ...current, battle: answer.battle }, answer.serverTimeMs);
      if (answer.salvo.length) onShot(answer);
    } catch (error) {
      if (retry !== command) return;
      if (error instanceof OrderRefused) {
        retry = undefined;
        refusalUntil = stampedMs.value + 4000;
        failure.value = error.refusal.code === 'order_unavailable' ? unavailable[action] : error.message;
      } else {
        failure.value = error instanceof SignInNeeded ? error.message : 'No reply. Retry the same order safely.';
      }
    } finally {
      if (trajectory.value?.epoch === epoch) pending.value = undefined;
    }
  }
  return {
    report,
    trajectory,
    pending,
    failure,
    stampedMs,
    battle,
    krakenWindows,
    show,
    plan,
    sync,
    order,
    dismiss() {
      dismissed.value = report.value?.battle?.id ?? 0;
      finalReport.value = undefined;
    },
  };
}
