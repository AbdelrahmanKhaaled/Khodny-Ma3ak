import { expect, test } from '@playwright/test';
import { login, trackErrors } from './helpers';

/** Every route in the dashboard, including detail pages for the reused reference IDs. */
const ROUTES: [string, string | RegExp][] = [
  ['/', /.+/],
  ['/analytics', 'التحليلات والتقارير'],
  ['/customers', 'العملاء'],
  ['/customers/CU-5001', /.+/],
  ['/captains', 'الكباتن'],
  ['/captains/CP-1001', /.+/],
  ['/verification', /التحقق/],
  ['/trips', 'الرحلات'],
  ['/trips/TR-2041', /TR-2041/],
  ['/trips/TR-2057', /TR-2057/],
  ['/shipments/local', /الشحن المحلي/],
  ['/shipments/international', /الشحن الدولي/],
  ['/shipments/KM-10245', /KM-10245/],
  ['/shipments/KM-10252', /KM-10252/],
  ['/rides', /التوصيلات/],
  ['/rides/RD-3104', /RD-3104/],
  ['/rides/RD-3109', /RD-3109/],
  ['/negotiations', /الطلبات والتفاوض/],
  ['/tracking', /مركز التتبع/],
  ['/delivery-issues', /مشكلات تأكيد التسليم/],
  ['/packages', /باقات العملاء/],
  ['/subscriptions', /اشتراكات الكباتن/],
  ['/reports', /البلاغات/],
  ['/ratings', /التقييمات/],
  ['/notifications', /الإشعارات/],
  ['/support', /الدعم/],
  ['/master-data', 'البيانات الأساسية'],
  ['/admins', 'المدراء والصلاحيات'],
  ['/settings', 'الإعدادات'],
  ['/profile', /.+/],
];

test('every route renders a heading without runtime errors', async ({ page }) => {
  test.setTimeout(180_000);
  const errors = trackErrors(page);
  await login(page);
  for (const [path, heading] of ROUTES) {
    await page.goto(path);
    await expect(page.locator('h1').first(), path).toHaveText(heading);
    await expect(page.getByText('حدث خطأ غير متوقع')).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test('unknown route shows the 404 page inside the shell', async ({ page }) => {
  await login(page);
  await page.goto('/does-not-exist');
  await expect(page.getByText('404')).toBeVisible();
});

test('sidebar navigation and shipping submenu', async ({ page }) => {
  await login(page);
  const nav = page.getByRole('navigation', { name: 'القائمة الرئيسية' }).first();
  await nav.getByRole('link', { name: 'الكباتن', exact: true }).click();
  await expect(page).toHaveURL(/\/captains$/);
  await nav.getByRole('link', { name: 'الشحن الدولي' }).click();
  await expect(page).toHaveURL(/\/shipments\/international$/);
  await expect(page.locator('h1')).toHaveText(/الشحن الدولي/);
  // breadcrumbs go back home
  await page.getByRole('navigation', { name: 'مسار التنقل' }).getByRole('link').first().click();
  await expect(page).toHaveURL(/\/$/);
});

test('command palette searches records and navigates (Ctrl+K)', async ({ page }) => {
  await login(page);
  await page.keyboard.press('Control+k');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await dialog.getByRole('combobox').or(dialog.getByRole('textbox')).first().fill('TR-2041');
  await expect(dialog.getByRole('option', { name: /TR-2041/ }).first()).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/trips\/TR-2041/);
});

test('mobile navigation drawer (390px)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page);
  await page.getByRole('button', { name: 'القائمة' }).click();
  await page.getByRole('link', { name: 'التوصيلات' }).click();
  await expect(page).toHaveURL(/\/rides$/);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(1);
});
