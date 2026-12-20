import { test, expect, seedPantryItem } from '../fixtures.js';

/**
 * Read the computed style properties of an element.
 *
 * @param {import('@playwright/test').Locator} locator - The element
 * @returns {Promise<{opacity: string, cursor: string, transform: string, boxShadow: string, backgroundColor: string}>}
 */
function computedStyle(locator) {
  return locator.evaluate((el) => {
    const style = getComputedStyle(el);
    return {
      opacity: style.opacity,
      cursor: style.cursor,
      transform: style.transform,
      boxShadow: style.boxShadow,
      backgroundColor: style.backgroundColor,
    };
  });
}

test.describe('Disabled buttons', () => {
  test.beforeEach(async ({ signedInPage: page, api, account }) => {
    await seedPantryItem(api, account.token);
    await page.goto('/meal/new');
    await page.getByRole('button', { name: 'Add from pantry' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    // The dialog is centred and grows when the pantry list arrives, which
    // moves its buttons. Hovering before that leaves the mouse off the button.
    await expect(page.getByRole('dialog').getByRole('checkbox').first()).toBeVisible();
  });

  test('a disabled button is dimmed, shows not-allowed and ignores hover', async ({
    signedInPage: page,
  }) => {
    const addButton = page.getByRole('button', { name: 'Add to meal' });
    await expect(addButton).toBeDisabled();

    await addButton.hover({ force: true });

    // The button animates over 0.2s, so wait for the computed values to settle.
    await expect
      .poll(() => computedStyle(addButton))
      .toEqual({
        opacity: '0.55',
        cursor: 'not-allowed',
        transform: 'none',
        boxShadow: 'none',
        backgroundColor: 'rgb(102, 126, 234)',
      });
  });

  test('enabled buttons keep their look and still lift on hover', async ({
    signedInPage: page,
  }) => {
    const cancel = page.getByRole('dialog').getByRole('button', { name: 'Cancel' });
    await expect.poll(async () => (await computedStyle(cancel)).opacity).toBe('1');
    expect((await computedStyle(cancel)).cursor).toBe('pointer');

    await cancel.hover();
    await expect.poll(async () => (await computedStyle(cancel)).transform).not.toBe('none');
    await expect
      .poll(async () => (await computedStyle(cancel)).backgroundColor)
      .toBe('rgb(208, 208, 208)');

    await page.getByRole('checkbox').first().check();
    const addOne = page.getByRole('button', { name: 'Add 1 to meal' });
    await expect(addOne).toBeEnabled();
    await addOne.hover();
    await expect.poll(async () => (await computedStyle(addOne)).opacity).toBe('1');
    expect((await computedStyle(addOne)).cursor).toBe('pointer');
    await expect.poll(async () => (await computedStyle(addOne)).transform).not.toBe('none');
  });

  test('a disabled secondary button is dimmed and keeps its background on hover', async ({
    signedInPage: page,
  }) => {
    const cancel = page.getByRole('dialog').getByRole('button', { name: 'Cancel' });
    await cancel.evaluate((el) => {
      el.disabled = true;
    });
    await cancel.hover({ force: true });

    await expect
      .poll(() => computedStyle(cancel))
      .toEqual({
        opacity: '0.55',
        cursor: 'not-allowed',
        transform: 'none',
        boxShadow: 'none',
        backgroundColor: 'rgb(224, 224, 224)',
      });
  });
});
