import { expect, test } from '@playwright/test';

const image = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/hmsAAAAASUVORK5CYII=',
  'base64',
);

test('a failed image upload can be retried', async ({ page }, testInfo) => {
  async function screenshot() {
    return {
      body: await page.getByRole('main').screenshot({ animations: 'disabled', timeout: 2000 }),
      contentType: 'image/png',
    };
  }
  await test.step('Select an image', async step => {
    await page.goto(new URL('../index.html', import.meta.url).href);
    await page.getByLabel('Choose an image').setInputFiles({
      name: 'sample.png',
      mimeType: 'image/png',
      buffer: image,
    });
    await step.attach('reprocue-step', await screenshot());
  });
  await page.getByRole('button', { name: 'Upload image' }).click();

  await test.step('ReproCue acceptance', async step => {
    const status = page.getByRole('status');
    const retry = page.getByRole('button', { name: 'Retry upload' });

    try {
      await expect(status).toHaveText('Upload failed. Try again.', { timeout: 2000 });
    } finally {
      try {
        const evidence = await screenshot();
        await testInfo.attach('reprocue-checkpoint', evidence);
        await step.attach('reprocue-step', evidence);
      } catch {
        // A screenshot is optional evidence. Preserve the original assertion result.
      }
    }
    await test.step('Retry the upload', async () => {
      await expect(retry).toBeVisible();
      await retry.click();
      await expect(status).toHaveText('Upload complete.');
    });
  });
});
