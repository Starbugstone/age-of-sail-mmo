/** `?mp=1` turns on the shared sea. Anything else, or no flag, leaves the single-player lab alone. */
export function multiplayerEnabled(search: string | URLSearchParams): boolean {
  const params = typeof search === 'string' ? new URLSearchParams(search) : search;
  return params.get('mp') === '1';
}
