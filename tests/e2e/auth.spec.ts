import { expect, test } from '@playwright/test';
import { DEMO, login, openAccountMenu, trackErrors } from './helpers';

test.describe('Authentication (demo)', () => {
  test('protected route redirects to login with a safe next param', async ({ page }) => {
    await page.goto('/captains');
    await expect(page).toHaveURL(/\/login\?next=%2Fcaptains/);
    await expect(page.getByRole('heading', { name: 'تسجيل دخول الإدارة' })).toBeVisible();
    // Demo auth is clearly labelled.
    await expect(page.getByText('وضع العرض التجريبي').first()).toBeVisible();
  });

  test('validation and wrong-credential errors', async ({ page }) => {
    await page.goto('/login');
    await page.locator('input[autocomplete="username"]').fill('not-an-email');
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await expect(page.getByText('أدخل بريدًا إلكترونيًا صالحًا')).toBeVisible();
    await page.locator('input[autocomplete="username"]').fill(DEMO.email);
    await page.locator('input[autocomplete="current-password"]').fill('Wrong@12345');
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await expect(page.getByText('البريد الإلكتروني أو كلمة المرور غير صحيحة.')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);
  });

  test('demo credentials button, login to next, no plaintext password persisted, logout', async ({ page }) => {
    const errors = trackErrors(page);
    await page.goto('/login?next=%2Fcaptains');
    await page.getByRole('button', { name: 'استخدام بيانات الدخول التجريبية' }).click();
    await expect(page.locator('input[autocomplete="username"]')).toHaveValue(DEMO.email);
    await page.getByRole('button', { name: 'تسجيل الدخول' }).click();
    await expect(page).toHaveURL(/\/captains$/);
    await expect(page.getByRole('heading', { level: 1, name: 'الكباتن' })).toBeVisible();

    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage }) + JSON.stringify({ ...sessionStorage }));
    expect(stored).not.toContain(DEMO.password);
    expect(stored).toContain('khodny-admin-session');

    // Session survives reload (remember me is on by default).
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: 'الكباتن' })).toBeVisible();

    await openAccountMenu(page);
    await page.getByRole('menuitem', { name: 'تسجيل الخروج' }).click();
    await expect(page).toHaveURL(/\/login/);
    await page.goto('/reports');
    await expect(page).toHaveURL(/\/login\?next=%2Freports/);
    expect(errors).toEqual([]);
  });

  test('open-redirect is ignored for external next', async ({ page }) => {
    await login(page, 'https://evil.example/');
    await expect(page).toHaveURL(/localhost:\d+\/$/);
  });

  test('without remember-me the session lives in sessionStorage only', async ({ page }) => {
    await login(page, '/', { remember: false });
    const where = await page.evaluate(() => ({ local: !!localStorage.getItem('khodny-admin-session'), session: !!sessionStorage.getItem('khodny-admin-session') }));
    expect(where).toEqual({ local: false, session: true });
  });

  test('forgot-password flow is simulated', async ({ page }) => {
    await page.goto('/login');
    await page.getByRole('button', { name: 'نسيت كلمة المرور؟' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('textbox').fill(DEMO.email);
    await dialog.getByRole('button', { name: 'إرسال الرابط' }).click();
    await expect(dialog.getByText(/تمت المحاكاة/)).toBeVisible();
  });
});

test('confidential references are never served', async ({ request }) => {
  for (const p of ['/references/requirements/Khodny_Maak_SRS_Arabic.pdf', '/references/branding/Application%20Logo.svg', '/REFERENCES/figma/']) {
    const r = await request.get(p);
    expect(r.status(), p).toBe(404);
  }
});
