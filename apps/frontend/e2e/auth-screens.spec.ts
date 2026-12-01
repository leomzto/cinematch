import { expect, test } from '@playwright/test';

test.describe('Telas iniciais do CineMatch', () => {
  test('navega da página inicial para login e cadastro', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.getByRole('link', { name: 'Entrar' }).first().click();
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.getByRole('heading', { name: 'Entrar no CineMatch' })).toBeVisible();

    await page.getByRole('link', { name: 'Criar conta' }).first().click();
    await expect(page).toHaveURL(/\/cadastro$/);
    await expect(page.getByRole('heading', { name: 'Criar conta no CineMatch' })).toBeVisible();
  });
});
