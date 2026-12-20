import { expect, test } from '@playwright/test';

const appStore = 'https://apps.apple.com/sa/app/masrifi-ratibi/id6834811274';
const playStore = 'https://play.google.com/store/apps/details?id=com.masarifi.mobile';

for (const lang of ['ar', 'en']) {
  const path = lang === 'ar' ? '/' : '/en/';
  test(lang + ' loads local assets and has no placeholder links', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    page.on('response', (res) => {
      if (res.status() >= 400) errors.push(res.url());
    });
    await page.goto(path);
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('html')).toHaveAttribute('dir', lang === 'ar' ? 'rtl' : 'ltr');
    await expect(page.locator('a[href="#"]')).toHaveCount(0);
    await expect(page.locator('.download-qr')).toHaveAttribute('href', appStore);
    await expect(page.locator('.store-links a:first-child')).toHaveCount(2);
    await expect(page.locator('.store-links a[href*="play.google.com"]')).toHaveCount(
      process.env.PUBLIC_GOOGLE_PLAY_AVAILABLE === 'true' ? 2 : 0,
    );
    for (const link of await page.locator('.store-links a').all()) {
      expect([appStore, playStore]).toContain(await link.getAttribute('href'));
    }
    await page.evaluate(async () => {
      await document.fonts.ready;
      await Promise.all(
        Array.from(document.images, (img) => {
          img.loading = 'eager';
          return img.decode();
        }),
      );
    });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
      true,
    );
    expect(errors).toEqual([]);
  });

  test(lang + ' walkthrough and language switch preserve the current step', async ({ page }) => {
    await page.goto(path);
    const menu = page.locator('.mobile-nav');
    if (await menu.isVisible()) {
      await menu.locator('summary').click();
      await menu.locator('a[href="#capture"]').click();
      await expect(menu.locator('div')).toBeHidden();
    }
    await page.locator('[data-start]:visible').first().click();
    for (const step of ['coffee', 'logged', 'report']) {
      const panel = page.locator('[data-step=' + step + ']');
      await expect(panel).toBeVisible();
      await panel.locator('button:not(.plain)').click();
    }
    await expect(page.locator('[data-step=answer]')).toBeVisible();
    await page.locator('.language').click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang === 'ar' ? 'en' : 'ar');
    await expect(page.locator('[data-step=answer]')).toBeVisible();
    await page.locator('[data-step=answer] .plain').click();
    await expect(page.locator('#cover img')).toBeVisible();
    await page.locator('.language').click();
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.locator('#cover img')).toBeVisible();
    await page.locator('[data-tab=report]').click();
    await expect(page.locator('[data-feature=salary]')).toBeHidden();
    await expect(page.locator('[data-feature=report]')).toBeVisible();
    await page.locator('[data-ask]').click();
    await expect(page.locator('[data-step=answer]')).toBeVisible();
  });
}
