import { readFileSync } from 'fs';
import { Browser, expect, Request, test } from '@playwright/test';
import { reuseSession } from './helpers';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64',
);

test('una imagen insertada en el editor se guarda y sale en el Word', async ({ browser }) => {
  const problems: string[] = [];
  const page = await reuseSession(browser, 'ana', problems);
  await page.goto('/dashboard/student/document');
  await page.locator('a[href*="/document/node/"]').filter({ hasText: /Borrador|En progreso/ }).first().click();
  await expect(page.locator('.ProseMirror')).toBeVisible();

  const saved = page.waitForResponse((r) => r.request().method() !== 'GET' && (r.request().postData() ?? '').includes('data:image/png') && r.ok());
  await page.locator('.editor-toolbar input[type=file]').setInputFiles({ name: 'Figura 1.png', mimeType: 'image/png', buffer: PIXEL });
  await expect(page.locator('.ProseMirror img[alt="Figura 1"]')).toBeVisible();
  await saved;
  await page.reload();
  await expect(page.locator('.ProseMirror img[alt="Figura 1"]')).toBeVisible();

  await page.goto('/dashboard/student/document');
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: /Word|DOCX/i }).first().click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.docx$/);
  // Dentro del ZIP, los nombres de archivo no van comprimidos.
  expect(readFileSync((await download.path())!).includes('word/media/')).toBe(true);
  expect(problems).toEqual([]);
});

test.describe('el editor no pierde texto', () => {
  const isSave = (r: Request) => ['POST', 'PATCH'].includes(r.method()) && /\/blocks(\/[^/]+)?$/.test(r.url());

  /** Abre una sección propia de la prueba, vacía, para no depender de las demás. */
  async function openNewSection(browser: Browser, name: string, problems: string[]) {
    const page = await reuseSession(browser, 'ana', problems);
    const nodesUrl = page.waitForResponse((r) => /\/thesis-works\/[^/]+\/document(\?|$)/.test(r.url()) && r.request().method() === 'GET' && r.ok());
    await page.goto('/dashboard/student/document');
    const res = await nodesUrl;
    const api = res.url().replace(/\/thesis-works\/.*/, '');
    const authorization = (await res.request().allHeaders()).authorization;
    const created = await page.request.post(`${api}/thesis-documents/${(await res.json()).id}/nodes`, {
      headers: { authorization }, data: { name, nodeType: 'section' },
    });
    expect(created.ok()).toBe(true);
    const { id } = await created.json();
    await page.reload();
    await page.locator(`a[href$="/document/node/${id}"]`).first().click();
    const editor = page.locator('.ProseMirror');
    await expect(editor).toBeVisible();
    await editor.click();
    const stored = async () => {
      const blocks = await (await page.request.get(`${api}/document-nodes/${id}/blocks`, { headers: { authorization } })).json();
      return blocks.map((b: { content: unknown }) => [...JSON.stringify(b.content).matchAll(/"text":"([^"]*)"/g)].map((m) => m[1]).join(''));
    };
    return { page, editor, stored };
  }

  test('lo escrito durante un guardado lento también se guarda, en un solo bloque', async ({ browser }) => {
    const problems: string[] = [];
    const { page, editor, stored } = await openNewSection(browser, 'Prueba guardado lento', problems);
    await page.route('**/blocks**', async (route) => {
      if (isSave(route.request())) await new Promise((r) => setTimeout(r, 3000));
      await route.continue();
    });
    const firstSave = page.waitForRequest(isSave);
    await page.keyboard.type('Primera.');
    await firstSave;
    await page.keyboard.type(' Segunda.');
    await expect.poll(stored, { timeout: 20_000 }).toEqual(['Primera. Segunda.']);
    await expect(editor).toHaveText('Primera. Segunda.');
    expect(problems).toEqual([]);
  });

  test('lo escrito mientras se guarda la versión no espera a otro cambio', async ({ browser }) => {
    const problems: string[] = [];
    const { page, stored } = await openNewSection(browser, 'Prueba versión lenta', problems);
    const isVersion = (r: Request) => r.method() === 'POST' && /\/versions?$/.test(r.url());
    await page.route('**/versions', async (route) => {
      if (isVersion(route.request())) await new Promise((r) => setTimeout(r, 15_000));
      await route.continue().catch(() => {});
    });
    const version = page.waitForRequest(isVersion);
    await page.keyboard.type('Primera.');
    await version;
    await page.keyboard.type(' Segunda.');
    await expect.poll(stored, { timeout: 8_000 }).toEqual(['Primera. Segunda.']);
    expect(problems).toEqual([]);
  });

  test('salir de la página enseguida no descarta lo último escrito', async ({ browser }) => {
    const problems: string[] = [];
    const { page, editor, stored } = await openNewSection(browser, 'Prueba salir enseguida', problems);
    await page.keyboard.type('Texto antes de salir');
    await page.locator('a[href="/dashboard/student/document"]').last().click();
    await expect(editor).toHaveCount(0);
    await expect.poll(stored).toEqual(['Texto antes de salir']);
    expect(problems).toEqual([]);
  });

  test('si el guardado falla avisa y, al reintentar, conserva el texto', async ({ browser }) => {
    const { page, editor, stored } = await openNewSection(browser, 'Prueba guardado fallido', []);
    let failing = true;
    await page.route('**/blocks**', (route) =>
      failing && isSave(route.request()) ? route.abort('connectionfailed') : route.continue());
    await page.keyboard.type('No debe perderse');
    const retry = page.getByRole('button', { name: 'Reintentar' });
    await expect(retry).toBeVisible();
    failing = false;
    await retry.click();
    await expect.poll(stored).toEqual(['No debe perderse']);
    await expect(editor).toHaveText('No debe perderse');
  });
});
