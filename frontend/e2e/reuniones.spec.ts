import { expect, test } from '@playwright/test';
import { dialog, signIn, submitDialog } from './helpers';

test('el estudiante pide una reunión según el horario y el asesor la acepta', async ({ browser }) => {
  const problems: string[] = [];
  const [student, advisor] = await Promise.all([signIn(browser, 'ana', problems), signIn(browser, 'advisor', problems)]);
  const day = new Date(Date.now() + 4 * 86_400_000).toISOString().slice(0, 10);

  await test.step('el asesor publica su horario', async () => {
    await advisor.goto('/dashboard/advisor/profile');
    await advisor.getByRole('button', { name: 'Añadir horario' }).click();
    await advisor.getByLabel('Día').selectOption({ label: 'Miércoles' });
    await advisor.getByRole('button', { name: 'Actualizar perfil' }).click();
    await advisor.waitForURL('**/dashboard/advisor');
  });

  const mine = student.getByRole('region', { name: 'Reuniones' });
  await test.step('el estudiante lo ve y pide la reunión', async () => {
    await student.goto('/dashboard/student/thesis');
    await expect(mine.getByText(/Miércoles de 2:00/)).toBeVisible();
    await mine.getByRole('button', { name: 'Pedir reunión' }).click();
    await dialog(student).locator('#meeting-date').fill(`${day}T14:30`);
    await dialog(student).locator('#meeting-agenda').fill('Dudas sobre la metodología');
    await submitDialog(student, 'Enviar solicitud');
    await expect(mine.getByText('Por responder')).toBeVisible();
  });

  await test.step('el asesor la acepta desde el trabajo', async () => {
    await advisor.goto('/dashboard/advisor/works');
    await advisor.getByRole('link', { name: /Fraude Bancario/ }).first().click();
    const his = advisor.getByRole('region', { name: 'Reuniones' });
    await his.getByRole('button', { name: 'Aceptar', exact: true }).click();
    await dialog(advisor).locator('#meeting-place').fill('Oficina 4');
    await submitDialog(advisor, 'Aceptar');
    await expect(his.getByText('Confirmada')).toBeVisible();
  });

  await student.reload();
  await expect(mine.getByText('Confirmada')).toBeVisible();
  await expect(mine.getByText('Oficina 4')).toBeVisible();
  await student.goto('/dashboard/student');
  await expect(student.getByRole('region', { name: 'Próximas fechas' }).getByText('Oficina 4')).toBeVisible();
  expect(problems).toEqual([]);
});
