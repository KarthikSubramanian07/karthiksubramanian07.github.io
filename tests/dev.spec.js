// @ts-check
const { test, expect } = require('@playwright/test');
const { injectAxe, checkA11y } = require('axe-playwright');

test.describe('Dev Profile subpage (/dev)', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/dev/');
  });

  test('has Dev Profile title', async ({ page }) => {
    await expect(page).toHaveTitle(/Dev Profile/);
  });

  test('canonical points to /dev/', async ({ page }) => {
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/dev\/$/);
  });

  test('is CSP-compliant: external css/js only, no inline style/script bodies', async ({ page }) => {
    // no <style> elements at all (CSP style-src 'self')
    expect(await page.locator('style').count()).toBe(0);
    // every <script> is external (has src) — no inline script bodies
    const inlineScripts = await page.evaluate(
      () => [...document.scripts].filter((s) => !s.src && s.textContent.trim().length > 0).length
    );
    expect(inlineScripts).toBe(0);
    await expect(page.locator('link[href="/dev.css"]')).toHaveCount(1);
    await expect(page.locator('script[src="/dev.js"]')).toHaveCount(1);
  });

  test('renders four stat cards', async ({ page }) => {
    await expect(page.locator('.stat')).toHaveCount(4);
  });

  test('renders seven stack panels', async ({ page }) => {
    await expect(page.locator('#stack .panel')).toHaveCount(7);
  });

  test('email is obfuscated and non-scrapable (no literal address in HTML)', async ({ page }) => {
    const content = await page.content();
    // Assemble from parts so a literal address never appears in this source file.
    const literal = ['karthik', 'subramanian'].join('.') + '@' + ['berkeley', 'edu'].join('.');
    expect(content).not.toContain(literal);
    expect(content).not.toContain('mailto:karthik');
    const emailBtn = page.locator('.email-open');
    await expect(emailBtn).toBeVisible();
    await expect(emailBtn).toHaveAttribute('data-email', /\[at\]/);
  });

  test('Email and Discord expose a copy button; LinkedIn/Instagram are external links', async ({ page }) => {
    // two copy buttons (email + discord)
    await expect(page.locator('.copybtn')).toHaveCount(2);
    await expect(page.locator('a.cmain[href*="linkedin.com"][target="_blank"]')).toHaveCount(1);
    await expect(page.locator('a.cmain[href*="instagram.com"][target="_blank"]')).toHaveCount(1);
  });

  test('all target=_blank links carry noopener noreferrer', async ({ page }) => {
    const links = page.locator('a[target="_blank"]');
    const n = await links.count();
    expect(n).toBeGreaterThan(0);
    for (let i = 0; i < n; i++) {
      const rel = await links.nth(i).getAttribute('rel');
      expect(rel).toContain('noopener');
      expect(rel).toContain('noreferrer');
    }
  });

  test('starfield canvas is present', async ({ page }) => {
    await expect(page.locator('#sky')).toBeAttached();
  });

  test('has a back link to home in topbar', async ({ page }) => {
    await expect(page.locator('a.back-link[href="/"]')).toBeVisible();
  });

  test('no uncaught JS errors', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (err) => {
      if (/cloudflareinsights|CF_ANALYTICS/.test(err.message)) return;
      errors.push(err.message);
    });
    await page.goto('/dev/');
    await page.waitForTimeout(1500);
    expect(errors).toHaveLength(0);
  });

  test('passes axe accessibility scan', async ({ page }) => {
    await injectAxe(page);
    await checkA11y(page, undefined, {
      detailedReport: false,
      axeOptions: { rules: { 'color-contrast': { enabled: false } } },
    });
  });
});

test.describe('Dev Profile live numbers', () => {
  const values = (page) => page.locator('.stat .v').allTextContents();
  const stats = { commits: 11000, contributions: 300, repos: 75, years: 5 };

  test('a slow stats file still ends up on the cards, with nothing else shown first', async ({ page }) => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    await page.route('**/dev-stats.json', async (route) => {
      await held;
      await route.fulfill({ json: stats });
    });
    await page.goto('/dev/');
    await page.locator('#stats').scrollIntoViewIfNeeded();
    await expect(page.locator('.stat.rise')).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(await values(page)).toEqual(['—', '—', '—', '—']);
    release();
    await expect.poll(() => values(page)).toEqual(['11000', '300', '75', '5']);
  });

  test('a missing stats file leaves dashes, not old numbers', async ({ page }) => {
    await page.route('**/dev-stats.json', (route) => route.fulfill({ status: 404 }));
    await page.goto('/dev/');
    await page.locator('#stats').scrollIntoViewIfNeeded();
    await expect(page.locator('.stat.rise')).toHaveCount(0);
    await page.waitForTimeout(600);
    expect(await values(page)).toEqual(['—', '—', '—', '—']);
  });
});

test.describe('Dev Profile on a phone', () => {
  for (const width of [320, 390, 700]) {
    test(`rocket and planet are drawn at ${width}px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 800 });
      await page.goto('/dev/');
      const box = await page.locator('#craft svg').boundingBox();
      expect(box?.width).toBe(250);
      expect(box?.x).toBeGreaterThanOrEqual(0);
      expect((box?.x ?? 0) + 250).toBeLessThanOrEqual(width);
    });
  }
});

test.describe('Dev Profile star field', () => {
  const blank = (page) => page.evaluate(() => {
    const sky = document.getElementById('sky');
    const empty = document.createElement('canvas');
    empty.width = sky.width;
    empty.height = sky.height;
    return sky.toDataURL() === empty.toDataURL();
  });

  test('with reduced motion the ring dust stands still', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/dev/');
    const dust = () => page.locator('#dust circle').evaluateAll((els) => els.map((el) => el.getAttribute('cx')));
    await expect.poll(async () => (await dust()).every(Boolean)).toBe(true);
    const before = await dust();
    await page.waitForTimeout(500);
    expect(await dust()).toEqual(before);
  });

  test('with reduced motion the stars survive a resize', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 800, height: 700 });
    await page.goto('/dev/');
    expect(await blank(page)).toBe(false);
    const width = () => page.evaluate(() => document.getElementById('sky').width);
    const before = await width();
    await page.setViewportSize({ width: 900, height: 700 });
    await expect.poll(width).toBeGreaterThan(before);
    expect(await blank(page)).toBe(false);
  });

  test('a height change, as when a phone hides its address bar, keeps the same stars', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.setViewportSize({ width: 390, height: 700 });
    await page.goto('/dev/');
    const sky = () => page.evaluate(() => {
      const canvas = document.getElementById('sky');
      const top = canvas.getContext('2d').getImageData(0, 0, canvas.width, Math.floor(canvas.width * 1.5)).data;
      return { height: canvas.height, top: top.join() };
    });
    expect(await blank(page)).toBe(false);
    const before = await sky();
    await page.setViewportSize({ width: 390, height: 780 });
    await expect.poll(async () => (await sky()).height).toBeGreaterThan(before.height);
    expect((await sky()).top === before.top).toBe(true);
  });
});

test.describe('Dev Profile copy buttons', () => {
  for (const works of [true, false]) {
    test(works ? 'a tick confirms a copy' : 'no tick appears when copying fails', async ({ page }) => {
      await page.addInitScript((ok) => {
        Object.defineProperty(navigator, 'clipboard', {
          value: { writeText: () => (ok ? Promise.resolve() : Promise.reject(new Error('denied'))) },
        });
      }, works);
      const errors = [];
      page.on('pageerror', (err) => errors.push(err.message));
      await page.goto('/dev/');
      const button = page.locator('.copybtn').first();
      await button.click();
      await page.waitForTimeout(100);
      expect(await button.evaluate((el) => el.classList.contains('copied'))).toBe(works);
      expect(errors).toEqual([]);
    });
  }
});

test.describe('Home → Dev Profile navigation', () => {
  test('Dev Profile widget is a visible link to /dev/', async ({ page }) => {
    await page.goto('/');
    const dev = page.locator('a.devnav');
    await expect(dev).toBeVisible();
    await expect(dev).toHaveAttribute('href', '/dev/');
    await expect(dev).toContainText('Dev');
  });

  test('clicking the Dev Profile widget navigates to /dev/', async ({ page }) => {
    await page.goto('/');
    await page.locator('a.devnav').click();
    await expect(page).toHaveURL(/\/dev\/?$/);
    await expect(page).toHaveTitle(/Dev Profile/);
  });
});
