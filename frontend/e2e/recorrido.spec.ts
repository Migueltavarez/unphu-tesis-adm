import { expect, Page, test } from '@playwright/test';
import { dialog, PDF, signIn, submitDialog } from './helpers';

const STUDENT_WORK = '/dashboard/student/thesis';

/** Toma una decisión del proceso desde la tarjeta "Decisiones". */
async function decide(page: Page, url: string, label: string, reason?: string) {
  await page.goto(url);
  await page.getByRole('region', { name: 'Decisiones' }).getByRole('button', { name: label, exact: true }).click();
  if (reason) await dialog(page).locator('textarea').fill(reason);
  await submitDialog(page, 'Confirmar');
}

async function upload(page: Page, type: string) {
  await page.goto(STUDENT_WORK);
  await page.getByRole('region', { name: 'Documentos' }).getByRole('button', { name: 'Subir', exact: true }).first().click();
  await dialog(page).locator('select').selectOption(type);
  await dialog(page).locator('input[type=file]').setInputFiles(PDF);
  await submitDialog(page, 'Subir');
}

async function sendToReview(page: Page) {
  await page.getByRole('button', { name: 'Enviar a revisión' }).click();
  await submitDialog(page, 'Enviar');
}

test('una tesis va del pago a la publicación', async ({ browser }) => {
  const problems: string[] = [];
  const [student, caja, coordinator, director, advisor, jurado] = await Promise.all([
    signIn(browser, 'pedro', problems),
    signIn(browser, 'caja', problems),
    signIn(browser, 'coordinator', problems),
    signIn(browser, 'director', problems),
    signIn(browser, 'advisor', problems),
    signIn(browser, 'jurado', problems),
  ]);

  await test.step('el estudiante sube el recibo y Caja confirma el pago', async () => {
    await upload(student, 'RECEIPT');
    await caja.goto('/dashboard/caja/payments');
    await expect(caja.getByRole('region', { name: 'Documentos por revisar' }).getByRole('button').first()).toBeVisible();
    await caja.getByRole('button', { name: 'Confirmar pago recibido' }).click();
    await expect(caja.getByText('No hay pagos pendientes')).toBeVisible();
  });

  await coordinator.goto('/dashboard/coordinator/works?search=Pedro');
  const href = await coordinator.locator('tbody a').first().getAttribute('href');
  const id = href!.split('/').pop();
  const forCoordinator = `/dashboard/coordinator/works/${id}`;
  const forDirector = `/dashboard/director/works/${id}`;
  const forAdvisor = `/dashboard/advisor/works/${id}`;

  await test.step('Coordinación convoca la reunión y habilita el anteproyecto', async () => {
    await decide(coordinator, forCoordinator, 'Convocar reunión con Dirección');
    await decide(coordinator, forCoordinator, 'Habilitar anteproyecto');
  });

  await test.step('Dirección devuelve el anteproyecto y aprueba la segunda versión', async () => {
    await upload(student, 'DRAFT');
    await sendToReview(student);
    await decide(director, forDirector, 'Solicitar correcciones', 'Amplía la justificación del problema.');

    await student.goto(STUDENT_WORK);
    await student.getByRole('button', { name: 'Nueva versión' }).first().click();
    await dialog(student).locator('input[type=file]').setInputFiles(PDF);
    await dialog(student).locator('#doc-note').fill('Justificación ampliada');
    await submitDialog(student, 'Subir');
    await expect(student.getByText('Versiones anteriores (1)')).toBeVisible();
    await sendToReview(student);
    await decide(director, forDirector, 'Aprobar anteproyecto');
  });

  await test.step('Coordinación asigna asesor y el asesor inicia el trabajo', async () => {
    await coordinator.goto(forCoordinator);
    const card = coordinator.locator('#advisor');
    const garcia = await card.locator('option', { hasText: 'García' }).getAttribute('value');
    await card.locator('select').selectOption(garcia!);
    await card.getByRole('button', { name: 'Asignar' }).click();
    await expect(card.getByText('Cambiar')).toBeVisible();

    await advisor.goto(forAdvisor);
    await advisor.getByRole('button', { name: 'Iniciar trabajo' }).click();
    await expect(advisor.getByRole('button', { name: 'Marcar trabajo como completado' })).toBeVisible();
  });

  await test.step('el estudiante envía un avance y el asesor lo aprueba', async () => {
    await student.goto('/dashboard/student/advances');
    await student.getByRole('button', { name: 'Nuevo avance' }).click();
    await student.fill('input[name=title]', 'Capítulo 1');
    await student.fill('textarea[name=description]', 'Incluye el planteamiento y los objetivos del trabajo.');
    await student.locator('#advance-file').setInputFiles(PDF);
    await student.getByRole('button', { name: 'Enviar avance' }).click();
    await expect(student.locator('form')).toHaveCount(0);

    await advisor.goto(forAdvisor);
    const approved = advisor.waitForResponse((r) => r.url().includes('/advances/') && r.request().method() !== 'GET');
    await advisor.getByRole('button', { name: /Aprobar/ }).first().click();
    expect((await approved).ok()).toBe(true);
    await decide(advisor, forAdvisor, 'Marcar trabajo como completado');
  });

  await test.step('la guía pide el trabajo final y el asesor lo aprueba', async () => {
    await student.goto('/dashboard/student');
    await expect(student.getByRole('heading', { name: 'Sube tu trabajo final' })).toBeVisible();
    await upload(student, 'FINAL_WORK');

    await advisor.goto('/dashboard/advisor');
    await advisor.getByRole('region', { name: 'Documentos por revisar' }).getByRole('link').first().click();
    await advisor.getByRole('button', { name: 'Revisar' }).first().click();
    await submitDialog(advisor, 'Aprobar');
  });

  await test.step('Coordinación programa la defensa y el jurado califica', async () => {
    await coordinator.goto(forCoordinator);
    await coordinator.getByRole('button', { name: 'Programar defensa' }).last().click();
    const day = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await dialog(coordinator).locator('input[type=datetime-local]').fill(`${day}T10:00`);
    await dialog(coordinator).locator('#defense-location').fill('Aula B-204');
    await dialog(coordinator).locator('input[type=checkbox]').first().check();
    await submitDialog(coordinator, 'Guardar');

    await jurado.goto(`/dashboard/jurado/works/${id}`);
    const grades = jurado.locator('input[type=number]');
    await grades.nth(0).fill('88');
    await grades.nth(1).fill('92');
    await jurado.getByRole('button', { name: 'Registrar calificación' }).click();
    await expect(jurado.getByText('Promedio: 90.0 · Aprobado')).toBeVisible();
  });

  await test.step('el autor autoriza y Coordinación publica', async () => {
    await student.goto(STUDENT_WORK);
    await student.getByRole('button', { name: 'Autorizar publicación' }).click();
    await submitDialog(student, 'Autorizar');

    await coordinator.goto(forCoordinator);
    await coordinator.getByRole('button', { name: 'Permitir descarga pública' }).click();
    await expect(coordinator.getByText('Público', { exact: true })).toBeVisible();
    await decide(coordinator, forCoordinator, 'Publicar en el repositorio');
  });

  await test.step('cualquier persona encuentra el trabajo publicado', async () => {
    const visitor = await (await browser.newContext()).newPage();
    await visitor.goto('/repository');
    await visitor.fill('#repo-author', 'pedro');
    await visitor.getByRole('heading', { level: 2, name: /Aplicación Móvil/ }).click();
    await expect(visitor.getByRole('button', { name: /Descargar PDF/ })).toBeVisible();
    await expect(visitor.getByText('20210156')).toHaveCount(0);
  });

  expect(problems).toEqual([]);
});
