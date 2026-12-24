import { mkdirSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { login, trackErrors } from './helpers';

/**
 * Verification screenshots at the required breakpoints, saved to ../docs/screenshots/<w>x<h>/.
 * Also asserts there is no horizontal page overflow at any size (responsive check).
 * Run with: npm run test:screens (separate Playwright project, not part of test:e2e)
 */

const VIEWPORTS = [
  { w: 1920, h: 1080 },
  { w: 1440, h: 900 },
  { w: 1280, h: 800 },
  { w: 768, h: 1024 },
  { w: 390, h: 844 },
];
const PAGES: [string, string][] = [
  ['01-overview', '/'],
  ['02-customers', '/customers'],
  ['03-captain-detail', '/captains/CP-1001'],
  ['04-verification', '/verification'],
  ['05-trip-TR-2041', '/trips/TR-2041'],
  ['06-shipments-local', '/shipments/local'],
  ['07-shipment-KM-10245', '/shipments/KM-10245'],
  ['08-ride-RD-3104', '/rides/RD-3104'],
  ['09-negotiations', '/negotiations'],
  ['10-tracking', '/tracking'],
  ['11-delivery-issues', '/delivery-issues'],
  ['12-packages', '/packages'],
  ['13-subscriptions', '/subscriptions'],
  ['14-reports', '/reports'],
  ['15-ratings', '/ratings'],
  ['16-notifications', '/notifications'],
  ['17-support', '/support'],
  ['18-master-data', '/master-data'],
  ['19-analytics', '/analytics'],
  ['20-admins-roles', '/admins?tab=roles'],
  ['21-settings', '/settings'],
];

async function settle(page: Page) {
  await expect(page.locator('h1').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(1200); // count-up numbers and chart entrance
}
const overflowX = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

for (const vp of VIEWPORTS) {
  test(`screens ${vp.w}x${vp.h}`, async ({ page }) => {
    test.setTimeout(240_000);
    const dir = `../docs/screenshots/${vp.w}x${vp.h}`;
    mkdirSync(dir, { recursive: true });
    const errors = trackErrors(page);
    await page.setViewportSize({ width: vp.w, height: vp.h });

    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'ØªØ³Ø¬ÙŠÙ„ Ø¯Ø®ÙˆÙ„ Ø§Ù„Ø¥Ø¯Ø§Ø±Ø©' })).toBeVisible();
    await page.waitForTimeout(1500);
    await page.screenshot({ path: `${dir}/00-login.png` });

    await login(page);
    const overflowing: string[] = [];
    for (const [name, path] of PAGES) {
      await page.goto(path);
      await settle(page);
      if ((await overflowX(page)) > 1) overflowing.push(path);
      await page.screenshot({ path: `${dir}/${name}.png` });
    }
    expect(overflowing, 'pages with horizontal overflow').toEqual([]);
    expect(errors).toEqual([]);
  });
}

test('dark theme screens 1440x900', async ({ page }) => {
  test.setTimeout(180_000);
  const dir = '../docs/screenshots/dark-1440x900';
  mkdirSync(dir, { recursive: true });
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.goto('/login');
  await page.evaluate(() => localStorage.setItem('khodny-admin-ui', JSON.stringify({ state: { mode: 'dark', sidebarCollapsed: false }, version: 0 })));
  await page.reload();
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${dir}/00-login.png` });
  await login(page);
  await expect(page.locator('html')).toHaveClass(/dark/);
  for (const [name, path] of PAGES.filter(([n]) => /overview|verification|shipment-KM|tracking|analytics|settings|captain-detail/.test(n))) {
    await page.goto(path);
    await settle(page);
    await page.screenshot({ path: `${dir}/${name}.png` });
  }
});

test('state screens: collapsed sidebar, command palette, error simulation', async ({ page }) => {
  test.setTimeout(120_000);
  const dir = '../docs/screenshots/states';
  mkdirSync(dir, { recursive: true });
  await login(page);
  await page.getByRole('button', { name: 'Ø·ÙŠ Ø§Ù„Ù‚Ø§Ø¦Ù…Ø©' }).click();
  await page.waitForTimeout(600);
  await page.screenshot({ path: `${dir}/sidebar-collapsed.png` });
  await page.keyboard.press('Control+k');
  await page.getByRole('dialog').getByRole('combobox').or(page.getByRole('dialog').getByRole('textbox')).first().fill('KM-10');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${dir}/command-palette.png` });
  await page.keyboard.press('Escape');
  await page.evaluate(() => localStorage.setItem('khodny-simulate-errors', '1'));
  await page.goto('/customers');
  await expect(page).toHaveURL(/\/customers/);
  await page.waitForTimeout(6000);
  await page.screenshot({ path: `${dir}/error-simulation.png` });
});
