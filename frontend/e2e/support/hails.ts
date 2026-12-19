import { expect, type Locator } from '@playwright/test';
import fleet from '../../../shared/data/world/mediterranean/merchants.json' with { type: 'json' };

export async function expectCrewGreeting(dialog: Locator) {
  const vessel = await dialog.getByRole('button', { pressed: true, name: /NPC ·/ }).innerText();
  const crew = Object.entries(fleet.hails).find(([role]) => vessel.includes('· ' + role));
  expect(crew, vessel).toBeDefined();
  await expect
    .poll(
      async () => {
        const reply = await dialog.getByRole('status').innerText();
        return crew![1].some((line) => reply.startsWith('“' + line + '”'));
      },
      { message: 'A greeting from ' + vessel },
    )
    .toBe(true);
}
