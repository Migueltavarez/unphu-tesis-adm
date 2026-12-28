import { readFileSync } from 'fs';
import { expect, test } from '@playwright/test';
import { signIn } from './helpers';

const PIXEL = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64',
);

test('una imagen insertada en el editor se guarda y sale en el Word', async ({ browser }) => {
  const problems: string[] = [];
  const page = await signIn(browser, 'ana', problems);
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
