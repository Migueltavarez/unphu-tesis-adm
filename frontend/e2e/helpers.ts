import { Browser, BrowserContext, expect, Page } from '@playwright/test';

/** Cuentas de prueba creadas por backend/prisma/seed.ts */
export const ACCOUNTS = {
  admin: ['admin@unphu.edu.do', 'Admin@UNPHU2024'],
  coordinator: ['coordinacion.tesis@unphu.edu.do', 'Coord@UNPHU2024'],
  director: ['director.academico@unphu.edu.do', 'Director@UNPHU2024'],
  advisor: ['dr.garcia@unphu.edu.do', 'Asesor@UNPHU2024'],
  registro: ['registro@unphu.edu.do', 'Registro@UNPHU2024'],
  cobros: ['cobros@unphu.edu.do', 'Cobros@UNPHU2024'],
  caja: ['caja@unphu.edu.do', 'Caja@UNPHU2024'],
  jurado: ['jurado1@unphu.edu.do', 'Jurado@UNPHU2024'],
  ana: ['ana.martinez@estudiante.unphu.edu.do', 'Estudiante@2024'],
  luis: ['luis.santos@estudiante.unphu.edu.do', 'Estudiante@2024'],
  pedro: ['pedro.diaz@estudiante.unphu.edu.do', 'Estudiante@2024'],
} as const;

export type Account = keyof typeof ACCOUNTS;

export const PDF = {
  name: 'documento.pdf',
  mimeType: 'application/pdf',
  buffer: Buffer.from('%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n'),
};

/** Anota los errores de la página y las respuestas fallidas de la API. */
export function watchErrors(page: Page, who: string, problems: string[]) {
  page.on('pageerror', (e) => problems.push(`${who}: ${e.message}`));
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`${who}: ${r.status()} ${r.request().method()} ${r.url()}`);
  });
}

/** Abre una sesión propia, con sus cookies separadas de las demás. */
export async function signIn(browser: Browser, account: Account, problems: string[]) {
  const page = await (await browser.newContext()).newPage();
  watchErrors(page, account, problems);
  const [email, password] = ACCOUNTS[account];
  await page.goto('/login');
  await page.fill('input[type=email]', email);
  await page.fill('input[type=password]', password);
  await page.click('button[type=submit]');
  await page.waitForURL(/\/dashboard\/./);
  return page;
}

const sessions: Partial<Record<Account, Awaited<ReturnType<BrowserContext['storageState']>>>> = {};

/**
 * Como signIn, pero las pruebas de un mismo proceso reutilizan la sesión: el
 * servidor admite 5 inicios por minuto y cuenta.
 */
export async function reuseSession(browser: Browser, account: Account, problems: string[]) {
  const storageState = sessions[account];
  if (!storageState) {
    const page = await signIn(browser, account, problems);
    sessions[account] = await page.context().storageState();
    return page;
  }
  const page = await (await browser.newContext({ storageState })).newPage();
  watchErrors(page, account, problems);
  return page;
}

export const dialog = (page: Page) => page.getByRole('dialog');

export async function submitDialog(page: Page, button: string) {
  await dialog(page).getByRole('button', { name: button, exact: true }).click();
  await expect(dialog(page)).toHaveCount(0);
}
