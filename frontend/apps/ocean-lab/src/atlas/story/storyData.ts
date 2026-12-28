import arcFile from '@shared/data/captain/stories/arcs.json';
import findFile from '@shared/data/captain/stories/finds.json';
import quayFile from '@shared/data/captain/stories/quay.json';
import ruleFile from '@shared/data/captain/stories/rules.json';
import seaFile from '@shared/data/captain/stories/sea.json';
import type { OfficerId } from '../company/companyRules';

/** The stories as data (docs/stories.md). `story.test.ts` walks every branch of every one. */
export type Goods = Readonly<Record<string, number>>;
/** What waits for later: at a port, at any quay (`any`), where this one happened (`here`), or off a named place. */
export interface Then {
  readonly id: string;
  readonly port?: string;
  readonly place?: string;
  readonly afterH?: number;
  readonly withinD?: number;
  /** Told at the next quay when the days run out. */
  readonly missed?: string;
  /** In plain words, what the captain has to do or who is waiting. */
  readonly task: string;
  /** What being late means for the others in the story. */
  readonly late?: string;
}
export interface Regard {
  readonly tone: 'warm' | 'cold';
  readonly words: string;
}
export interface End {
  /** Out of 100 among the ends of one choice; absent when there is only one. */
  readonly share?: number;
  /** What happened, in a sentence or two. */
  readonly brief: string;
  /** The same in full, for who wants to read it. */
  readonly text: string;
  readonly standing?: number;
  readonly gives?: { readonly silverMinor?: number; readonly goods?: Goods };
  readonly regard?: Regard;
  readonly knows?: readonly string[];
  readonly then?: Then;
  readonly ornament?: string;
}
export interface Cost {
  readonly hours?: number;
  readonly silverMinor?: number;
  readonly standing?: number;
  readonly goods?: Goods;
}
export interface Choice {
  readonly id: string;
  readonly label: string;
  /** What it means for the people in the story. What it costs and gives is worked out from the ends (outlook.ts). */
  readonly stake: string;
  /** `missing` says what an earlier choice did not bring. */
  readonly needs?: { readonly officer?: OfficerId; readonly knows?: string; readonly missing?: string };
  readonly pays?: Cost;
  readonly ends: readonly End[];
}
export interface Encounter {
  readonly id: string;
  readonly at: 'sea' | 'quay';
  /** Drawn for a captain in the right place; the others follow from a choice or open an arc. */
  readonly pool?: boolean;
  /** No longer offered. Kept for the captains who met it. */
  readonly retired?: boolean;
  readonly arc?: string;
  readonly step?: number;
  readonly end?: boolean;
  readonly title: string;
  readonly who: string;
  /** Who asks for what, in one plain sentence. */
  readonly ask: string;
  /** What it means for the people in it, and why it cannot wait. How far it reaches is worked out from the ends. */
  readonly matters: string;
  readonly art: string;
  readonly when?: {
    readonly coasts?: readonly string[];
    readonly notPorts?: readonly string[];
    /** Least and most distance from the nearest port. */
    readonly offM?: readonly [number, number];
    readonly night?: boolean;
  };
  /** Who they are and what happened before, shown before the choices. */
  readonly text: readonly string[];
  readonly choices: readonly Choice[];
}
export interface Arc {
  readonly id: string;
  readonly title: string;
  readonly rumour: string;
  readonly port: string;
  readonly start: string;
  readonly steps: number;
  readonly endings: Readonly<Record<string, string>>;
}
export interface Find {
  readonly kind: 'survey' | 'find' | 'view' | 'clue';
  readonly text: string;
  readonly arc?: string;
  readonly officer?: OfficerId;
}
export interface CoastSet {
  readonly title: string;
  readonly words: string;
  readonly ornament: string;
}

export const arcs = arcFile.arcs as unknown as readonly Arc[];
export const encounters = [
  ...seaFile.encounters,
  ...quayFile.encounters,
  ...arcFile.encounters,
] as unknown as readonly Encounter[];
export const encounterById = new Map(encounters.map((e) => [e.id, e]));
export const finds = findFile.finds as Readonly<Record<string, Find>>;
export const coastSets = findFile.sets as Readonly<Record<string, CoastSet>>;
export const storyRules = ruleFile;
