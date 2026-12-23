import { createBoardingView } from './boardingView';
import type { Scene } from '@babylonjs/core/scene';
import {
  angleDelta,
  type BoardingParty,
  type ShipVisual,
  type ShipVisualSpec,
  type FrameContext,
  type QualityPreset,
  type ShipMotionState,
  type Vec2,
  type WaveSampler,
  type WakeSource,
} from '@aos/contracts';
import { createAnchorSpray, createBuoyancy } from '@aos/ocean';
import { apparentWind, HULLS, windHeel } from '@aos/sailing-model';
import { patrol, patrolPose, type Encounter, type TradeLabSave } from '@aos/trade-lab';
import { createPirateFlag } from './pirateFlag';
import { createHullOrnaments } from '@aos/ships';
import { loadLabShip } from './modelAssets';
import { corsair } from './atlas/livery';
import { foundering, recoil, shock } from './battleStaging';
import { createGunSmoke } from './gunSmoke';

/** Render the patrol in the sailing scene. The player retains the ordinary follow camera. */
export async function createPirateView(scene: Scene, assetBaseUrl: string, sampler: WaveSampler) {
  const id = 'three-mast-trader';
  const pirate = await loadLabShip(scene, {
    id,
    instanceId: 'red-kestrel',
    rig: 'xebec',
    livery: corsair,
    assetBaseUrl,
  });
  const colours = createPirateFlag(pirate);
  const guns = createHullOrnaments(pirate);
  let battery: 'Bow' | 'Port' | 'Starboard' | 'Deck' = 'Bow';
  const buoyancy = createBuoyancy(pirate.spec, sampler, HULLS[id]);
  pirate.root.setEnabled(false);
  const smoke = ['guns', 'reply', 'splinters', 'damage'].map((name) => createGunSmoke(scene, 'battle ' + name));
  const party = createBoardingView(pirate);
  let boardingAge = -1;
  let rushStage: 'approach' | 'latched' | undefined;
  let rushSide = 1;
  let guard: BoardingParty | undefined;
  let crash = 1;
  const splashes = [createAnchorSpray(scene), createAnchorSpray(scene)];
  let low = false,
    playerRoll = 0,
    pitch = 0,
    shake = 0,
    lastId = 0,
    lastRevision = -1;
  let fire = -Infinity,
    reply = -Infinity,
    ram = -Infinity;
  let blocked = false;
  let pos: Vec2 = patrol.centre,
    heading = 0,
    speed = 0;
  let afloat = false;
  const wake: WakeSource = {
    get pose() {
      return pirate.pose;
    },
    afloat: () => afloat,
    position: () => pos,
    headingRad: () => heading,
    speedMs: () => speed,
    lengthM: pirate.spec.lengthM,
    beamM: pirate.spec.beamM,
  };
  return {
    wake,
    root: pirate.root,
    boardingParty(ship: ShipVisual, e: Encounter | null, still: boolean) {
      const boarding = party.update(ship, e, still);
      // The caught lines give a more precise rail than the other ship's centre.
      if (!guard || !e?.rush || e.boardAt || e.outcome) return boarding;
      return boarding?.defenders && guard.side !== boarding.side ? { ...guard, side: boarding.side } : guard;
    },
    get shake() {
      return shake;
    },
    get pitch() {
      return pitch;
    },
    get playerRoll() {
      return playerRoll;
    },
    setQuality(q: QualityPreset) {
      low = q === 'low';
      pirate.setQuality(q);
      buoyancy.setQuality?.(q);
    },
    update(
      ctx: FrameContext,
      ship: ShipMotionState,
      save: TradeLabSave,
      now: number,
      lightsOn: boolean,
      player: ShipVisualSpec,
    ) {
      const e = save.encounter;
      const active = !!e || (save.patrolUntil ?? now) <= now;
      const target = e ?? patrolPose(now, save.patrolPlan);
      pos = target.pos;
      heading = target.heading;
      const dx = pos.x - ship.pos.x,
        dz = pos.z - ship.pos.z;
      const distance = Math.hypot(dx, dz);
      const visible = active && distance < 1200;
      const eye = ctx.camera.globalPosition;
      const still = ctx.reducedMotion;
      const light = lightsOn ? 0.45 : 1;
      const t = ctx.timeSec;
      const cue = e && e.id === lastId && e.revision !== lastRevision ? e.event : null;
      const newRush = e && e.id === lastId && rushStage !== e.rush?.stage ? e.rush?.stage : undefined;
      const lateral = -dx * Math.cos(heading) + dz * Math.sin(heading);
      if (!rushStage || Math.abs(lateral) > 1) rushSide = Math.sign(lateral) || 1;
      rushStage = e?.rush?.stage;
      if (e && cue && !still) {
        if (cue === 'fire' || cue === 'deck') {
          fire = t;
          battery = cue === 'deck' ? 'Deck' : (e.firedFrom ?? 'Bow');
        }
        if (e.event === 'hit' || e.event === 'block') {
          reply = t;
          blocked = e.event === 'block';
        }
        if (e.event === 'ram') {
          ram = t;
          crash = 0.28 + (0.72 * (e.impact?.power ?? patrol.impact.cap)) / patrol.impact.cap;
        }
      }
      lastId = e?.id ?? 0;
      lastRevision = e?.revision ?? -1;
      if (!e || still) fire = reply = ram = -Infinity;
      const attack = t - fire,
        incoming = t - reply,
        contact = t - ram;
      const side = Math.sign(dx * Math.cos(ship.headingRad) - dz * Math.sin(ship.headingRad)) || 1;
      playerRoll =
        -side * (recoil(incoming - 0.35, blocked ? 0.2 : 1.15) + recoil(contact, 1.5 * crash) + recoil(attack, 0.65));
      pitch = -recoil(contact, 1.1 * crash);
      shake = shock(contact) * 1.6 * crash + shock(attack) * 0.55 + shock(incoming - 0.35) * (blocked ? 0.14 : 0.88);

      const sunk = e?.enemy === 0;
      const wreck = foundering(sunk ? (still ? 5 : e.elapsed - e.eventAt - 0.5) : 0);
      // The mast remains visible after the stern lights and waterline have gone under.
      afloat = visible && wreck.depth < pirate.spec.anchors.lanternPort!.y;
      pirate.root.setEnabled(visible && wreck.depth < 34);
      speed =
        visible && e?.outcome !== 'victory' && rushStage !== 'latched'
          ? e?.boardAt
            ? 0.6
            : patrol.tactics[save.patrolPlan]!.speed
          : 0;
      const boarding = visible && !!e?.boardAt && !e.outcome;
      guard = undefined;
      const ageNow = boarding ? patrol.boardSec - e.boardAt + e.elapsed : -1;
      const previousAge = boardingAge;
      boardingAge = ageNow;
      if (!visible) {
        buoyancy.reset();
        for (const s of smoke) s.update(null, eye, { x: 0, z: 0 }, light, low);
        for (const s of splashes) s.update(null, eye, 1, light, low);
        return;
      }
      const wind = apparentWind(ctx.wind!, heading, speed);
      guns.deck.rotation.y = e ? Math.atan2(-dx, -dz) - heading : Math.PI;
      colours.update(wind.relRad, Math.atan2(eye.x - pos.x, eye.z - pos.z) - heading, t, !!still);
      const furled = e?.outcome === 'victory' || !!e?.boardAt || rushStage === 'latched';
      const fill = furled ? 0 : distance > 55 ? 1 : 0.65;
      const floating = buoyancy.step(ctx.dtSec, t, {
        pos,
        headingRad: heading,
        speedMs: speed,
        windHeelRad: windHeel(wind, fill),
        loadFraction: 0.4,
      });
      const wear = e ? 1 - e.enemy / patrol.enemyHull : 0;
      const kick = side * (recoil(attack - 0.35, 1.36) + recoil(contact, 1.65 * crash) - recoil(incoming, 0.6));
      pirate.applyPose({
        ...floating,
        rollRad: floating.rollRad + kick + wear * 0.13 + wreck.list,
        pitchRad: floating.pitchRad + wreck.pitch,
        heaveM: floating.heaveM - wear * 0.7 - wreck.depth,
      });
      let raiders: BoardingParty | undefined;
      if (e?.rush && !e.outcome && !boarding) {
        const remaining = e.rush.until - e.elapsed;
        const latchedSec = rushStage === 'latched' ? patrol.rush.latchSec - remaining : undefined;
        const age =
          latchedSec === undefined ? patrol.rush.approachSec - remaining : patrol.rush.warningSec + latchedSec;
        raiders = {
          age,
          side: rushSide,
          beam: pirate.spec.beamM,
          defenders: false,
          rush: { bearingRad: angleDelta(heading, Math.atan2(-dx, -dz)), latchedSec },
        };
        guard = {
          age,
          side,
          beam: player.beamM,
          defenders: true,
          rush: { bearingRad: angleDelta(ship.headingRad, Math.atan2(dx, dz)), latchedSec },
        };
      }
      pirate.updateRig(ctx, {
        boarding:
          boarding && e.grapple
            ? { age: ageNow, beam: pirate.spec.beamM, side: -e.grapple.side * e.grapple.direction, defenders: true }
            : raiders,
        rudder: 0,
        damageFraction: wear,
        reducedMotion: still,
        apparentWindRelRad: wind.relRad,
        apparentWindSpeedMs: wind.speedMs,
        sails: furled ? 'furled' : fill === 1 ? 'full' : 'reefed',
        sailFill: fill,
        speedMs: speed,
        lightsOn,
      });
      const toward = { x: dx / Math.max(1, distance), z: dz / Math.max(1, distance) };
      const back = { x: -toward.x, z: -toward.z };
      const at = (base: Vec2, d: Vec2, r: number, y: number) => {
        const x = base.x + r * d.x,
          z = base.z + r * d.z;
        return { x, z, y: sampler.sample(x, z, t).height + y };
      };
      const drift = {
        x: -0.3 * ctx.wind!.speedMs * Math.sin(ctx.wind!.fromRad),
        z: -0.3 * ctx.wind!.speedMs * Math.cos(ctx.wind!.fromRad),
      };
      for (const [i, s] of smoke.entries()) {
        const mine = i === 0 || i === 3;
        const powder = i < 2;
        const origin = mine ? ship.pos : pos;
        const along = mine ? ship.headingRad : heading;
        let outward = mine ? toward : back;
        let muzzle = at(origin, outward, 4.7, 3);
        let spread = powder ? 14 : 7;
        let axis = { x: Math.sin(along), z: Math.cos(along) };
        if (i === 0) {
          const bow = player.anchors.cathead!;
          const across = { x: axis.z, z: -axis.x };
          if (battery === 'Deck') {
            const base = at(origin, axis, -player.lengthM * 0.237, 0);
            muzzle = at(base, toward, 1.8, bow.y + 0.54);
            spread = 1.2;
          } else if (battery === 'Bow') {
            muzzle = at(origin, axis, bow.z + 1.5, bow.y + 0.44);
            axis = across;
            spread = 3.3;
          } else {
            const sign = battery === 'Port' ? -1 : 1;
            outward = { x: across.x * sign, z: across.z * sign };
            muzzle = at(origin, outward, player.beamM * 0.68, player.beamM * 0.29);
            spread = player.lengthM * 0.29;
          }
        }
        const hitAge = (i === 0 || i === 2 ? attack : incoming) - (powder ? 0 : 0.35);
        const age = powder ? hitAge : Math.min(contact, hitAge);
        s.update(
          age < 5 && !(i === 3 && blocked && contact > hitAge)
            ? {
                at: contact === age && !powder ? at(e?.impact?.at ?? ship.pos, toward, 0, 2.4) : muzzle,
                out: outward,
                along: axis,
                age,
                spreadM: spread,
                reachM: powder ? 9 : 3.5,
                powder: Number(powder),
              }
            : null,
          eye,
          drift,
          light,
          low,
        );
      }
      for (const [i, s] of splashes.entries()) {
        const age = Math.min(contact, (i ? incoming : attack) - 0.35);
        const point =
          age === contact
            ? at(e?.impact?.at ?? ship.pos, toward, i ? 1 : -1, 0.6)
            : i
              ? at(ship.pos, toward, blocked ? 12 : 5, 0.5)
              : at(pos, back, 5, 0.5);
        s.update(
          age >= 0 && age < 0.8 ? { kind: 'impact', age, at: point } : null,
          eye,
          age === contact ? 7 * crash : 4.7,
          light,
          low,
        );
      }
      if (newRush === 'approach') return 'muster';
      if (cue === 'cut') return 'release';
      if (cue === 'overrun') return 'clash';
      if (cue === 'board' || newRush === 'latched') return 'grapple';
      if (cue === 'repelled' || cue === 'captured' || cue === 'scrape') return cue;
      if (cue === 'lost') return 'repelled';
      if (previousAge >= 0 && previousAge < patrol.haulSec && ageNow >= patrol.haulSec) return 'crossing';
      if (previousAge >= 0 && previousAge < 5.5 && ageNow >= 5.5) return 'clash';
      if (cue === 'deck') return 'fire';
      if (cue === 'fire' || cue === 'ram' || cue === 'block' || cue === 'hit') return cue;
    },
    dispose() {
      party.dispose();
      for (const effect of [...smoke, ...splashes]) effect.dispose();
      colours.dispose();
      guns.dispose();
      pirate.dispose();
    },
  };
}
