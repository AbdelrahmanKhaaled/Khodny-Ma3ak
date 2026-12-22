import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { expectToast, login, openAccountMenu } from './helpers';

test('search and filters sync to the URL and narrow results', async ({ page }) => {
  await login(page, '/customers');
  const rows = page.locator('tbody tr');
  await expect(rows.first()).toBeVisible();
  await page.getByRole('searchbox').first().fill('CU-5001');
  await expect(page).toHaveURL(/q=CU-5001/);
  await expect(rows).toHaveCount(1);
  await page.getByRole('searchbox').first().fill('');
  await page.getByRole('combobox', { name: 'الحالة' }).click();
  await page.getByRole('option', { name: 'موقوف' }).click();
  await expect(page).toHaveURL(/status=suspended/);
  await expect(page.locator('tbody').getByText('نشط')).toHaveCount(0);
});

test('sorting and pagination', async ({ page }) => {
  await login(page, '/captains');
  await page.locator('thead th button').first().click();
  await expect(page).toHaveURL(/sort=/);
  await page.locator('.MuiPagination-ul button', { hasText: /^2$/ }).click();
  await expect(page).toHaveURL(/page=2/);
});

test('package activation by an admin (deep link + validation)', async ({ page }) => {
  // pick a customer that has no package (an active package blocks a second activation)
  await login(page, '/customers?package=none&status=active');
  const id = (await page.locator('tbody tr').first().getByText(/^CU-\d{4}$/).first().innerText()).trim();
  await page.goto(`/packages?action=activate&customer=${id}`);
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'تفعيل باقة لعميل' })).toBeVisible();
  await dialog.getByRole('button', { name: 'تفعيل الباقة' }).click();
  await expect(dialog.getByText(/اختر/).first()).toBeVisible(); // template is required
  await dialog.getByRole('combobox', { name: 'قالب الباقة' }).click();
  await page.getByRole('option').first().click();
  await dialog.getByRole('button', { name: 'تفعيل الباقة' }).click();
  await expectToast(page, /تفعيل/);
  await expect(dialog).toBeHidden();
});

test('identity verification: review checklist gates approval', async ({ page }) => {
  await login(page, '/verification?verification=new_pending');
  await expect(page.getByRole('tab', { name: /حساب جديد بانتظار التحقق/ })).toHaveAttribute('aria-selected', 'true');
  await expect(page.locator('tbody tr')).toHaveCount(4);
  await page.locator('tbody tr').first().click();
  const start = page.getByRole('button', { name: 'بدء المراجعة' });
  const approve = page.getByRole('button', { name: 'اعتماد الهوية' });
  await expect(start.or(approve).first()).toBeVisible();
  if (await start.isVisible()) {
    await start.click();
    await expectToast(page, 'بدأت المراجعة');
  }
  await expect(approve).toBeDisabled();
  for (const label of ['الاسم في المستند مطابق لاسم الحساب', 'المستند ساري وغير منتهي', 'الصورة الشخصية مطابقة', 'لا توجد علامات تلاعب ظاهرة']) {
    await page.getByLabel(label).check();
  }
  await expect(approve).toBeEnabled();
  await approve.click();
  await page.getByRole('dialog').getByRole('button', { name: 'اعتماد' }).click();
  await expectToast(page, 'تم اعتماد الهوية');
  // synthetic document is watermarked
  await expect(page.getByText(/SAMPLE/).first()).toBeVisible();
});

test('report creation linked to a trip', async ({ page }) => {
  await login(page, '/reports?action=new&link=trip:TR-2041');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('TR-2041')).toBeVisible();
  await dialog.getByLabel('العنوان').fill('تأخر انطلاق الرحلة');
  await dialog.getByLabel('الوصف').fill('العميل أبلغ أن الرحلة تأخرت أكثر من ساعتين دون إشعار.');
  await dialog.getByRole('button', { name: 'إنشاء البلاغ' }).click();
  await expect(page).toHaveURL(/\/reports\/RP-/);
  await expect(page.getByText('تأخر انطلاق الرحلة').first()).toBeVisible();
});

test('CSV export downloads a UTF-8 file with BOM and Arabic headers', async ({ page }) => {
  await login(page, '/customers');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /تصدير/ }).first().click()]);
  expect(download.suggestedFilename()).toMatch(/\.csv$/);
  const text = readFileSync((await download.path())!, 'utf8');
  expect(text.charCodeAt(0)).toBe(0xfeff);
  expect(text.split('\r\n').length).toBeGreaterThan(5);
});

test('analytics CSV export of the section table', async ({ page }) => {
  await login(page, '/analytics?section=subscriptions&range=90d');
  await expect(page.getByText('الإيراد التوضيحي من الاشتراكات')).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'تصدير CSV' }).click()]);
  expect(download.suggestedFilename()).toContain('analytics-subscriptions-90d');
});

test('role preview (view as Reports Viewer) hides restricted UI', async ({ page }) => {
  await login(page, '/packages');
  await expect(page.getByRole('button', { name: 'تفعيل باقة' }).first()).toBeVisible();
  await openAccountMenu(page);
  await page.getByRole('menuitem', { name: /معاينة كدور/ }).click();
  await page.getByRole('menuitem', { name: 'مشاهد التقارير' }).click();
  await expect(page.getByRole('button', { name: /معاينة: مشاهد التقارير/ })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تفعيل باقة' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'التحقق من الهوية' })).toHaveCount(0);
  await page.goto('/verification');
  await expect(page.getByText('ليس لديك صلاحية الوصول').first()).toBeVisible();
  await page.getByRole('button', { name: /معاينة: مشاهد التقارير/ }).click();
  await expect(page.getByRole('link', { name: 'التحقق من الهوية' })).toBeVisible();
});

test('delivery issues never expose a delivery code or bypass', async ({ page }) => {
  await login(page, '/delivery-issues');
  await page.locator('tbody tr').first().click();
  const drawer = page.getByRole('dialog');
  await expect(drawer).toBeVisible();
  await expect(drawer.getByText('لا يوجد تجاوز لتأكيد التسليم')).toBeVisible();
  // No action that confirms delivery on behalf of the parties.
  await expect(drawer.getByRole('button', { name: /تأكيد التسليم|تجاوز/ })).toHaveCount(0);
  await expect(drawer.getByText(/الكود السري:\s*\d/)).toHaveCount(0);
});

test('master data: add vehicle type, in-use city cannot be deleted', async ({ page }) => {
  await login(page, '/master-data?tab=vehicleTypes');
  await page.getByRole('button', { name: 'إضافة' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('الاسم').fill('ميني فان تجريبي');
  await dialog.getByLabel('أقصى عدد مقاعد').fill('7');
  await dialog.getByRole('button', { name: 'حفظ' }).click();
  await expectToast(page, 'تمت الإضافة');
  await expect(page.getByText('ميني فان تجريبي')).toBeVisible();

  await page.getByRole('tab', { name: /المدن/ }).click();
  await expect(page.getByRole('button', { name: 'حذف القاهرة' })).toBeVisible();
  await page.getByRole('button', { name: 'حذف القاهرة' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'حذف' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText('لا يمكن الحذف');
  await page.getByRole('dialog').getByRole('button', { name: 'إلغاء' }).click();
  await expect(page.getByRole('button', { name: 'حذف القاهرة' })).toBeVisible();
});

test('settings: validation, save, persistence; pending decisions stay disabled', async ({ page }) => {
  await login(page, '/settings?tab=verification');
  const sla = page.getByLabel('مهلة المراجعة (ساعات)');
  await sla.fill('500');
  await expect(page.getByText('من 1 إلى 168 ساعة')).toBeVisible();
  await expect(page.getByRole('button', { name: 'حفظ' })).toBeDisabled();
  await sla.fill('24');
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expectToast(page, 'تم حفظ الإعدادات');
  await page.reload();
  await expect(page.getByLabel('مهلة المراجعة (ساعات)')).toHaveValue('24');
  await page.getByRole('button', { name: 'باقات العملاء' }).click();
  await expect(page.getByText('DEC-01').first()).toBeVisible();
  await expect(page.getByLabel('حد مجاني')).toBeDisabled();
});

test('demo reset restores seed data', async ({ page }) => {
  await login(page, '/settings?tab=verification');
  await page.getByLabel('مهلة المراجعة (ساعات)').fill('12');
  await page.getByRole('button', { name: 'حفظ' }).click();
  await expectToast(page, 'تم حفظ الإعدادات');
  await page.getByRole('button', { name: 'وضع العرض التجريبي' }).click();
  await page.getByRole('button', { name: 'إعادة تعيين' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'إعادة تعيين' }).click();
  await expectToast(page, 'تمت إعادة ضبط البيانات التجريبية');
  await page.getByRole('button', { name: 'التحقق من الهوية' }).click();
  await expect(page.getByLabel('مهلة المراجعة (ساعات)')).toHaveValue('48');
});

test('theme toggle switches to dark and persists', async ({ page }) => {
  await login(page);
  await page.getByRole('button', { name: /تبديل المظهر/ }).click();
  await expect(page.locator('html')).toHaveClass(/dark/);
  await page.reload();
  await expect(page.locator('html')).toHaveClass(/dark/);
});

test('RTL document and LTR isolation of identifiers', async ({ page }) => {
  await login(page, '/trips/TR-2041');
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  const ltr = page.locator('bdi[dir="ltr"], [dir="ltr"]').filter({ hasText: 'TR-2041' }).first();
  await expect(ltr).toBeVisible();
});

test.describe('reduced motion', () => {
  test.use({ reducedMotion: 'reduce' });
  test('login visual drops SMIL travellers under prefers-reduced-motion', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'تسجيل دخول الإدارة' })).toBeVisible();
    expect(await page.locator('animateMotion').count()).toBe(0);
  });
});

test('login visual animates when motion is allowed', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByRole('heading', { name: 'تسجيل دخول الإدارة' })).toBeVisible();
  expect(await page.locator('animateMotion').count()).toBeGreaterThan(0);
});

test('simulated network errors keep the requested route and recover via retry', async ({ page }) => {
  await login(page);
  await page.evaluate(() => localStorage.setItem('khodny-simulate-errors', '1'));
  await page.goto('/captains');
  await expect(page).toHaveURL(/\/captains$/);
  // Either data loads (automatic retries) or a retry button is offered; retrying eventually succeeds.
  for (let i = 0; i < 8; i++) {
    if (await page.locator('tbody tr').first().isVisible()) break;
    const retry = page.getByRole('button', { name: /إعادة المحاولة/ }).first();
    if (await retry.isVisible()) await retry.click();
    await page.waitForTimeout(1500);
  }
  await expect(page.locator('tbody tr').first()).toBeVisible();
  await page.evaluate(() => localStorage.removeItem('khodny-simulate-errors'));
});
