import { expect, type Page } from '@playwright/test';

export const DEMO = { email: 'admin@khodnymaak.com', password: 'Demo@12345' };

/** Collects uncaught page errors and console errors so a test can assert a clean run. */
export function trackErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
  return errors;
}

export async function login(page: Page, next = '/', opts: { remember?: boolean } = {}) {
  await page.goto(`/login${next !== '/' ? `?next=${encodeURIComponent(next)}` : ''}`);
  await page.locator('input[autocomplete="username"]').fill(DEMO.email);
  await page.locator('input[autocomplete="current-password"]').fill(DEMO.password);
  if (opts.remember === false) await page.getByLabel('تذكرني على هذا الجهاز').uncheck();
  await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
  await page.waitForURL((u) => !u.pathname.startsWith('/login'), { timeout: 20_000 });
  await expect(page.locator('h1').first()).toBeVisible();
}

export async function openAccountMenu(page: Page) {
  await page.getByRole('button', { name: /قائمة الحساب/ }).click();
}

export async function expectToast(page: Page, text: string | RegExp) {
  await expect(page.getByRole('status').filter({ hasText: text }).first()).toBeVisible();
}
