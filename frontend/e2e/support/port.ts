import type { Page } from '@playwright/test';

// The captain covers the full distance, including under software WebGL in CI.
export async function walkToService(page: Page, service: 'inventory' | 'market' | 'shipyard') {
  await page.getByTestId('port-' + service).click();
  await page.getByRole('dialog').waitFor({ timeout: 90000 });
}
export async function boardShip(page: Page) {
  await page.getByTestId('port-board').click();
  await page.getByRole('button', { name: 'Undock', exact: true }).waitFor({ timeout: 90000 });
}
