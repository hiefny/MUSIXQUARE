import { expect, test, type Page } from '@playwright/test';

const VIEWPORTS = [
  { height: 844, width: 390 },
  { height: 800, width: 1280 },
] as const;

/** The type, spacing and surface of the plain lines beside a page's title. */
function readHeroLines(page: Page) {
  return page.evaluate(() => {
    const read = (element: Element) => {
      const style = getComputedStyle(element);
      return {
        backgroundColor: style.backgroundColor,
        borderRadius: style.borderRadius,
        borderWidth: style.borderWidth,
        boxShadow: style.boxShadow,
        color: style.color,
        fontSize: style.fontSize,
        fontWeight: style.fontWeight,
        letterSpacing: style.letterSpacing,
        lineHeight: style.lineHeight,
        margin: style.margin,
        padding: style.padding,
        textWrap: style.textWrap,
      };
    };
    const list = document.querySelector<HTMLElement>('.hero > dl')!;
    const { left, width } = list.getBoundingClientRect();
    const listStyle = getComputedStyle(list);

    return {
      columns: listStyle.gridTemplateColumns.split(' ').length,
      gap: listStyle.gap,
      left,
      width,
      list: read(list),
      lines: [...list.children].map((line) => ({
        line: read(line),
        term: read(line.querySelector(':scope > dt')!),
        description: read(line.querySelector(':scope > dd')!),
      })),
    };
  });
}

test('keeps the History timeline visually consistent across compact and desktop layouts', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto('/history');
    await expect(page.locator('h1')).toContainText('From prototype');

    const contract = await page.evaluate(() => {
      const cards = [...document.querySelectorAll<HTMLElement>('.log li')];

      return {
        cardStyles: cards.map((card) => {
          const style = getComputedStyle(card);
          return {
            backgroundColor: style.backgroundColor,
            borderRadius: style.borderRadius,
            borderWidth: style.borderWidth,
            boxShadow: style.boxShadow,
          };
        }),
        horizontalOverflow:
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
        statusDecorationCount: document.querySelectorAll(
          '.section-head .phase, .phase-tag, .a-tag, .w-tag',
        ).length,
        legacyLayoutCount: document.querySelectorAll(
          '.history-card, .phase-meta, .infra-card, .ahead-item, .wall-item',
        ).length,
      };
    });

    expect(contract.horizontalOverflow).toBe(0);
    expect(contract.statusDecorationCount).toBe(0);
    expect(contract.legacyLayoutCount).toBe(0);
    expect(contract.cardStyles.length).toBeGreaterThan(20);
    expect(
      contract.cardStyles.every(
        ({ backgroundColor, borderRadius, borderWidth, boxShadow }) =>
          backgroundColor !== 'rgba(0, 0, 0, 0)' &&
          borderRadius === '20px' &&
          borderWidth === '0px' &&
          boxShadow === 'none',
      ),
    ).toBe(true);
  }

  expect(consoleErrors).toEqual([]);
});

test('draws the dates beside the History title as plain lines, like the Blog', async ({ page }) => {
  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto('/history');
    await expect(page.locator('.hero > dl')).toHaveCSS('opacity', '1');
    const history = await readHeroLines(page);
    await page.goto('/blog');
    await expect(page.locator('.hero > dl')).toHaveCSS('opacity', '1');
    const blog = await readHeroLines(page);

    const compact = viewport.width <= 720;
    expect(history.lines).toHaveLength(4);
    expect(history.columns).toBe(1);
    expect(history.gap).toBe(compact ? '24px' : '32px');
    for (const { line, term, description } of history.lines) {
      for (const surface of [history.list, line, term, description]) {
        expect(surface).toMatchObject({
          backgroundColor: 'rgba(0, 0, 0, 0)',
          borderRadius: '0px',
          borderWidth: '0px',
          boxShadow: 'none',
          padding: '0px',
        });
      }
      expect(term).toMatchObject({ fontSize: compact ? '20px' : '22px', fontWeight: '700' });
      expect(description).toMatchObject({
        fontSize: compact ? '16px' : '17px',
        margin: '6px 0px 0px',
      });
      expect({ line, term, description }).toEqual(blog.lines[0]);
    }
    expect({ ...history, lines: [] }).toEqual({ ...blog, lines: [] });
  }
});
