/** Some pages describe a message or an institution. Someone has to bring the news. */
const bearers: Record<string, string> = {
  'wreck-owner': 'Wreck owner',
  'fever-late': 'Doctor’s messenger',
  'chess-late': 'Letter carrier',
  'carpet-late': 'Carpet merchant’s clerk',
  'town-crisis': 'Council clerk',
  'lamps-court': 'Court clerk',
  'ransom-list': 'A friar',
  'light-father': 'The father',
};

export function quayName(id: string, who: string) {
  return bearers[id] ?? who.split(',')[0]!;
}
