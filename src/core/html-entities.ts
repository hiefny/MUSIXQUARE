import { decodeHtmlEntityText, HTML_ENTITY_RE } from './html-entity-text.ts';

let decoderTextArea: HTMLTextAreaElement | null = null;

export function decodeHtmlEntities(value: unknown): string {
  if (value === null || value === undefined) return '';
  const text = String(value);
  if (!HTML_ENTITY_RE.test(text)) return text;

  if (typeof document === 'undefined') return decodeHtmlEntityText(text);

  decoderTextArea ||= document.createElement('textarea');
  decoderTextArea.innerHTML = text.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  return decoderTextArea.value;
}
