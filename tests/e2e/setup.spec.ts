import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
const isConfigured = Boolean(
  process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
);
test.describe('unconfigured workspace', () => {
  test.skip(isConfigured, 'Setup-only assertions require no configured Supabase environment.');
  test('dashboard is explicit about setup and contains no fabricated records', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Hey there, welcome back.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Finish setup' })).toBeVisible();
    await expect(page.getByText('Your campus story starts here.')).toBeVisible();
    await expect(page.locator('.metric-card>strong')).toHaveText(['—', '—', '—', '—']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await mkdir('.local', { recursive: true });
    await page.screenshot({ path: '.local/campusflow-desktop.png', fullPage: true });
  });
  test('setup action opens an accessible dialog; sidebar routes are interactive', async ({
    page,
  }) => {
    await page.goto('/');
    await page.getByRole('button', { name: 'Create a new request' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Bring your campus online.' })).toBeVisible();
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('button', { name: 'Digital gatepasses', exact: true }).click();
    await expect(
      page.getByRole('heading', { name: 'Your pass is a few approvals away.' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Help & guidance', exact: true }).click();
    await page.getByText('What if I am returning late?', { exact: true }).click();
    await expect(
      page.getByText('You can still generate a fresh return credential', { exact: false })
    ).toBeVisible();
  });
  test('login and recovery never pretend that an unconfigured backend works', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Good to see you again.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in to CampusFlow' })).toBeDisabled();
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page.getByRole('heading', { name: 'Let’s get you back in.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send recovery link' })).toBeDisabled();
  });
  test('mobile navigation, setup dialog and layout remain usable', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('button', { name: 'Open navigation' })).toBeVisible();
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('button', { name: 'My applications', exact: true }).click();
    await expect(page.getByRole('heading', { name: 'All applications' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true
    );
    await page.getByRole('button', { name: 'Open navigation' }).click();
    await page.getByRole('button', { name: 'Overview', exact: true }).click();
    await mkdir('.local', { recursive: true });
    await page.screenshot({ path: '.local/campusflow-mobile.png', fullPage: true });
  });
  test('cross-origin mutations are blocked before any backend action', async ({ request }) => {
    const response = await request.post('/api/requests', {
      headers: { Origin: 'https://unrelated.example' },
      data: { status: 'APPROVED' },
    });
    expect(response.status()).toBe(403);
    expect((await response.json()).error.code).toBe('FORBIDDEN');
  });
  test('invalid routes have a real not-found experience', async ({ page }) => {
    const response = await page.goto('/missing-campus-page');
    expect([200, 404]).toContain(response?.status());
    await expect(page.getByRole('heading', { name: 'This path is off campus.' })).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', 'noindex');
  });
});
