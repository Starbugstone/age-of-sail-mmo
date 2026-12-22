const names = new Intl.DisplayNames(['en'], { type: 'region' });

/** "IT" as "Italy". The modern country, as the directory lists it. */
export function countryName(code: string) {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}
