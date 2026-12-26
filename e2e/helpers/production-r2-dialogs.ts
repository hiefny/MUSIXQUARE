import { expect, type Page } from '@playwright/test';

/**
 * Fresh production contexts get the large-room consent dialog when their first
 * files use R2. Since App 9.0.852 the keep-open guidance opens only when YouTube
 * first appears, so local files bring no second dialog. Identify the consent
 * before acting, and never click through what follows it: the shared overlay
 * stays open when the dialog queue moves on, for example to an unexpected
 * production error.
 */
export async function acceptLargeRoomUploadConsent(page: Page, timeout = 10_000): Promise<void> {
  const dialog = page.locator('#dialog-overlay');
  const title = dialog.locator('#dialog-title');
  const message = dialog.locator('#dialog-message');
  const primary = dialog.locator('#btn-dialog-ok');

  await expect(dialog).toHaveClass(/\bshow\b/u, { timeout });
  await expect(title).toHaveText('File sharing in a large room', { timeout });
  await expect(message).toContainText('sent through an internet server', { timeout });
  await expect(message).toContainText(/(^|\D)8(\D|$)/u, { timeout });
  await expect(primary).toHaveText('Continue', { timeout });
  console.log(`[production-live] large-room consent: ${await message.innerText()}`);
  await primary.click();

  await expect(dialog).not.toHaveClass(/\bshow\b/u, { timeout });
}
