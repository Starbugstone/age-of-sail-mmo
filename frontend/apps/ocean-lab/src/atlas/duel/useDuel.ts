import { computed, ref, shallowRef } from 'vue';
import {
  isDuel,
  isDuelReceipt,
  isNewerPlan,
  type Duel,
  type DuelOrder,
  type MovementPlan,
  type Volley,
} from '@aos/net-sync';
import { newCommandId, OrderRefused, read, SignInNeeded } from '../marketRequest';
import { sight, type EscapeWind } from './helm';

export type DuelAction = DuelOrder['order'];

/** Both a poll and an order may deliver a broadside. The history cursor
 * orders the two responses. A lost receipt may only replay the same order. */
export function useDuel(present: (report: Duel | undefined, at: number) => void) {
  const report = shallowRef<Duel>();
  const trajectory = shallowRef<MovementPlan>();
  const opponent = shallowRef<MovementPlan>();
  const pending = ref<DuelAction>();
  const failure = ref('');
  const inviteTarget = ref<number>();
  const stampedMs = ref(0);
  const retry = shallowRef<DuelOrder>();
  const log = shallowRef<Volley[]>([]);
  // Keep the optional ratings while a menu replaces the helm. No account
  // fields, local storage or upload. Dismissing this result ends the trial.
  const ratings = ref(new Map<number, boolean>());
  const impacts = ref(new Map<number, number>());
  const dismissed = ref(0);
  let refusalUntil = 0;
  const show = computed(() => !!report.value && report.value.id !== dismissed.value);
  const engaged = computed(() => report.value?.phase === 'countdown' || report.value?.phase === 'fighting');

  function accept(next: Duel | undefined, at: number) {
    const current = report.value;
    if (current && next?.id === current.id) {
      if (next.cursor < current.cursor || (next.cursor === current.cursor && at < stampedMs.value)) return;
    } else if (at < stampedMs.value || (current && next && next.id < current.id)) return;
    if (!retry.value && at >= refusalUntil) failure.value = '';
    // Keep an unread result after the server's replay window, but keep the
    // clock advancing so an unrelated later refusal can still expire.
    if (!next && current?.result) {
      stampedMs.value = at;
      return;
    }
    if (next?.id !== current?.id) {
      log.value = [];
      ratings.value.clear();
      impacts.value.clear();
      opponent.value = undefined;
    }
    if (
      next?.id !== current?.id ||
      next?.revision !== current?.revision ||
      next?.phase !== current?.phase ||
      (retry.value?.order === 'fire' && retry.value.side !== next?.side)
    ) {
      retry.value = undefined;
      failure.value = '';
    }
    if (next?.volleys.length) {
      const known = log.value.at(-1)?.seq ?? -1;
      const fresh = next.volleys.filter((v) => v.seq > known).sort((a, b) => a.seq - b.seq);
      if (fresh.length) log.value = [...log.value, ...fresh];
    }
    report.value = next;
    stampedMs.value = at;
    if (next || current) present(next, at);
  }

  function plan(next: MovementPlan, resumedId?: number) {
    const previous = trajectory.value;
    if (next.actorId === previous?.actorId && !isNewerPlan(next, previous)) return;
    if (next.epoch !== previous?.epoch || next.actorId !== previous.actorId) {
      pending.value = retry.value = undefined;
      failure.value = '';
      if (previous && (previous.actorId !== next.actorId || !resumedId || resumedId !== report.value?.id)) {
        report.value = opponent.value = undefined;
        log.value = [];
        ratings.value.clear();
        impacts.value.clear();
        stampedMs.value = 0;
        present(undefined, 0);
      }
    }
    trajectory.value = next;
  }

  function sync(next: Duel | undefined, at: number, own: MovementPlan, peer?: MovementPlan) {
    if (own.actorId === trajectory.value?.actorId && own.epoch < trajectory.value.epoch) return;
    plan(own, next?.id);
    accept(next, at);
    if (peer && peer.actorId === report.value?.opponentId && isNewerPlan(peer, opponent.value ?? null)) {
      opponent.value = peer;
    } else if (!peer && at >= stampedMs.value) opponent.value = undefined;
  }

  function aim(at: number, wind?: EscapeWind) {
    const d = report.value,
      own = trajectory.value;
    return d && own && engaged.value
      ? sight(d, own, d.npc?.plan ?? opponent.value, Math.max(at, stampedMs.value), stampedMs.value, wind)
      : undefined;
  }

  function pursuit(epoch: number, receipt: { duel?: unknown; appliedAtMs?: unknown }) {
    const { duel, appliedAtMs } = receipt;
    if (
      trajectory.value?.epoch !== epoch ||
      typeof appliedAtMs !== 'number' ||
      !Number.isSafeInteger(appliedAtMs) ||
      !isDuel(duel) ||
      !duel.npc ||
      duel.result
    )
      return;
    accept(duel, appliedAtMs);
  }

  async function send(command: DuelOrder) {
    if (pending.value || trajectory.value?.epoch !== command.epoch) return;
    pending.value = command.order;
    failure.value = '';
    retry.value = command;
    try {
      const answer = await read<unknown>('movement/duel', command);
      if (
        !isDuelReceipt(answer) ||
        answer.commandId !== command.commandId ||
        (command.order === 'invite' ? answer.duel.opponentId !== command.targetId : answer.duel.id !== command.id)
      ) {
        throw new Error('Unconfirmed duel order');
      }
      if (trajectory.value?.epoch !== command.epoch) return;
      if (retry.value === command) retry.value = undefined;
      accept(answer.duel, answer.serverTimeMs);
    } catch (error) {
      if (retry.value !== command) return;
      if (error instanceof OrderRefused) {
        retry.value = undefined;
        refusalUntil = stampedMs.value + 6000;
        failure.value = error.message;
      } else {
        failure.value = error instanceof SignInNeeded ? error.message : 'No reply. Retry the same order safely.';
      }
    } finally {
      if (trajectory.value?.epoch === command.epoch) pending.value = undefined;
    }
  }

  function invite(targetId: number) {
    const epoch = trajectory.value?.epoch;
    if (!epoch || pending.value || (report.value && !report.value.result)) return;
    inviteTarget.value = targetId;
    const previous = retry.value;
    return send(
      previous?.order === 'invite' && previous.targetId === targetId
        ? previous
        : { epoch, commandId: newCommandId(), order: 'invite', targetId },
    );
  }

  function order(action: Exclude<DuelAction, 'invite'>, now: number) {
    const d = report.value,
      epoch = trajectory.value?.epoch;
    if (!epoch || !d || pending.value || d.result) return;
    if (action === 'fire' && !aim(now)?.canFire) return;
    if (action !== 'fire' && (d.phase !== 'invited' || now >= d.expiresMs)) return;
    const previous = retry.value;
    if (previous?.order === action && (previous.order !== 'fire' || previous.side === d.side)) return send(previous);
    const args = { epoch, commandId: newCommandId(), id: d.id, revision: d.revision };
    return send(action === 'fire' ? { ...args, order: action, side: d.side } : { ...args, order: action });
  }

  function impact(duelId: number, seq: number, dueMs: number) {
    if (duelId === report.value?.id) impacts.value.set(seq, Math.max(dueMs, impacts.value.get(seq) ?? 0));
  }

  function rate(seq: number, fair: boolean) {
    if (ratings.value.get(seq) === fair) ratings.value.delete(seq);
    else ratings.value.set(seq, fair);
  }

  function dismiss() {
    if (!report.value?.result) return;
    dismissed.value = report.value.id;
    ratings.value.clear();
  }

  return {
    report,
    trajectory,
    pending,
    failure,
    inviteTarget,
    stampedMs,
    show,
    engaged,
    log,
    ratings,
    rate,
    impacts,
    impact,
    plan,
    sync,
    pursuit,
    aim,
    invite,
    order,
    dismiss,
  };
}
