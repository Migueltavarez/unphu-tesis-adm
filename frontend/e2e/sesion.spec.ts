import { expect, test } from '@playwright/test';
import { dialog, signIn } from './helpers';

/** Token con forma válida pero vencido: el servidor lo rechaza. */
const EXPIRED = `x.${Buffer.from(JSON.stringify({ exp: 1 })).toString('base64url')}.x`;

test('un token vencido se renueva sin sacar a la persona', async ({ browser }) => {
  const page = await signIn(browser, 'ana', []);
  const cookies = await page.context().cookies();
  await page.context().addCookies([{ ...cookies.find((c) => c.name === 'accessToken')!, value: EXPIRED }]);

  const stream = page.waitForResponse((r) => r.url().endsWith('/notifications/stream') && r.ok());
  await page.goto('/dashboard/student/thesis');
  await expect(page.getByRole('region', { name: 'Documentos' })).toBeVisible();
  await stream;
  const renewed = (await page.context().cookies()).find((c) => c.name === 'accessToken')!.value;
  expect(renewed).not.toBe(EXPIRED);
});

test('cerrar todas las sesiones también cierra la de otro equipo', async ({ browser }) => {
  // Una cuenta que ninguna otra prueba usa: aquí se invalidan sus sesiones.
  const [here, there] = [await signIn(browser, 'luis', []), await signIn(browser, 'luis', [])];
  await here.getByRole('button', { name: 'Cerrar todas las sesiones' }).click();
  await dialog(here).getByRole('button', { name: 'Cerrar todas', exact: true }).click();
  await here.waitForURL(/\/login/);
  await there.goto('/dashboard/student');
  await there.waitForURL(/\/login/);
});
