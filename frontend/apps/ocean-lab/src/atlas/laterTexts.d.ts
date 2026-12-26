/** Texts of the shared data by the id of their row, split off by vite.config.ts. See docs/client.md#loading. */
declare module 'virtual:place-blurbs' {
  const blurbs: Readonly<Record<string, string>>;
  export default blurbs;
}
declare module 'virtual:goal-stories' {
  const stories: Readonly<Record<string, string>>;
  export default stories;
}
