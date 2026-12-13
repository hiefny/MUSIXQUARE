import { t, type I18nKey } from './index.ts';

/** Translate immediately and keep the placeholder in sync on language changes. */
export function renderLocalizedPlaceholder(
  container: HTMLElement,
  key: I18nKey,
  className: string,
): void {
  const message = document.createElement('p');
  message.className = className;
  message.dataset.i18n = key;
  message.textContent = t(key);
  container.replaceChildren(message);
}
