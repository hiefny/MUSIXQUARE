import { expect, test } from '@playwright/test';
import { readInkBox, snapToDevicePixels } from './helpers/ink.ts';

const VIEWPORTS = [
  { height: 800, width: 360 },
  { height: 844, width: 390 },
  { height: 390, width: 844 },
  { height: 900, width: 719 },
  { height: 900, width: 720 },
  { height: 1024, width: 768 },
  { height: 900, width: 899 },
  { height: 900, width: 900 },
  { height: 768, width: 1024 },
  { height: 800, width: 1280 },
  { height: 900, width: 1600 },
] as const;

test('keeps the Design System rail and examples coherent at every layout size', async ({
  page,
}) => {
  const consoleErrors: string[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error') consoleErrors.push(message.text());
  });
  await page.emulateMedia({ reducedMotion: 'reduce' });

  for (const viewport of VIEWPORTS) {
    await page.setViewportSize(viewport);
    await page.goto('/designsystem');
    await expect(page.locator('h1')).toHaveText(/Design\s*language\./u);
    const rails = await page.evaluate(() => {
      const hero = document.querySelector<HTMLElement>('.hero')!;
      const heroRect = hero.getBoundingClientRect();
      const heroStyle = getComputedStyle(hero);
      const logoRect = hero.querySelector('.logo')!.getBoundingClientRect();
      return {
        footer: document.querySelector('footer')!.getBoundingClientRect().width,
        hero: heroRect.width,
        heroContentLeft: heroRect.left + Number.parseFloat(heroStyle.paddingLeft),
        heroContentRight: heroRect.right - Number.parseFloat(heroStyle.paddingRight),
        logoLeft: logoRect.left,
        logoRight: logoRect.right,
        page: document.querySelector('.page')!.getBoundingClientRect().width,
      };
    });
    expect(Math.abs(rails.hero - rails.footer)).toBeLessThan(1);
    expect(Math.abs(rails.hero - rails.page)).toBeLessThan(1);
    expect(rails.logoLeft).toBeGreaterThanOrEqual(rails.heroContentLeft - 1);
    expect(rails.logoRight).toBeLessThanOrEqual(rails.heroContentRight + 1);

    await page.locator('#foundations').scrollIntoViewIfNeeded();
    const foundations = await page.evaluate(() => {
      const section = document.querySelector<HTMLElement>('#foundations')!;
      const stack = section.querySelector<HTMLElement>('.theme-palette-stack')!;
      const boards = [...section.querySelectorAll<HTMLElement>('.theme-palette')];
      const bands = [...section.querySelectorAll<HTMLElement>('.palette-band')];
      const sectionRect = section.getBoundingClientRect();
      const stackRect = stack.getBoundingClientRect();
      const stackStyle = getComputedStyle(stack);
      const darkPalette = section.querySelector<HTMLElement>('[data-palette="dark"]')!;
      const darkContext = darkPalette.querySelector<HTMLElement>('.palette-context')!;
      const darkSpectrum = darkPalette.querySelector<HTMLElement>('.palette-spectrum')!;
      const darkContextStyle = getComputedStyle(darkContext);

      return {
        bandRects: bands.map((band) => {
          const rect = band.getBoundingClientRect();
          const token = band.querySelector('strong')!.getBoundingClientRect();
          const hex = band.querySelector('code')!.getBoundingClientRect();
          const board = band.closest<HTMLElement>('.theme-palette')!;
          return {
            contextHeight: board.querySelector('.palette-context')!.getBoundingClientRect().height,
            flexDirection: getComputedStyle(band).flexDirection,
            height: rect.height,
            hexTop: hex.top,
            spectrumWidth: band.closest('.palette-spectrum')!.getBoundingClientRect().width,
            tokenBottom: token.bottom,
            width: rect.width,
          };
        }),
        boardAlignment: boards.map((board) => {
          const boardRect = board.getBoundingClientRect();
          const contextRect = board.querySelector('.palette-context')!.getBoundingClientRect();
          const spectrumRect = board.querySelector('.palette-spectrum')!.getBoundingClientRect();
          return {
            context:
              Math.abs(contextRect.left - boardRect.left) < 1 &&
              Math.abs(contextRect.right - boardRect.right) < 1,
            spectrum:
              Math.abs(spectrumRect.left - boardRect.left) < 1 &&
              Math.abs(spectrumRect.right - boardRect.right) < 1,
          };
        }),
        boardBandOrders: boards.map((board) =>
          [...board.querySelectorAll<HTMLElement>('.palette-band')].map(
            (band) => band.dataset.token,
          ),
        ),
        boardRects: boards.map((board) => {
          const rect = board.getBoundingClientRect();
          return {
            bottom: rect.bottom,
            left: rect.left,
            palette: board.dataset.palette,
            right: rect.right,
            top: rect.top,
            width: rect.width,
          };
        }),
        boardRadii: boards.map((board) => getComputedStyle(board).borderRadius),
        boardTitlesInsideContext: boards.every(
          (board) => board.querySelector('.palette-context > .theme-palette-title') !== null,
        ),
        boardTitles: boards.map((board) => ({
          level: board.querySelector('.theme-palette-title')?.tagName,
          palette: board.dataset.palette,
          text: board.querySelector('.theme-palette-title')?.textContent?.trim(),
        })),
        boardTokens: boards.map((board) => board.querySelectorAll('[data-token]').length),
        boardWidths: boards.map((board) => board.getBoundingClientRect().width),
        darkContextStroke: {
          borderBottomWidth: darkContextStyle.borderBottomWidth,
          borderTopWidth: darkContextStyle.borderTopWidth,
          bottomGap:
            darkSpectrum.getBoundingClientRect().top - darkContext.getBoundingClientRect().bottom,
          boxShadow: darkContextStyle.boxShadow,
        },
        directChildCount: stack.children.length,
        legacyVisualCount: section.querySelectorAll(
          '.palette-family-stack, .palette-mode-group, .palette-mode-title, .semantic-palette, .semantic-spectrum, .semantic-band, .semantic-fill-block',
        ).length,
        sectionRect: { left: sectionRect.left, right: sectionRect.right, width: sectionRect.width },
        stack: {
          backgroundColor: stackStyle.backgroundColor,
          borderRadius: stackStyle.borderRadius,
          left: stackRect.left,
          padding: [
            stackStyle.paddingTop,
            stackStyle.paddingRight,
            stackStyle.paddingBottom,
            stackStyle.paddingLeft,
          ],
          right: stackRect.right,
          rowGap: stackStyle.rowGap,
          width: stackRect.width,
        },
        textHierarchyCount: section.querySelectorAll('.palette-text').length,
      };
    });

    expect(foundations.boardTitles).toEqual([
      { level: 'H3', palette: 'dark', text: 'Dark' },
      { level: 'H3', palette: 'light', text: 'Light' },
      { level: 'H3', palette: 'contrast-dark', text: 'High contrast' },
      { level: 'H3', palette: 'contrast-light', text: 'High contrast' },
    ]);
    expect(foundations.boardBandOrders).toEqual(
      Array.from({ length: 4 }, () => [
        '--primary',
        '--surface-1',
        '--surface-2',
        '--surface-3',
        '--divider',
      ]),
    );
    expect(foundations.directChildCount).toBe(4);
    expect(foundations.legacyVisualCount).toBe(0);
    expect(foundations.stack.backgroundColor).toBe('rgb(26, 26, 26)');
    expect(foundations.stack.borderRadius).toBe('0px');
    expect(foundations.stack.padding).toEqual(['0px', '0px', '0px', '0px']);
    expect(foundations.stack.rowGap).toBe('0px');
    expect(Math.abs(foundations.stack.left - foundations.sectionRect.left)).toBeLessThan(1);
    expect(Math.abs(foundations.stack.right - foundations.sectionRect.right)).toBeLessThan(1);
    expect(Math.abs(foundations.stack.width - foundations.sectionRect.width)).toBeLessThan(1);
    expect(foundations.boardWidths).toHaveLength(4);
    expect(foundations.boardTitlesInsideContext).toBe(true);
    expect(
      foundations.boardWidths.every((width) => Math.abs(width - foundations.stack.width / 2) < 1),
    ).toBe(true);
    expect(foundations.boardAlignment.every(({ context, spectrum }) => context && spectrum)).toBe(
      true,
    );
    const dark = foundations.boardRects.find(({ palette }) => palette === 'dark')!;
    const light = foundations.boardRects.find(({ palette }) => palette === 'light')!;
    const contrastDark = foundations.boardRects.find(({ palette }) => palette === 'contrast-dark')!;
    const contrastLight = foundations.boardRects.find(
      ({ palette }) => palette === 'contrast-light',
    )!;
    expect(Math.abs(dark.left - foundations.stack.left)).toBeLessThan(1);
    expect(Math.abs(light.left - foundations.stack.left)).toBeLessThan(1);
    expect(Math.abs(contrastDark.right - foundations.stack.right)).toBeLessThan(1);
    expect(Math.abs(contrastLight.right - foundations.stack.right)).toBeLessThan(1);
    expect(Math.abs(dark.right - contrastDark.left)).toBeLessThan(1);
    expect(Math.abs(light.right - contrastLight.left)).toBeLessThan(1);
    expect(Math.abs(dark.top - contrastDark.top)).toBeLessThan(1);
    expect(Math.abs(light.top - contrastLight.top)).toBeLessThan(1);
    expect(Math.abs(dark.bottom - light.top)).toBeLessThan(1);
    expect(Math.abs(contrastDark.bottom - contrastLight.top)).toBeLessThan(1);
    expect(foundations.darkContextStroke.borderTopWidth).toBe('0px');
    expect(foundations.darkContextStroke.borderBottomWidth).toBe('0px');
    expect(Math.abs(foundations.darkContextStroke.bottomGap)).toBeLessThan(1);
    expect(foundations.darkContextStroke.boxShadow).toContain('rgb(38, 38, 38)');
    expect(foundations.darkContextStroke.boxShadow.match(/inset/gu)).toHaveLength(2);
    expect(foundations.darkContextStroke.boxShadow).toMatch(/1px 0px 0px 0px inset/u);
    expect(foundations.darkContextStroke.boxShadow).not.toMatch(/-1px 0px 0px 0px inset/u);
    expect(foundations.darkContextStroke.boxShadow).toMatch(/0px 1px 0px 0px inset/u);
    expect(foundations.darkContextStroke.boxShadow).not.toMatch(/0px -1px 0px 0px inset/u);
    expect(foundations.boardRadii).toEqual(['0px', '0px', '0px', '0px']);
    expect(foundations.boardTokens).toEqual([9, 9, 9, 9]);
    expect(foundations.textHierarchyCount).toBe(12);
    expect(foundations.bandRects).toHaveLength(20);
    expect(
      foundations.bandRects.every(
        ({ contextHeight, height, spectrumWidth, width }) =>
          Math.abs(width - spectrumWidth) < 1 &&
          Math.abs(height - 72) < 1 &&
          height < contextHeight,
      ),
    ).toBe(true);
    expect(foundations.bandRects.every(({ flexDirection }) => flexDirection === 'column')).toBe(
      true,
    );
    expect(foundations.bandRects.every(({ hexTop, tokenBottom }) => tokenBottom < hexTop)).toBe(
      true,
    );
    expect(
      await page
        .locator('#foundations')
        .evaluate((section) =>
          ['Default theme', 'Light theme', 'Increased contrast', 'Reserved semantic fills'].every(
            (copy) => !section.textContent?.includes(copy),
          ),
        ),
    ).toBe(true);

    await page.locator('#components').scrollIntoViewIfNeeded();
    const components = await page.evaluate(() => {
      const playback = document.querySelector<HTMLElement>('.playback-comp')!;
      const selection = document.querySelector<HTMLElement>('.selection-comp')!;
      const ranges = document.querySelector<HTMLElement>('.ranges-comp')!;
      const playlist = document.querySelector<HTMLElement>('.playlist-comp')!;
      const devices = document.querySelector<HTMLElement>('.device-comp')!;
      const messaging = document.querySelector<HTMLElement>('.messaging-comp')!;
      const interfaceSample = document.querySelector<HTMLElement>('.interface-comp')!;
      const loadingSample = document.querySelector<HTMLElement>('.loading-comp')!;
      const feedback = document.querySelector<HTMLElement>('.feedback-comp')!;
      const navigation = document.querySelector<HTMLElement>('.nav-comp')!;
      const componentGrid = document.querySelector<HTMLElement>('.component-grid')!;
      const toast = feedback.querySelector<HTMLElement>('.toast')!;
      const dialog = feedback.querySelector<HTMLElement>('.dialog')!;
      const expand = document.querySelector<HTMLButtonElement>(
        '#components .playlist-entry-sample:nth-child(3) .expand-toggle',
      )!;
      const expandRect = expand.getBoundingClientRect();
      const expandSvg = expand.querySelector('svg')!;
      const expandSvgRect = expandSvg.getBoundingClientRect();
      const remove = expand.nextElementSibling;
      const wrappers = [...document.querySelectorAll<HTMLElement>('#components .comp')];
      const iconSamples = [...document.querySelectorAll<HTMLElement>('.icon-grid .icon-sample')];
      const iconTiles = [...document.querySelectorAll<HTMLElement>('.icon-grid .ic')];
      const tokenReference = document.querySelector<HTMLElement>('.token-reference')!;
      const playbackRect = playback.getBoundingClientRect();
      const selectionRect = selection.getBoundingClientRect();
      const rangesRect = ranges.getBoundingClientRect();
      const playlistRect = playlist.getBoundingClientRect();
      const devicesRect = devices.getBoundingClientRect();
      const messagingRect = messaging.getBoundingClientRect();
      const interfaceRect = interfaceSample.getBoundingClientRect();
      const loadingRect = loadingSample.getBoundingClientRect();
      const feedbackRect = feedback.getBoundingClientRect();
      const navigationRect = navigation.getBoundingClientRect();
      const toastRect = toast.getBoundingClientRect();
      const dialogRect = dialog.getBoundingClientRect();
      const rangeProgressPropertyRule = [...document.styleSheets]
        .flatMap((stylesheet) => {
          try {
            return [...stylesheet.cssRules];
          } catch {
            return [];
          }
        })
        .find((rule) => rule.cssText.startsWith('@property --range-progress'));
      const rangeProgressProbe = document.createElement('div');
      const rangeProgressProbeChild = document.createElement('span');
      rangeProgressProbe.style.setProperty('--range-progress', '38%');
      rangeProgressProbe.append(rangeProgressProbeChild);
      document.body.append(rangeProgressProbe);
      const inheritedRangeProgress = getComputedStyle(rangeProgressProbeChild)
        .getPropertyValue('--range-progress')
        .trim();
      rangeProgressProbe.remove();

      return {
        dialogRadii: [...document.querySelectorAll<HTMLElement>('.dialog-actions > button')].map(
          (button) => getComputedStyle(button).borderRadius,
        ),
        horizontalOverflow:
          document.documentElement.scrollWidth - document.documentElement.clientWidth,
        iconSamplesTransparent: iconSamples.every(
          (sample) => getComputedStyle(sample).backgroundColor === 'rgba(0, 0, 0, 0)',
        ),
        iconTilesTransparent: iconTiles.every(
          (tile) => getComputedStyle(tile).backgroundColor === 'rgba(0, 0, 0, 0)',
        ),
        componentDividers: {
          horizontal: [...document.querySelectorAll<HTMLElement>('.component-row-divider')].map(
            (divider) => {
              const rect = divider.getBoundingClientRect();
              return {
                backgroundColor: getComputedStyle(divider).backgroundColor,
                height: rect.height,
                width: rect.width,
              };
            },
          ),
          gridWidth: componentGrid.getBoundingClientRect().width,
          selectionBorder: {
            color: getComputedStyle(selection).borderTopColor,
            width: getComputedStyle(selection).borderTopWidth,
          },
          stackedBorders: [ranges, devices, interfaceSample, navigation].map((region) => ({
            color: getComputedStyle(region).borderTopColor,
            width: getComputedStyle(region).borderTopWidth,
          })),
          vertical: [
            getComputedStyle(
              document.querySelector<HTMLElement>('.component-control-stack')!,
              '::after',
            ),
            getComputedStyle(playlist, '::after'),
            getComputedStyle(messaging, '::after'),
            getComputedStyle(navigation, '::before'),
          ].map((style) => ({
            backgroundColor: style.backgroundColor,
            content: style.content,
            width: style.width,
          })),
        },
        rangeControls: {
          count: document.querySelectorAll('.design-range').length,
          eqCount: document.querySelectorAll('.design-range-eq').length,
          eqHeight: document
            .querySelector<HTMLElement>('.range-eq-container')!
            .getBoundingClientRect().height,
          allVisible: [...document.querySelectorAll<HTMLElement>('.design-range')].every(
            (range) => {
              const rect = range.getBoundingClientRect();
              return rect.width > 0 && rect.height > 0;
            },
          ),
          effectWidth: document
            .querySelector<HTMLElement>('.range-effect-demo')!
            .getBoundingClientRect().width,
          volumeProgress: getComputedStyle(
            document.querySelector<HTMLElement>('.design-range-volume')!,
          )
            .getPropertyValue('--range-progress')
            .trim(),
          volumeSliderWidth: document
            .querySelector<HTMLElement>('.design-range-volume')!
            .getBoundingClientRect().width,
          volumeSpecimenWidth: document
            .querySelector<HTMLElement>('.range-volume-demo')!
            .getBoundingClientRect().width,
          inheritedProgress: inheritedRangeProgress,
          propertyRule: rangeProgressPropertyRule?.cssText ?? '',
        },
        interfacePatterns: {
          tabCount: document.querySelectorAll('.settings-subtab-sample .subtab-pill').length,
          // The composer and the search box sit in the Input fields card.
          composerWidth: document
            .querySelector<HTMLElement>(
              '.input-comp .chat-input-wrapper:not(.sync-manual-input-wrapper)',
            )!
            .getBoundingClientRect().width,
          searchWidth: document
            .querySelector<HTMLElement>('.input-comp .yt-search-input-wrapper')!
            .getBoundingClientRect().width,
          spinnerSize: document
            .querySelector<HTMLElement>('.material-elastic-spinner--large')!
            .getBoundingClientRect().width,
          spinnerBackground: getComputedStyle(
            document.querySelector<HTMLElement>('.large-spinner-stage')!,
          ).backgroundColor,
          headerHeight: document
            .querySelector<HTMLElement>('.app-loading-header-demo')!
            .getBoundingClientRect().height,
          headerLogo: (() => {
            const logo = document.querySelector<HTMLElement>('.app-loading-header-logo')!;
            const rect = logo.getBoundingClientRect();
            const style = getComputedStyle(logo);
            return {
              height: rect.height,
              width: rect.width,
              // Layout position in the header, unaffected by the rail cycle's transform.
              bodyTop: logo.offsetTop,
              maskPosition: style.maskPosition,
              maskSize: style.maskSize,
            };
          })(),
          headerBadge: (() => {
            const badge = document.querySelector<HTMLElement>('.app-loading-header-badge')!;
            const style = getComputedStyle(badge);
            return {
              fontSize: style.fontSize,
              fontWeight: style.fontWeight,
              lineHeight: style.lineHeight,
              padding: style.padding,
            };
          })(),
          headerBadgeHasDot: !!document.querySelector('.app-loading-header-badge i'),
          headerProgress: !!document.querySelector('.app-loading-header-progress'),
        },
        playlistRemoval: {
          actionCount: document.querySelectorAll('.playlist-selection-bar button').length,
          labels: Array.from(
            document.querySelectorAll('.playlist-selection-bar button'),
            (button) => button.getAttribute('aria-label'),
          ),
          sizes: Array.from(
            document.querySelectorAll<HTMLElement>('.playlist-selection-bar button'),
            (button) => {
              const rect = button.getBoundingClientRect();
              return { width: rect.width, height: rect.height };
            },
          ),
          selectedState: (() => {
            const selected = document.querySelector<HTMLElement>(
              '.playlist-select[aria-pressed="true"]',
            );
            const blocks = [
              ...document.querySelectorAll<HTMLElement>(
                '.playlist-entry-sample.is-removal-selected',
              ),
            ].map((entry) => {
              const fill = getComputedStyle(entry, '::before');
              return { radius: fill.borderRadius, top: fill.top };
            });
            return {
              selected: !!selected,
              shadow: selected ? getComputedStyle(selected).boxShadow : '',
              blocks,
            };
          })(),
        },
        expandedLists: {
          deviceCount: document.querySelectorAll('.device-subrow-sample').length,
          deviceVisible: [...document.querySelectorAll<HTMLElement>('.device-subrow-sample')].every(
            (row) => row.getBoundingClientRect().height > 0,
          ),
          playlistCount: document.querySelectorAll('.sub-track-item').length,
          playlistVisible: [...document.querySelectorAll<HTMLElement>('.sub-track-item')].every(
            (row) => row.getBoundingClientRect().height > 0,
          ),
        },
        playlistHeaderActions: [
          ...document.querySelectorAll<HTMLButtonElement>('.tab-action-btn-sample'),
        ].map((button) => button.getAttribute('aria-label')),
        playlistHeaderOwner: {
          label: document
            .querySelector('.playlist-comp > .playlist-area-header .lbl')
            ?.textContent?.trim(),
          playbackCount: document.querySelectorAll('.playback-comp .tab-action-btn-sample').length,
          playlistCount: document.querySelectorAll('.playlist-comp .tab-action-btn-sample').length,
        },
        playlistSourceIcons: [
          ...document.querySelectorAll<SVGElement>('.playlist-item .playlist-source'),
        ].map((icon) => {
          const rect = icon.getBoundingClientRect();
          const name = icon.closest<HTMLElement>('.playlist-name')!;
          const bounds = name.getBoundingClientRect();
          const label = icon.nextElementSibling!.getBoundingClientRect();
          const rtl = getComputedStyle(name).direction === 'rtl';
          const path = icon.querySelector('path')!.getBoundingClientRect();
          return {
            artwork: [path.width, path.height],
            leftInset: path.left - rect.left,
            fill: getComputedStyle(icon).fill,
            gap: getComputedStyle(name).gap,
            titleInset: rtl ? bounds.right - label.right : label.left - bounds.left,
            transform: getComputedStyle(icon).transform,
            visualGap: rtl ? rect.left - label.right : label.left - rect.right,
            width: rect.width,
          };
        }),
        volumeCycle: {
          mutedMarks: document.querySelectorAll('.volume-cycle-demo .volume-muted-mark').length,
          waves: document.querySelectorAll('.volume-cycle-demo .volume-wave').length,
        },
        deviceActions: [...document.querySelectorAll<HTMLElement>('.device-row-sample button')].map(
          (button) => {
            const rect = button.getBoundingClientRect();
            return { height: rect.height, width: rect.width };
          },
        ),
        administratorGrants: [
          ...document.querySelectorAll<HTMLButtonElement>(
            '.device-row-sample .d-op-btn.administrator-state-button.grant',
          ),
        ].map((button) => ({
          label: button.getAttribute('aria-label'),
          member: button
            .closest('.device-row-sample')
            ?.querySelector('.d-order')
            ?.textContent?.trim(),
          path: button
            .querySelector('path')
            ?.getAttribute('d')
            ?.replace(/[\s,]+/gu, '')
            .toLowerCase(),
          state: button.dataset.administratorState,
        })),
        physicalDeviceActions: [
          ...document.querySelectorAll<HTMLButtonElement>('.btn-kick-physical-device'),
        ].map((button) => {
          const rect = button.getBoundingClientRect();
          return {
            height: rect.height,
            label: button.getAttribute('aria-label'),
            width: rect.width,
          };
        }),
        motionRecipes: {
          borderless: [...document.querySelectorAll<HTMLElement>('.motion-card')].every(
            (card) => getComputedStyle(card).borderWidth === '0px',
          ),
          noteMaxWidth: getComputedStyle(document.querySelector<HTMLElement>('.motion-note')!)
            .maxWidth,
        },
        chatContained: [...document.querySelectorAll<HTMLElement>('.chat-demo-stage .chat-bubble')]
          .map((bubble) => bubble.getBoundingClientRect())
          .every(
            (bubble) => bubble.left >= messagingRect.left && bubble.right <= messagingRect.right,
          ),
        groupedOutgoingRows: document.querySelectorAll('.chat-group.mine:not(.whisper) > .chat-row')
          .length,
        playlistExpand: {
          action: expand.dataset.action,
          ariaExpanded: expand.getAttribute('aria-expanded'),
          ariaLabel: expand.getAttribute('aria-label'),
          beforeCheck: remove?.classList.contains('playlist-select') ?? false,
          height: expandRect.height,
          svgHeight: expandSvgRect.height,
          svgWidth: expandSvgRect.width,
          width: expandRect.width,
        },
        feedback: {
          bottom: feedbackRect.bottom,
          top: feedbackRect.top,
          width: feedbackRect.width,
        },
        navigation: { top: navigationRect.top, width: navigationRect.width },
        messaging: {
          bottom: messagingRect.bottom,
          top: messagingRect.top,
          width: messagingRect.width,
        },
        interfaceSample: {
          bottom: interfaceRect.bottom,
          left: interfaceRect.left,
          top: interfaceRect.top,
          width: interfaceRect.width,
        },
        loadingSample: {
          bottom: loadingRect.bottom,
          left: loadingRect.left,
          top: loadingRect.top,
          width: loadingRect.width,
        },
        playback: { bottom: playbackRect.bottom, top: playbackRect.top, width: playbackRect.width },
        selection: {
          bottom: selectionRect.bottom,
          top: selectionRect.top,
          width: selectionRect.width,
        },
        ranges: { top: rangesRect.top, width: rangesRect.width },
        playlist: {
          bottom: playlistRect.bottom,
          top: playlistRect.top,
          width: playlistRect.width,
        },
        devices: { top: devicesRect.top, width: devicesRect.width },
        toastBeforeDialog: toastRect.bottom < dialogRect.top,
        tokenOverflow: tokenReference.scrollWidth - tokenReference.clientWidth,
        wrappersFlat: wrappers.every((wrapper) => {
          const style = getComputedStyle(wrapper);
          return (
            style.backgroundColor === 'rgba(0, 0, 0, 0)' &&
            style.borderRadius === '0px' &&
            style.boxShadow === 'none'
          );
        }),
      };
    });

    expect(components.horizontalOverflow).toBe(0);
    expect(components.tokenOverflow).toBe(0);
    expect(components.wrappersFlat).toBe(true);
    expect(components.iconSamplesTransparent).toBe(true);
    expect(components.iconTilesTransparent).toBe(true);
    // The Input fields card takes its own row, and the loading states join
    // the settings tabs beside the chat surfaces (owner decision 2026-11-03).
    expect(components.componentDividers.horizontal).toHaveLength(4);
    expect(
      components.componentDividers.horizontal.every(
        ({ backgroundColor, height, width }) =>
          backgroundColor === 'rgb(38, 38, 38)' &&
          height === 1 &&
          Math.abs(width - components.componentDividers.gridWidth) < 1,
      ),
    ).toBe(true);
    expect(components.componentDividers.selectionBorder).toEqual({
      color: 'rgb(38, 38, 38)',
      width: '1px',
    });
    expect(components.rangeControls).toEqual(
      expect.objectContaining({
        allVisible: true,
        count: 8,
        eqCount: 5,
        eqHeight: 160,
        inheritedProgress: '38%',
        propertyRule: expect.stringMatching(/inherits:\s*true/iu),
        volumeProgress: '0%',
      }),
    );
    expect(components.rangeControls.volumeSpecimenWidth).toBeLessThanOrEqual(141);
    expect(components.rangeControls.volumeSliderWidth).toBeLessThan(
      components.rangeControls.volumeSpecimenWidth,
    );
    expect(components.rangeControls.effectWidth).toBeGreaterThan(
      components.rangeControls.volumeSpecimenWidth,
    );
    expect(components.interfacePatterns.tabCount).toBe(4);
    expect(components.interfacePatterns.composerWidth).toBeGreaterThan(0);
    expect(components.interfacePatterns.searchWidth).toBeGreaterThan(0);
    expect(components.interfacePatterns.spinnerSize).toBe(36);
    expect(components.interfacePatterns.spinnerBackground).toBe('rgb(32, 32, 32)');
    expect(components.interfacePatterns.headerHeight).toBe(60);
    // The app header's 214:24 logo lets the Q's tail hang below its 16px box. A
    // mask cannot draw outside its box, so the demo's box holds the editorial
    // mask's whole 214:26 canvas, tail included, and gives the extra 1.333px back
    // with a negative margin: the letter body keeps the app's centred top.
    expect(components.interfacePatterns.headerLogo.height).toBeCloseTo(17.333, 1);
    expect(components.interfacePatterns.headerLogo.width).toBeCloseTo(142.667, 1);
    expect(components.interfacePatterns.headerLogo.bodyTop).toBe(22);
    expect(components.interfacePatterns.headerLogo.maskPosition).toBe('0% 0%');
    expect(components.interfacePatterns.headerLogo.maskSize).toBe('100% 100%');
    expect(components.interfacePatterns.headerBadge).toEqual({
      fontSize: '11px',
      fontWeight: '600',
      lineHeight: 'normal',
      padding: '6px 14px',
    });
    expect(components.interfacePatterns.headerBadgeHasDot).toBe(false);
    expect(components.interfacePatterns.headerProgress).toBe(true);
    expect(components.playlistHeaderActions).toEqual([
      'Repeat current track',
      'Shuffle',
      'Add media',
    ]);
    expect(components.playlistHeaderOwner).toEqual({
      label: 'Playlist area',
      playbackCount: 0,
      playlistCount: 3,
    });
    expect(components.playlistSourceIcons.map((icon) => icon.gap)).toEqual([
      '12px',
      '12px',
      '12px',
    ]);
    expect(components.playlistSourceIcons.map((icon) => icon.titleInset)).toEqual([24, 24, 24]);
    expect(components.playlistSourceIcons.map((icon) => icon.fill)).toEqual([
      'rgb(255, 255, 255)',
      'rgb(59, 130, 246)',
      'rgb(255, 255, 255)',
    ]);
    for (const icon of components.playlistSourceIcons) {
      expect(icon.transform).toBe('none');
      expect(icon.width).toBe(16);
      expect(icon.visualGap).toBe(12);
    }
    expect(components.playlistSourceIcons[0]?.artwork[0]).toBeCloseTo(10.4, 1);
    expect(components.playlistSourceIcons[0]?.artwork[1]).toBeCloseTo(14.4, 1);
    expect(components.playlistSourceIcons[2]?.artwork).toEqual([15, 14]);
    expect(components.playlistSourceIcons[2]?.leftInset).toBe(1);
    expect(components.volumeCycle).toEqual({ mutedMarks: 1, waves: 2 });
    expect(components.playlistRemoval).toEqual({
      actionCount: 2,
      labels: ['Delete', 'Cancel'],
      sizes: [
        { width: 56, height: 56 },
        { width: 56, height: 56 },
      ],
      selectedState: {
        selected: true,
        shadow: 'none',
        blocks: [
          { radius: '28px 28px 0px 0px', top: '0px' },
          { radius: '0px 0px 28px 28px', top: '-8px' },
        ],
      },
    });
    expect(components.expandedLists).toEqual({
      deviceCount: 4,
      deviceVisible: true,
      playlistCount: 4,
      playlistVisible: true,
    });
    expect(components.deviceActions).toEqual([
      { height: 32, width: 32 },
      { height: 28, width: 28 },
      { height: 32, width: 32 },
      { height: 32, width: 32 },
      { height: 28, width: 28 },
    ]);
    expect(components.administratorGrants).toEqual(
      [
        ['#2', 'julesk'],
        ['#3', 'noa_home'],
      ].map(([member, name]) => ({
        label: `Grant administrator permissions to ${name}`,
        member,
        path: 'm51635l5.55l124l3.56l215l-211h5zm12h12v2h6z',
        state: 'inactive',
      })),
    );
    expect(components.physicalDeviceActions).toEqual([
      { height: 28, label: 'Kick macOS device (A1B2)', width: 28 },
      { height: 28, label: 'Kick Windows device (C3D4)', width: 28 },
      { height: 28, label: 'Kick iOS device (E5F6)', width: 28 },
      { height: 28, label: 'Kick Android device (G7H8)', width: 28 },
    ]);
    const primaryColor = await page.evaluate(() => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--primary)';
      document.body.appendChild(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    });
    for (const selector of [
      '.device-row-sample .device-expand-toggle',
      '.device-row-sample .d-op-btn.administrator-state-button.grant',
    ]) {
      const button = page.locator(selector).first();
      await button.hover();
      await expect
        .poll(() =>
          button.evaluate((element) => {
            const style = getComputedStyle(element);
            return { background: style.backgroundColor, color: style.color };
          }),
        )
        .toEqual({ background: 'rgba(0, 0, 0, 0)', color: primaryColor });
    }
    await page.mouse.move(0, 0);
    expect(components.motionRecipes).toEqual({ borderless: true, noteMaxWidth: 'none' });
    expect(components.chatContained).toBe(true);
    expect(components.groupedOutgoingRows).toBe(2);
    expect(components.playlistExpand).toEqual({
      action: 'expand',
      ariaExpanded: 'true',
      ariaLabel: 'Tracks in Well-Tempered Clavier Book I',
      beforeCheck: true,
      height: 44,
      svgHeight: 22,
      svgWidth: 22,
      width: 44,
    });
    expect(components.dialogRadii).toEqual(['999px', '999px']);
    expect(components.toastBeforeDialog).toBe(true);
    // The Input fields card (owner decision 2026-11-03): the app's one field
    // family, drawn by the page's mirror of css/style.css.
    await page.locator('.input-comp').scrollIntoViewIfNeeded();
    const inputFields = await page.evaluate(() => {
      const card = document.querySelector<HTMLElement>('.input-comp')!;
      const frame = (title: string): HTMLElement =>
        [...card.querySelectorAll<HTMLElement>('.input-specimen')].find(
          (candidate) => candidate.querySelector('.block-title')?.textContent?.trim() === title,
        )!;
      const rect = (element: Element): DOMRect => element.getBoundingClientRect();
      const line = (field: Element, below: Element) => {
        const style = getComputedStyle(below);
        return {
          color: style.color,
          fontSize: style.fontSize,
          fontWeight: style.fontWeight,
          gap: Math.round((rect(below).top - rect(field).bottom) * 100) / 100,
          height: rect(below).height,
          lineHeight: style.lineHeight,
          textAlign: style.textAlign,
        };
      };
      const underline = (element: Element): string => getComputedStyle(element).borderBottomColor;
      const code = frame('Code entry');
      const codeInput = code.querySelector('.setup-join-input')!;
      const rest = frame('Rest');
      const restInput = rest.querySelector('.dialog-input')!;
      const empty = frame('Empty');
      const emptyWrapper = empty.querySelector('.yt-search-input-wrapper')!;
      const strip = ['Empty', 'Typing', 'Searching', 'Result picked', 'Search failed'].map(frame);
      const message = frame('Message').querySelector('.chat-input-wrapper')!;
      const label = code.querySelector('.setup-code-label')!;
      return {
        cardWidth: rect(card).width,
        codeLabel: {
          fontSize: getComputedStyle(label).fontSize,
          fontWeight: getComputedStyle(label).fontWeight,
          gap: Math.round((rect(codeInput).top - rect(label).bottom) * 100) / 100,
          textTransform: getComputedStyle(label).textTransform,
        },
        codeLine: line(codeInput, code.querySelector('.setup-inline-error')!),
        displayL: getComputedStyle(frame('Display L').querySelector('.setup-join-input')!).fontSize,
        entryBox: rect(frame('Entry').querySelector('.yt-search-input-wrapper')!).height,
        frameOverflow: [...card.querySelectorAll<HTMLElement>('.input-specimen')]
          .filter((specimen) => specimen.scrollWidth > specimen.clientWidth + 1)
          .map((specimen) => specimen.querySelector('.block-title')?.textContent?.trim()),
        gridWidth: rect(document.querySelector('.component-grid')!).width,
        joiningColor: getComputedStyle(
          frame('Joining (disabled)').querySelector('.setup-join-input')!,
        ).color,
        messageRow: rect(message).height,
        nicknameBox: rect(restInput).height,
        nicknameHint: line(restInput, rest.querySelector('.dialog-hint')!),
        pinBox: rect(frame('Display M').querySelector('.dialog-input-segment')!).height,
        primary: strip.map((specimen) => {
          const button = specimen.querySelector<HTMLButtonElement>('.btn-ob-primary')!;
          return { label: button.textContent?.trim(), opacity: getComputedStyle(button).opacity };
        }),
        magnifiers: strip.map(
          (specimen) => getComputedStyle(specimen.querySelector('.yt-search-submit-btn')!).color,
        ),
        stripLine: line(emptyWrapper, empty.querySelector('.yt-preview-meta')!),
        stripLineWeights: strip.map(
          (specimen) => getComputedStyle(specimen.querySelector('.yt-preview-meta')!).fontWeight,
        ),
        syncRow: rect(frame('Display M').querySelector('.sync-manual-input-wrapper')!).height,
        underlines: {
          connection: underline(frame('Connection problem').querySelector('.setup-join-input')!),
          error: underline(frame('Error').querySelector('.dialog-input')!),
          focus: underline(frame('Focus').querySelector('.dialog-input')!),
          rest: underline(restInput),
          searchFailed: underline(
            frame('Search failed').querySelector('.yt-search-input-wrapper')!,
          ),
          wrongCode: underline(frame('Wrong code').querySelector('.setup-join-input')!),
        },
        wrongCodeLine: rect(frame('Wrong code').querySelector('.setup-inline-error')!).height,
        // Prose whose last line holds a single word.
        loneLastWords: [
          ...card.querySelectorAll<HTMLElement>(
            ':scope > .section-intro, .token-row > span, .input-note, .input-rules li',
          ),
        ].flatMap((element) => {
          const words: Array<{ text: string; top: number }> = [];
          const range = document.createRange();
          const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
          for (let node = walker.nextNode(); node; node = walker.nextNode()) {
            for (const match of (node.textContent ?? '').matchAll(/\S+/gu)) {
              range.setStart(node, match.index);
              range.setEnd(node, match.index + match[0].length);
              const boxes = range.getClientRects();
              const last = boxes[boxes.length - 1];
              if (last) words.push({ text: match[0], top: last.top });
            }
          }
          const lastTop = words.at(-1)?.top ?? 0;
          const onLastLine = words.filter((word) => Math.abs(word.top - lastTop) < 4);
          const lines = words.filter(
            (word, index) => index === 0 || Math.abs(word.top - words[index - 1]!.top) >= 4,
          ).length;
          return lines > 1 && onLastLine.length === 1
            ? [`${element.textContent?.replace(/\s+/gu, ' ').trim()} | ${onLastLine[0]!.text}`]
            : [];
        }),
      };
    });
    const SURFACE_3 = 'rgb(64, 64, 64)';
    const PRIMARY = 'rgb(59, 130, 246)';
    const DANGER = 'rgb(255, 59, 48)';
    expect(Math.abs(inputFields.cardWidth - inputFields.gridWidth)).toBeLessThan(1);
    expect(inputFields.frameOverflow).toEqual([]);
    // The card shows the rule that no word sits alone on a line.
    if (viewport.width >= 1280) expect(inputFields.loneLastWords).toEqual([]);
    // The line under a field: 12px on an 18px line, 8px under the underline.
    expect(inputFields.codeLine).toEqual({
      color: DANGER,
      fontSize: '12px',
      fontWeight: '600',
      gap: 8,
      height: 18,
      lineHeight: '18px',
      textAlign: 'center',
    });
    expect(inputFields.nicknameHint).toEqual({
      color: 'rgb(161, 161, 170)',
      fontSize: '12px',
      fontWeight: '400',
      gap: 8,
      height: 18,
      lineHeight: '18px',
      textAlign: 'start',
    });
    expect(inputFields.stripLine).toEqual(
      expect.objectContaining({
        fontSize: '12px',
        fontWeight: '400',
        gap: 8,
        height: 18,
        lineHeight: '18px',
      }),
    );
    // One sentence per line: the refused code's line holds two lines.
    expect(inputFields.wrongCodeLine).toBe(36);
    expect(inputFields.codeLabel).toEqual({
      fontSize: '13px',
      fontWeight: '600',
      gap: 8,
      textTransform: 'none',
    });
    // The size steps.
    expect(inputFields.displayL).toBe('32px');
    expect(inputFields.pinBox).toBe(50);
    expect(inputFields.syncRow).toBe(50);
    expect(inputFields.nicknameBox).toBe(46);
    expect(inputFields.entryBox).toBe(46);
    expect(inputFields.messageRow).toBe(48);
    // The underline turns red only for a wrong value.
    expect(inputFields.underlines).toEqual({
      connection: SURFACE_3,
      error: DANGER,
      focus: PRIMARY,
      rest: SURFACE_3,
      searchFailed: SURFACE_3,
      wrongCode: DANGER,
    });
    // Joining: the digits at half strength (--text-main mixed 50% with transparent).
    expect(inputFields.joiningColor).toBe('color(srgb 0.933333 0.933333 0.933333 / 0.5)');
    // The magnifier is --surface-3 until it can act; the big button dims
    // while it cannot act.
    expect(inputFields.magnifiers).toEqual([SURFACE_3, PRIMARY, SURFACE_3, PRIMARY, PRIMARY]);
    expect(inputFields.primary).toEqual([
      { label: 'Add to playlist', opacity: '0.5' },
      { label: 'Search', opacity: '1' },
      { label: 'Please wait...', opacity: '0.5' },
      { label: 'Add to playlist', opacity: '1' },
      { label: 'Search', opacity: '1' },
    ]);
    expect(inputFields.stripLineWeights).toEqual(['400', '400', '600', '400', '600']);
    if (viewport.width >= 900) {
      expect(
        components.componentDividers.vertical.every(
          ({ backgroundColor, content, width }) =>
            backgroundColor === 'rgb(38, 38, 38)' && content !== 'none' && width === '1px',
        ),
      ).toBe(true);
      expect(Math.abs(components.playback.top - components.ranges.top)).toBeLessThan(1);
      expect(components.selection.top).toBeGreaterThanOrEqual(components.playback.bottom);
      expect(components.ranges.width).toBeGreaterThan(components.playback.width);
      expect(Math.abs(components.playlist.top - components.devices.top)).toBeLessThan(1);
      expect(Math.abs(components.playlist.width - components.devices.width)).toBeLessThan(1);
      expect(Math.abs(components.messaging.top - components.interfaceSample.top)).toBeLessThan(1);
      // The loading states sit under the settings tabs in the same column, so
      // the column beside the chat surfaces is not mostly empty.
      expect(
        Math.abs(components.loadingSample.left - components.interfaceSample.left),
      ).toBeLessThan(1);
      expect(
        Math.abs(components.loadingSample.width - components.interfaceSample.width),
      ).toBeLessThan(1);
      expect(components.loadingSample.top).toBeGreaterThanOrEqual(
        components.interfaceSample.bottom,
      );
      expect(components.loadingSample.bottom - components.interfaceSample.top).toBeGreaterThan(
        (components.messaging.bottom - components.messaging.top) / 2,
      );
      expect(components.messaging.width).toBeGreaterThan(components.interfaceSample.width);
      expect(Math.abs(components.feedback.top - components.navigation.top)).toBeLessThan(1);
      expect(components.navigation.width).toBeGreaterThan(components.feedback.width);
    } else {
      expect(
        components.componentDividers.stackedBorders.every(
          ({ color, width }) => color === 'rgb(38, 38, 38)' && width === '1px',
        ),
      ).toBe(true);
      expect(components.selection.top).toBeGreaterThanOrEqual(components.playback.bottom);
      expect(components.ranges.top).toBeGreaterThanOrEqual(components.selection.bottom);
      expect(components.devices.top).toBeGreaterThanOrEqual(components.playlist.bottom);
      expect(components.interfaceSample.top).toBeGreaterThanOrEqual(components.messaging.bottom);
      expect(components.loadingSample.top).toBeGreaterThanOrEqual(
        components.interfaceSample.bottom,
      );
      expect(components.navigation.top).toBeGreaterThanOrEqual(components.feedback.bottom);
    }
  }

  expect(consoleErrors).toEqual([]);
});

test('matches the playlist preview source icons to the selected theme', async ({ page }) => {
  await page.goto('/designsystem/preview/playlist.html');
  const marks = page.locator('.name img:visible');
  for (const [theme, fill, asset] of [
    ['dark', 'rgb(255, 255, 255)', 'white-12'],
    ['light', 'rgb(102, 102, 102)', 'grey-12'],
  ] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.theme = value;
    }, theme);
    await expect(page.locator('.name .source').first()).toHaveCSS('fill', fill);
    await expect(page.locator('.name .source.youtube')).toHaveCSS('fill', fill);
    await expect(marks).toHaveCount(1);
    await expect(marks).toHaveAttribute('src', `/icons/youtube/${asset}.svg`);
    await expect(marks).toHaveCSS('height', '12px');
    await expect(page.locator('.state')).toHaveCSS('fill', 'rgb(59, 130, 246)');
  }
});

test('centres the pinned notice X on its header time, as the app does', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const viewport of [
    { height: 844, width: 390 },
    { height: 800, width: 1280 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/designsystem');
    const banner = page.locator('.chat-demo-stage .chat-pinned-notice');
    await banner.scrollIntoViewIfNeeded();
    await page.evaluate(() => document.fonts.ready);
    await snapToDevicePixels(banner);
    const closeInk = await readInkBox(page, banner, banner.locator('.chat-pinned-notice-close'));
    const timeInk = await readInkBox(page, banner, banner.locator('.chat-pinned-notice-time'));
    const width = (await banner.boundingBox())!.width;
    expect(Math.abs(closeInk.centerY - timeInk.centerY)).toBeLessThanOrEqual(0.5);
    // The X keeps the label's 16px inset, as in the app.
    expect(width - closeInk.right).toBeGreaterThanOrEqual(15.5);
    expect(width - closeInk.right).toBeLessThanOrEqual(17.5);
  }
});

test('reveals every section, however tall, as a phone reader scrolls through the page', async ({
  page,
}) => {
  // Motion stays on: reduced motion shows the sections without the reveal.
  // On a 375 x 812 phone the Components section is about 10,600px tall, so no
  // scroll position ever shows a tenth of it at once.
  for (const viewport of [
    { height: 812, width: 375 },
    { height: 844, width: 390 },
    { height: 900, width: 1440 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/designsystem');
    await expect(page.locator('h1')).toHaveText(/Design\s*language\./u);
    const hidden = await page.evaluate(async () => {
      const nextFrame = () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        });
      const step = Math.max(1, Math.floor(window.innerHeight / 2));
      for (let top = 0; top <= document.documentElement.scrollHeight; top += step) {
        window.scrollTo({ behavior: 'instant', top });
        await nextFrame();
      }
      await new Promise((resolve) => setTimeout(resolve, 250));
      return [...document.querySelectorAll<HTMLElement>('[data-animate]')]
        .filter((section) => !section.classList.contains('is-visible'))
        .map((section) => section.id || section.className);
    });
    expect(hidden, `${viewport.width}x${viewport.height}`).toEqual([]);
  }
});
