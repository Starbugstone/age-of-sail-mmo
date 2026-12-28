/** An amount of silver in words, the same on every page that tells of it: 97, 4.90, 1,600. */
export const coins = (minor: number) =>
  (minor / 100).toLocaleString('en-GB', { minimumFractionDigits: minor % 100 ? 2 : 0, maximumFractionDigits: 2 }) +
  ' silver';
