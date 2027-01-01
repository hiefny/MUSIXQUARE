/** @vitest-environment jsdom */
import { readFileSync } from 'node:fs';
import { parse as parseCss } from 'postcss';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  acceptCanonicalRoomSettings,
  captureRoomEffectsState,
  initEffectsHandlers,
  resetSettingsSyncAuthorityForTests,
} from '../../audio/effects.ts';
import { bus } from '../../core/events.ts';
import { createDefaultRoomEffectsState } from '../../core/room-effects.ts';
import { getState, resetState, setState } from '../../core/state.ts';
import { clearAllManagedTimers } from '../../core/timers.ts';
import { setLanguageMode, t } from '../../i18n/index.ts';
import type { DataConnection } from '../../types/index.ts';
import { initSettings } from '../settings.ts';

vi.mock('../toast.ts', () => ({ showToast: vi.fn(), showLoader: vi.fn() }));

// The app's own audio settings, with the real effects handlers behind them.
const audioPanel = new DOMParser()
  .parseFromString(readFileSync('index.html', 'utf8'), 'text/html')
  .querySelector('.settings-subtab-panel[data-panel="audio"]')!.outerHTML;

/** Resolves once the language's words, not only its name, have arrived. */
function switchLanguage(language: string): Promise<void> {
  return new Promise((resolve) => {
    const stop = bus.on('i18n:changed', (applied) => {
      if (applied !== language) return;
      stop();
      resolve();
    });
    setLanguageMode(language);
  });
}

beforeAll(() => initEffectsHandlers());

beforeEach(async () => {
  await switchLanguage('en');
  resetState();
  resetSettingsSyncAuthorityForTests();
  localStorage.setItem('musixquare-theme', 'light');
  document.body.innerHTML = audioPanel;
  initSettings();
});

afterEach(() => {
  clearAllManagedTimers();
  document.body.innerHTML = '';
});

describe('an Advanced panel opened here', () => {
  const area = (kind: 'reverb' | 'eq') => document.getElementById(`${kind}-sliders-area`)!;
  const chip = (selector: string) =>
    document.querySelector<HTMLElement>(`.ch-opt[data-${selector}"]`)!;
  const slide = (id: string, value: number, ...events: string[]) => {
    const slider = document.getElementById(id) as HTMLInputElement;
    slider.value = String(value);
    for (const type of events.length ? events : ['input', 'change']) {
      slider.dispatchEvent(new Event(type, { bubbles: true }));
    }
  };
  const expectAdvanced = (kind: 'reverb' | 'eq', open: boolean) => {
    const attribute = kind === 'eq' ? 'eq-type="advanced' : 'rvb-type="advanced';
    expect(area(kind).classList.contains('collapsed')).toBe(!open);
    expect(chip(attribute).getAttribute('aria-pressed')).toBe(String(open));
  };
  // What a device receives when its own edit, or a volume change, comes back.
  const echo = () => {
    acceptCanonicalRoomSettings(captureRoomEffectsState(), getState('audio.masterVolume'));
  };

  it('stays open while the equalizer passes through 0 or lands on a preset', () => {
    chip('eq-type="advanced').click();
    slide('eq-slider-2', 0);
    expectAdvanced('eq', true);

    slide('eq-slider-2', 4, 'input');
    slide('eq-slider-2', 0, 'input');
    expectAdvanced('eq', true);
    slide('eq-slider-2', -4);
    expectAdvanced('eq', true);
    expect(getState('audio.eqValues')).toEqual([0, 0, -4, 0, 0]);

    chip('eq-type="off').click();
    expectAdvanced('eq', false);
  });

  it('stays open when a double click puts an equalizer band back to 0', () => {
    const band = document.getElementById('eq-slider-2') as HTMLInputElement;
    const doubleClick = () => band.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    chip('eq-type="advanced').click();
    slide('eq-slider-2', 4);
    doubleClick();
    expectAdvanced('eq', true);

    // A panel that is open only because of the room's values stays open too.
    const effects = createDefaultRoomEffectsState();
    acceptCanonicalRoomSettings({ ...effects, equalizer: { bandsDb: [0, 0, 4, 0, 0] } }, 1);
    expectAdvanced('eq', true);
    doubleClick();
    expectAdvanced('eq', true);
    expect(band.value).toBe('0');
    expect(document.getElementById('eq-val-2')!.innerText).toBe('0');
    expect(getState('audio.eqValues')).toEqual([0, 0, 0, 0, 0]);
  });

  it('stays open when unchanged values come back from the room', () => {
    chip('rvb-type="advanced').click();
    chip('eq-type="advanced').click();
    slide('reverb-decay-slider', 8);
    echo();
    expectAdvanced('reverb', true);
    expectAdvanced('eq', true);
    expect((document.getElementById('reverb-decay-slider') as HTMLInputElement).value).toBe('8');

    chip('rvb-type="off').click();
    expectAdvanced('reverb', false);
  });

  it('follows other values from the room', () => {
    chip('rvb-type="advanced').click();
    chip('eq-type="advanced').click();
    const effects = createDefaultRoomEffectsState();
    acceptCanonicalRoomSettings({ ...effects, equalizer: { bandsDb: [5, 3, 0, -2, -3] } }, 1);
    expectAdvanced('eq', false);
    expect(chip('eq-type="warm').getAttribute('aria-pressed')).toBe('true');
    expectAdvanced('reverb', true);

    acceptCanonicalRoomSettings({ ...effects, reverb: { ...effects.reverb, decaySeconds: 7 } }, 1);
    expectAdvanced('reverb', false);
  });

  it('closes when settings sync locks the panel', () => {
    chip('eq-type="advanced').click();
    setState('network.hostConn', { peer: 'host', open: true } as unknown as DataConnection);
    setState('network.appRole', 'guest');
    setState('setup.sessionStarted', true);
    bus.emit('network:role-badge-update');
    expect(area('eq').classList.contains('host-ctrl-locked')).toBe(true);
    expectAdvanced('eq', false);
  });
});

it('shows a synced reverb mix as a whole percent', () => {
  const effects = createDefaultRoomEffectsState();
  for (const mix of [7, 14, 28, 29, 55, 56, 57, 58]) {
    const mixPercent = (mix / 100) * 100;
    acceptCanonicalRoomSettings({ ...effects, reverb: { ...effects.reverb, mixPercent } }, 1);
    expect(document.getElementById('val-reverb')!.innerText).toBe(`${mix}%`);
  }
});

it('writes each value the way its default is written', async () => {
  const text = (id: string) => document.getElementById(id)!.innerText;
  const slide = (id: string, value: number) => {
    const slider = document.getElementById(id) as HTMLInputElement;
    slider.value = String(value);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  };
  const defaults = () => [
    t('settings.default_0pct'),
    t('settings.default_5s'),
    t('settings.default_01s'),
    t('settings.default_20hz'),
    t('settings.default_20khz'),
    t('settings.default_120hz'),
  ];
  const values = () =>
    ['val-reverb', 'val-rvb-decay', 'val-rvb-predelay', 'val-rvb-lowcut', 'val-rvb-highcut'].map(
      text,
    );
  try {
    expect(values()).toEqual(['0%', '5.0s', '0.1s', '20Hz', '20.0kHz']);
    expect(text('val-cutoff')).toBe('120Hz');
    for (const language of ['de', 'tr', 'ja', 'fr'] as const) {
      await switchLanguage(language);
      const shown = [...values(), text('val-cutoff')];
      expect(defaults()[1]).toContain(language === 'ja' ? '5.0秒' : '5,0 s');
      defaults().forEach((hint, index) => expect(hint.endsWith(shown[index]!), hint).toBe(true));
    }
    await switchLanguage('de');
    slide('reverb-decay-slider', 4.9);
    expect(text('val-rvb-decay')).toBe('4,9 s');
    slide('reverb-decay-slider', 6);
    expect(text('val-rvb-decay')).toBe('6,0 s');
  } finally {
    await switchLanguage('en');
  }
});

it('gives each slider the value written beside it as its spoken value', async () => {
  const spoken = (id: string) => document.getElementById(id)!.getAttribute('aria-valuetext');
  const slide = (id: string, value: number) => {
    const slider = document.getElementById(id) as HTMLInputElement;
    slider.value = String(value);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
  };
  try {
    expect(spoken('reverb-highcut-slider')).toBe('20.0kHz');
    slide('reverb-highcut-slider', 100);
    expect(spoken('reverb-highcut-slider')).toBe('1.0kHz');
    slide('cutoff-slider', 90);
    expect(spoken('cutoff-slider')).toBe('90Hz');
    slide('eq-slider-1', 3);
    expect(spoken('eq-slider-1')).toBe('+3');

    // A preset, the room's values, a reset and the language move it as well.
    document.querySelector<HTMLElement>('[data-eq-type="warm"]')!.click();
    expect(spoken('eq-slider-1')).toBe('+3');
    expect(spoken('eq-slider-4')).toBe('-3');
    const effects = createDefaultRoomEffectsState();
    const reverb = { ...effects.reverb, mixPercent: 28, decaySeconds: 7 };
    acceptCanonicalRoomSettings({ ...effects, reverb, equalizer: { bandsDb: [0, 0, 4, 0, 0] } }, 1);
    expect(spoken('reverb-slider')).toBe('28%');
    expect(spoken('reverb-decay-slider')).toBe('7.0s');
    expect(spoken('eq-slider-2')).toBe('+4');
    expect(spoken('eq-slider-4')).toBe('0');
    await switchLanguage('de');
    expect(spoken('reverb-decay-slider')).toBe('7,0 s');
    document.querySelector<HTMLElement>('[data-rvb-type="off"]')!.click();
    expect(spoken('reverb-slider')).toBe('0%');
  } finally {
    await switchLanguage('en');
  }
});

it('writes each band of the equalizer with the decimal mark of the language', async () => {
  const bands = () =>
    [...document.querySelectorAll('.eq-band')].map((band) => [
      band.querySelector('.eq-label')!.textContent,
      band.querySelector('.eq-slider')!.getAttribute('aria-label'),
    ]);
  const english = [
    ['60', 'Equalizer 60Hz'],
    ['230', 'Equalizer 230Hz'],
    ['910', 'Equalizer 910Hz'],
    ['3.6k', 'Equalizer 3.6kHz'],
    ['14k', 'Equalizer 14kHz'],
  ];
  try {
    expect(bands()).toEqual(english);
    await switchLanguage('de');
    expect(bands()).toEqual([
      ['60', 'Equalizer 60 Hz'],
      ['230', 'Equalizer 230 Hz'],
      ['910', 'Equalizer 910 Hz'],
      ['3,6k', 'Equalizer 3,6 kHz'],
      ['14k', 'Equalizer 14 kHz'],
    ]);
    await switchLanguage('ar');
    expect(bands().map(([label]) => label)).toEqual(['60', '230', '910', '3.6k', '14k']);
    expect(bands()[3]![1]).toBe('معادل الصوت \u200e3.6 kHz');
  } finally {
    await switchLanguage('en');
  }
  expect(bands()).toEqual(english);
});

it('counts Arabic seconds with the word their number takes', async () => {
  const shown = (id: string, value: number) => {
    const slider = document.getElementById(`reverb-${id}-slider`) as HTMLInputElement;
    slider.value = String(value);
    slider.dispatchEvent(new Event('input', { bubbles: true }));
    return document.getElementById(`val-rvb-${id}`)!.innerText;
  };
  const few = new Intl.PluralRules('ar');
  try {
    await switchLanguage('ar');
    expect(shown('decay', 5)).toBe('5.0 ثوانٍ');
    expect(shown('decay', 2.5)).toBe('2.5 ثانية');
    expect(shown('predelay', 0.25)).toBe('0.25 ثانية');
    for (let tenths = 1; tenths <= 100; tenths += 1) {
      const word = few.select(tenths / 10) === 'few' ? 'ثوانٍ' : 'ثانية';
      expect(shown('decay', tenths / 10)).toBe(`${(tenths / 10).toFixed(1)} ${word}`);
    }
  } finally {
    await switchLanguage('en');
  }
});

it('writes the cutoff the same way while dragging, after release and at its default', async () => {
  const cutoff = document.getElementById('cutoff-slider') as HTMLInputElement;
  const shown = document.getElementById('val-cutoff')!;
  const move = (type: 'input' | 'change') => {
    cutoff.value = '158';
    cutoff.dispatchEvent(new Event(type, { bubbles: true }));
    return shown.innerText;
  };
  try {
    expect([move('input'), move('change')]).toEqual(['158Hz', '158Hz']);
    document.getElementById('cutoff-default-btn')!.click();
    expect(shown.innerText).toBe('120Hz');
    await switchLanguage('fr');
    expect([move('input'), move('change')]).toEqual(['158 Hz', '158 Hz']);
  } finally {
    await switchLanguage('en');
  }
});

it('keeps a value whole at the edge while the name and its default wrap from one edge', () => {
  const rules: Record<string, Record<string, string>> = {};
  parseCss(readFileSync('css/style.css', 'utf8')).walkRules((rule) => {
    rule.walkDecls(({ prop, value }) => {
      for (const selector of rule.selectors) (rules[selector] ??= {})[prop] = value;
    });
  });
  expect(rules['.slider-header > .val-disp']).toMatchObject({
    'flex-shrink': '0',
    'white-space': 'nowrap',
  });
  expect(rules['.slider-header']).toHaveProperty('gap');
  // A script with a taller line (Arabic) leaves the value 6px above its name otherwise.
  expect(rules['.slider-header']).toHaveProperty('align-items', 'baseline');
  // A margin on the default itself would indent it when it wraps.
  expect(rules['.role-hint-label']).not.toHaveProperty('margin-inline-start');
  expect(rules['.slider-default-btn']).not.toHaveProperty('margin-inline-start');
  const name = '.slider-header > span:first-child > span:first-child';
  expect(rules[name]).toEqual({ 'margin-inline-end': '4px' });
  const defaults = document.querySelectorAll('.slider-default-btn');
  expect(defaults.length).toBeGreaterThan(0);
  for (const button of defaults) expect(button.previousElementSibling!.matches(name)).toBe(true);
});

it("orders a value and its unit by the unit's own script, as its default beside it does", () => {
  const values = [...document.querySelectorAll('.val-disp')];
  expect(values).toHaveLength(6);
  for (const value of values) expect(value.getAttribute('dir'), value.id).toBe('auto');
  // A direction in the right-to-left sheet would win over the attribute.
  parseCss(readFileSync('css/rtl.css', 'utf8')).walkRules((rule) => {
    if (rule.selector.includes('.val-disp')) expect(rule.toString()).not.toMatch(/direction|bidi/u);
  });
});

it('puts a slider back to its default from the text beside it, and not on a double click', () => {
  const decay = document.getElementById('reverb-decay-slider') as HTMLInputElement;
  const cutoff = document.getElementById('cutoff-slider') as HTMLInputElement;
  document.querySelector<HTMLElement>('[data-rvb-type="advanced"]')!.click();
  for (const [slider, value] of [
    [decay, '8'],
    [cutoff, '90'],
  ] as const) {
    slider.value = value;
    slider.dispatchEvent(new Event('change', { bubbles: true }));
    slider.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    expect(slider.value).toBe(value);
  }
  expect(getState('audio.reverbDecay')).toBe(8);
  expect(getState('audio.subFreq')).toBe(90);

  document.getElementById('reverb-decay-default-btn')!.click();
  document.getElementById('cutoff-default-btn')!.click();
  expect([decay.value, cutoff.value]).toEqual(['5', '120']);
  expect(getState('audio.reverbDecay')).toBe(5);
  expect(getState('audio.subFreq')).toBe(120);
  expect(document.getElementById('reverb-sliders-area')!.classList.contains('collapsed')).toBe(
    false,
  );
});

it('gives each reverb slider and the cutoff a named default button in the page', () => {
  for (const slider of ['reverb', 'reverb-decay', 'reverb-predelay', 'reverb-lowcut']
    .concat('reverb-highcut', 'cutoff')
    .map((id) => document.getElementById(`${id}-slider`)!)) {
    const id = slider.id.replace('-slider', '-default-btn');
    const button = document.getElementById(id);
    expect(button?.closest('.slider-wrap'), id).toBe(slider.closest('.slider-wrap'));
    const labels = button!.getAttribute('aria-labelledby')!.split(' ');
    expect(labels.every((label) => document.getElementById(label)?.textContent?.trim())).toBe(true);
  }
});
