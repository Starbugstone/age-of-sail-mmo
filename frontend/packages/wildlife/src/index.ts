/**
 * Pure, deterministic wildlife schedule (docs/wildlife.md §3, slices W1–W3). No Babylon, DOM,
 * `Math.random` or `Date`: everything is a function of data, weather snapshots and UTC seconds,
 * so the future PHP port can replay it exactly.
 */
export {};
