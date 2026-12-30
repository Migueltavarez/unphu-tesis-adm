import { expect, test } from '@playwright/test';
import { Account, signIn } from './helpers';

const ONE_PER_ROLE: Account[] = [
  'admin', 'coordinator', 'director', 'advisor', 'registro', 'cobros', 'caja', 'jurado', 'ana',
];

for (const account of ONE_PER_ROLE) {
  test(`el menú de ${account} abre sin errores y cabe en un teléfono`, async ({ browser }) => {
    const problems: string[] = [];
    const page = await signIn(browser, account, problems);
    await expect(page.locator('aside nav a').first()).toBeVisible();
    const links = await page.locator('aside nav a').evaluateAll((all) => all.map((a) => a.getAttribute('href')!));
    await page.setViewportSize({ width: 375, height: 800 });

    for (const url of links) {
      await page.goto(url);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await page.waitForTimeout(500); // los datos llegan después del título
      const overflow = await page.evaluate(() => {
        const main = document.querySelector('main') ?? document.documentElement;
        return main.scrollWidth - main.clientWidth;
      });
      if (overflow > 1) problems.push(`${url}: se sale ${overflow} px a lo ancho`);
    }
    expect(problems).toEqual([]);
  });
}
