import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, relative, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { APP_DICTIONARIES } from '../catalogs.ts';
import { pluralMessagesForTests } from '../plural.ts';

/**
 * Toast copy policy (owner decision 2026-10-15). A toast does not close its
 * sentences with a period. When it says more than one sentence, each sentence
 * starts a new line instead of following a period and a space. Question and
 * exclamation marks stay, an ellipsis still marks progress, and abbreviations
 * keep their periods.
 *
 * Every `toast.*` key follows the policy. These keys from other namespaces also
 * reach a toast, directly or through a message helper (capability, sync, seek,
 * upload, queue-mutation, setup-error and PRO playlist errors). Some of them
 * also appear in dialogs, chat or inline errors, which take the same copy.
 */
const SHARED_TOAST_KEYS = [
  'account.action_failed',
  'account.delete_failed',
  'account.delete_pending',
  'account.deleted',
  'account.deleting',
  'account.login_cancelled',
  'account.login_failed',
  'account.login_popup_blocked',
  'account.logout_failed',
  'account.nickname_saved',
  'account.nickname_taken',
  'account.session_ended',
  'account.still_unavailable',
  'account.welcome_back',
  'chat.bot_busy',
  'chat.cmd_frozen_blocked',
  'chat.cmd_slowmode_wait',
  'chat.copied',
  'chat.debug_copied',
  'chat.msg_truncated',
  'chat.muted_placeholder',
  'chat.remote_file_too_large_system_message',
  'chat.remote_upload_failed_system_message',
  'chat.remote_upload_limited_system_message',
  'chat.seek_past_end',
  'common.muted',
  'common.stop',
  'common.unknown',
  'common.volume_percent',
  'common.youtube_device_volume',
  'connect.change_not_saved',
  'connect.code_copied',
  'connect.link_copied',
  'connect.room_password_apply_pending',
  'connect.room_password_copied',
  'connect.room_password_disabled',
  'demo.external_playback_stopped',
  'demo.host_ended',
  'demo.host_only_exit',
  'demo.try_later_toast',
  'error.all_tracks_failed',
  'error.audio_decode_fail',
  'error.audio_engine_prepare',
  'error.browser_unsupported',
  'error.connect_failed',
  'error.host_conn_error',
  'error.host_disconnected',
  'error.host_left',
  'error.host_unreachable',
  'error.https_required',
  'error.load_failed',
  'error.long_file_format',
  'error.network_generic',
  'error.network_init_failed',
  'error.network_issue',
  'error.no_host_id',
  'error.peer_not_ready',
  'error.peer_unavailable',
  'error.server_disconnected',
  'error.service_maintenance',
  'error.session_id_unavailable',
  'error.signal_server_fail',
  'error.ssl_required',
  'error.track_unplayable',
  'error.webrtc_failed',
  'network.op_ended_by_login',
  'network.op_granted',
  'network.op_revoked',
  'network.session_full',
  'player.no_media',
  'player.seek_unavailable_system_audio',
  'playlist.empty_hint',
  'playlist.host_answer_pending',
  'playlist.mutation_retry',
  'playlist.queue_full',
  'playlist.reorder_failed',
  'playlist.repeat_all',
  'playlist.repeat_off',
  'playlist.repeat_one',
  'playlist.shuffle_off',
  'playlist.shuffle_on',
  'pro.connect_failed',
  'pro.file_too_large',
  'pro.owner_only',
  'pro.pin_changed',
  'pro.pin_enabled',
  'pro.quota_exceeded',
  'pro.room_state_limit',
  'pro.track_load_failed',
  'role.center_placement',
  'role.left_placement',
  'role.right_placement',
  'role.subwoofer_placement',
  'screensaver.name',
  'setup.camera_not_found',
  'setup.camera_permission_denied',
  'setup.camera_stream_stalled',
  'setup.camera_unavailable',
  'setup.select_role_alt',
  'share.remote.download_network_error',
  'share.remote.expired',
  'share.remote.network_error',
  'share.remote.quota_reached',
  'share.remote.rate_limited',
  'share.remote.timeout',
  'share.remote.too_large',
  'share.remote.unavailable',
  'share.remote.upload_failed',
  'share.remote.upload_limited',
  'share.remote.upload_ready',
  'share.remote.uploading',
  'system_audio.capture_denied',
  'system_audio.connection_lost_stopped',
  'system_audio.connection_unstable',
  'system_audio.desktop_only',
  'system_audio.device_limit',
  'system_audio.device_limit_stopped',
  'system_audio.duration_limit_soon',
  'system_audio.duration_limit_stopped',
  'system_audio.effects_guest_only',
  'system_audio.ended',
  'system_audio.host_active',
  'system_audio.host_channel_locked',
  'system_audio.listener_unreached',
  'system_audio.no_audio_track',
  'system_audio.no_audio_window',
  'system_audio.owner_active',
  'system_audio.owner_only_stopped',
  'system_audio.owner_preparing',
  'system_audio.pro_preparing',
  'system_audio.pro_publish_failed',
  'system_audio.pro_releasing',
  'system_audio.receive_failed',
  'system_audio.remote_receive_limit',
  'system_audio.sharing',
  'system_audio.started',
  'system_audio.stopped',
  'system_audio.volume_guest_only',
  'transfer.demo_load_fail',
  'transfer.demo_loaded',
  'transfer.file_sending',
  'transfer.file_wait',
  'transfer.host_busy',
  'transfer.preload_fail',
  'transfer.preparation_delayed',
  'transfer.recovery_failed',
  'transfer.source_unreadable',
  'youtube.added_to_playlist',
  'youtube.effects_disabled',
  'youtube.device_unavailable',
  'youtube.device_unavailable_next',
  'youtube.enter_source_toast',
  'youtube.fetch_failed',
  'youtube.invalid_link',
  'youtube.link_refused',
  'youtube.live_sync_warning',
  'youtube.load_fail',
  'youtube.load_timeout',
  'youtube.playlist_refused_video_added',
  'youtube.playlist_too_long',
  'youtube.ready',
  'youtube.video_unavailable',
  'youtube.video_unplayable',
] as const;

/**
 * A refused room password is the line under the PIN boxes. It keeps only the
 * refusal, on one line: the empty boxes already ask for a retry, and a second
 * line would shrink the dialog on the first keystroke.
 */
const PIN_REFUSAL_KEYS = ['dialog.room_password_retry_msg', 'pro.pin_retry_message'] as const;

/**
 * Lines under a field (owner decision 2026-11-03). The one line under every
 * field follows the toast policy above: no sentence-final period, one sentence
 * per line, and a progress line keeps its ellipsis. These are every key that
 * reaches the line under the start-screen codes, the nickname and PIN dialogs
 * and the YouTube search box. Some of them also reach a toast or a chat system
 * message, which take the same copy. A dialog's own sentence above its field
 * is body text and keeps its period.
 */
const UNDER_FIELD_KEYS = [
  'setup.six_digit_enter',
  'pro.connect_failed',
  'pro.room_full',
  'pro.room_full_detail',
  'pro.join_rate_limited',
  'pro.join_rate_limited_later',
  'network.session_full',
  'error.network_generic',
  'error.host_unreachable',
  'error.host_left',
  'error.host_away',
  'error.service_maintenance',
  'error.host_disconnected',
  'error.host_conn_error',
  'error.connect_failed',
  'error.peer_not_ready',
  'error.network_init_failed',
  'error.no_host_id',
  'error.peer_unavailable',
  'error.network_issue',
  'error.signal_server_fail',
  'error.server_disconnected',
  'error.session_id_unavailable',
  'error.webrtc_failed',
  'error.browser_unsupported',
  'error.ssl_required',
  'dialog.room_password_rate_limited',
  'dialog.room_password_rate_limited_later',
  'dialog.sw_update_msg',
  'toast.no_invite_code',
  'error.session_create_fail',
  'account.nickname_hint',
  'account.nickname_required',
  'account.nickname_whitespace',
  'connect.rename_reserved',
  'connect.rename_profanity',
  'account.nickname_taken',
  'connect.room_password_invalid',
  'youtube.enter_link_prompt',
  'youtube.search_prompt',
  'youtube.search_selected',
  'youtube.searching',
  'youtube.fetching_info',
  'youtube.search_no_results',
  'youtube.invalid_link',
  'youtube.search_failed',
  'youtube.search_limited',
  'youtube.fetch_failed',
  'youtube.link_refused',
  'youtube.playlist_too_long',
  'youtube.playlist_name_unknown',
  'youtube.playlist_refused_video_added',
  ...PIN_REFUSAL_KEYS,
] as const;

// A period closing a line, even inside a closing quote. Two or more periods
// form an ellipsis, which is allowed.
const LINE_FINAL_PERIOD_RE = /(?<!\.)[.。．।۔]["'”’»」』]*$/u;
// A Latin period, then a space, then the next sentence. A lowercase word or a
// number after the space marks an abbreviation such as "maks. 200 MB".
const LATIN_SENTENCE_BREAK_RE = /(?<!\.)\.(?!\.)\s+(?=[\p{Lu}\p{Lo}{])/u;
// Full-width marks, the danda and the Urdu full stop never abbreviate.
const OTHER_SENTENCE_BREAK_RE = /[。．।۔？！]\s*(?=[^\s"'”’»」』）)])/u;
const QUESTION_OR_EXCLAMATION_BREAK_RE = /[?!؟]\s+(?=[\p{Lu}\p{Lo}{])/u;

function policyViolations(text: string): string[] {
  const violations: string[] = [];
  for (const line of text.split('\n')) {
    if (line === '' || line.trim() !== line)
      violations.push(`untrimmed line: ${JSON.stringify(line)}`);
    if (LINE_FINAL_PERIOD_RE.test(line)) violations.push(`period at line end: ${line}`);
    if (LATIN_SENTENCE_BREAK_RE.test(line)) violations.push(`two sentences on one line: ${line}`);
    if (OTHER_SENTENCE_BREAK_RE.test(line)) violations.push(`two sentences on one line: ${line}`);
    if (QUESTION_OR_EXCLAMATION_BREAK_RE.test(line)) {
      violations.push(`two sentences on one line: ${line}`);
    }
  }
  return violations;
}

function toastKeys(): string[] {
  const toastNamespace = Object.keys(APP_DICTIONARIES.en).filter((key) => key.startsWith('toast.'));
  return [...toastNamespace, ...SHARED_TOAST_KEYS];
}

interface CopyText {
  readonly where: string;
  readonly text: string;
  readonly plural: boolean;
}

/** Every text of these keys in every locale, plural forms included. */
function copyTexts(keys: readonly string[]): CopyText[] {
  const texts: CopyText[] = [];
  for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
    const byKey: Readonly<Record<string, string | undefined>> = dictionary;
    for (const key of keys) {
      const text = byKey[key];
      if (text !== undefined) texts.push({ where: `${language}.${key}`, text, plural: false });
    }
  }
  for (const [language, messages] of Object.entries(pluralMessagesForTests)) {
    const byKey = messages as Readonly<Record<string, Readonly<Record<string, string>>>>;
    for (const key of keys) {
      for (const [category, text] of Object.entries(byKey[key] ?? {})) {
        texts.push({ where: `${language}.${key}.${category}`, text, plural: true });
      }
    }
  }
  return texts;
}

/** Every toast text in every locale, plural forms included. */
function toastTexts(): CopyText[] {
  return copyTexts(toastKeys());
}

/** A length limit from src/ui/toast.ts, so this guard follows the renderer. */
function toastLimit(name: string): number {
  const source = readFileSync(resolve('src/ui/toast.ts'), 'utf8');
  const value = source.match(new RegExp(`const ${name} = (\\d+);`, 'u'))?.[1];
  if (value === undefined) throw new Error(`${name} is missing from src/ui/toast.ts`);
  return Number(value);
}

/** The colon pattern src/ui/toast.ts uses to find a dynamic value. */
function toastColonPattern(): RegExp {
  const source = readFileSync(resolve('src/ui/toast.ts'), 'utf8');
  const pattern = source.match(/const TOAST_COLON_RE = \/(.+)\/u;/u)?.[1];
  if (pattern === undefined) throw new Error('TOAST_COLON_RE is missing from src/ui/toast.ts');
  return new RegExp(pattern, 'u');
}

const charCount = (value: string): number => Array.from(value).length;

function collectSourceFiles(root: string): string[] {
  if (!existsSync(root)) return [];
  const files: string[] = [];
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = resolve(root, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || entry.name === 'i18n') continue;
      files.push(...collectSourceFiles(path));
    } else if (entry.isFile() && extname(entry.name) === '.ts') {
      files.push(path);
    }
  }
  return files;
}

/** The argument text of each toast call, up to its closing parenthesis. */
function toastCallArguments(source: string, callRe: RegExp): string[] {
  const calls: string[] = [];
  for (const match of source.matchAll(callRe)) {
    let depth = 1;
    let index = (match.index ?? 0) + match[0].length;
    const start = index;
    while (index < source.length && depth > 0) {
      const char = source[index];
      if (char === '(' || char === '[' || char === '{') depth += 1;
      else if (char === ')' || char === ']' || char === '}') depth -= 1;
      else if (char === "'" || char === '"' || char === '`') {
        index += 1;
        while (index < source.length && source[index] !== char) {
          if (source[index] === '\\') index += 1;
          index += 1;
        }
      }
      index += 1;
    }
    calls.push(source.slice(start, index - 1));
  }
  return calls;
}

function stringLiterals(code: string): string[] {
  return [...code.matchAll(/'((?:[^'\\]|\\.)*)'/gu)].map((match) =>
    (match[1] ?? '').replaceAll('\\n', '\n'),
  );
}

describe('toast copy policy', () => {
  it('keeps every toast in every locale free of sentence-final periods', () => {
    expect(Object.keys(APP_DICTIONARIES)).toHaveLength(42);
    const violations: string[] = [];
    for (const [language, dictionary] of Object.entries(APP_DICTIONARIES)) {
      const byKey: Readonly<Record<string, string | undefined>> = dictionary;
      for (const key of toastKeys()) {
        const text = byKey[key];
        expect(text, `${language}.${key}`).toBeTypeOf('string');
        for (const violation of policyViolations(text ?? '')) {
          violations.push(`${language}.${key}: ${violation}`);
        }
      }
    }
    // Count-sensitive toasts also have plural forms outside the dictionary.
    let pluralForms = 0;
    for (const [language, messages] of Object.entries(pluralMessagesForTests)) {
      const byKey = messages as Readonly<Record<string, Readonly<Record<string, string>>>>;
      for (const key of toastKeys()) {
        for (const [category, text] of Object.entries(byKey[key] ?? {})) {
          pluralForms += 1;
          for (const violation of policyViolations(text)) {
            violations.push(`${language}.${key}.${category}: ${violation}`);
          }
        }
      }
    }
    expect(pluralForms).toBeGreaterThan(0);
    expect(violations).toEqual([]);
  });

  it('keeps every line under a field free of sentence-final periods, one sentence per line', () => {
    expect(new Set(UNDER_FIELD_KEYS).size).toBe(UNDER_FIELD_KEYS.length);
    expect(UNDER_FIELD_KEYS).toHaveLength(54);
    const texts = copyTexts(UNDER_FIELD_KEYS);
    // Every key reaches the line in every locale; the two wait messages also
    // have plural forms, which the line shows the same way.
    expect(texts.filter(({ plural }) => !plural)).toHaveLength(
      Object.keys(APP_DICTIONARIES).length * UNDER_FIELD_KEYS.length,
    );
    expect(texts.filter(({ plural }) => plural).length).toBeGreaterThan(0);
    const violations: string[] = [];
    for (const { where, text } of texts) {
      for (const violation of policyViolations(text)) violations.push(`${where}: ${violation}`);
    }
    expect(violations).toEqual([]);
  });

  it('names no developer interface in a line under a field', () => {
    const named = copyTexts(UNDER_FIELD_KEYS).filter(({ text }) => /API/u.test(text));
    expect(named.map(({ where }) => where)).toEqual([]);
  });

  it('keeps the PIN refusal under the boxes to one line', () => {
    const texts = copyTexts(PIN_REFUSAL_KEYS);
    expect(texts).toHaveLength(Object.keys(APP_DICTIONARIES).length * PIN_REFUSAL_KEYS.length);
    for (const { where, text } of texts) {
      expect(text, where).not.toContain('\n');
      expect(text, where).not.toBe('');
    }
  });

  it('keeps authored copy within the limits the toast applies to dynamic values', () => {
    // The toast shows authored copy in full (owner decision 2026-10-15) and
    // shortens only values that can run long: a line past the line limit, the
    // text after a colon, and quoted text. Authored copy must stay inside all
    // three so the toast never cuts it. Placeholders are dynamic and not counted.
    const lineLimit = toastLimit('TOAST_MAX_LINE_CHARS');
    const colonLimit = toastLimit('TOAST_COLON_VALUE_CHARS');
    const quotedLimit = toastLimit('TOAST_DYNAMIC_VALUE_CHARS');
    expect([lineLimit, colonLimit, quotedLimit]).toEqual([120, 64, 28]);
    // A Latin colon with a space, or a full-width colon (Chinese, Japanese).
    const colonPattern = toastColonPattern();
    expect(['a: b', 'a：b', 'a： b'].map((line) => colonPattern.exec(line)?.[0])).toEqual([
      ': ',
      '：',
      '： ',
    ]);
    expect(colonPattern.exec('12:34')).toBeNull();

    const violations: string[] = [];
    let lines = 0;
    for (const { where, text } of toastTexts()) {
      for (const line of text.split('\n')) {
        lines += 1;
        if (charCount(line.replace(/\{\{\w+\}\}/gu, '')) > lineLimit) {
          violations.push(`${where}: line over ${lineLimit}: ${line}`);
        }
        const colon = colonPattern.exec(line);
        const afterColon = colon ? line.slice(colon.index + colon[0].length) : '';
        if (!afterColon.includes('{{') && charCount(afterColon) > colonLimit) {
          violations.push(`${where}: text after a colon over ${colonLimit}: ${line}`);
        }
        for (const match of line.matchAll(/"([^"]+)"/gu)) {
          const quoted = match[1] ?? '';
          if (!quoted.includes('{{') && charCount(quoted) > quotedLimit) {
            violations.push(`${where}: quoted text over ${quotedLimit}: ${line}`);
          }
        }
      }
    }
    expect(lines).toBeGreaterThan(8000);
    expect(violations).toEqual([]);
  });

  it('pins representative copies', () => {
    expect(APP_DICTIONARIES.en['account.action_failed']).toBe(
      "Couldn't update your account\nPlease try again",
    );
    expect(APP_DICTIONARIES.ko['account.action_failed']).toBe(
      '계정 정보를 변경하지 못했어요\n잠시 후 다시 시도해 주세요',
    );
    expect(APP_DICTIONARIES.ja['account.login_failed']).toBe(
      'ログインできませんでした\nもう一度お試しください',
    );
    expect(APP_DICTIONARIES.th['transfer.host_busy']).toBe(
      'เจ้าของห้องกำลังประมวลผลไฟล์อื่น\nลองอีกครั้งในอีกสักครู่',
    );
    // A full PRO room receipt ledger (RO-53): the playlist did not change.
    expect(APP_DICTIONARIES.en['pro.room_state_limit']).toBe(
      'This PRO room cannot accept more changes right now\nPlease try again in a little while',
    );
    expect(APP_DICTIONARIES.ko['pro.room_state_limit']).toBe(
      '지금은 PRO 방에 변경 사항을 더 반영할 수 없어요\n잠시 후 다시 시도해 주세요',
    );
    // Abbreviations keep their periods.
    expect(APP_DICTIONARIES.da['share.remote.too_large']).toBe('Filen er for stor (maks. 200 MB)');
    expect(APP_DICTIONARIES.en['system_audio.desktop_only']).toMatch(/\(Chrome, Edge, etc\.\)$/u);
    // Exclamation marks stay; only the line break follows them.
    expect(APP_DICTIONARIES.en['youtube.ready']).toBe('YouTube is ready!\nPress Play');
  });

  it('lists every key a toast call names directly', () => {
    const listed = new Set(toastKeys());
    const missing: string[] = [];
    const callRe = /showToast\(|emit\(\s*'ui:show-toast',/gu;
    for (const file of collectSourceFiles(resolve('src'))) {
      const source = readFileSync(file, 'utf8');
      for (const argument of toastCallArguments(source, callRe)) {
        for (const literal of stringLiterals(argument)) {
          if (!/^[a-z0-9_]+(?:\.[a-z0-9_]+)+$/u.test(literal)) continue;
          if (!(literal in APP_DICTIONARIES.en)) continue;
          // The dialog fallback toast reuses dialog copy, which this policy
          // does not cover.
          if (literal === 'common.info') continue;
          if (!listed.has(literal)) {
            missing.push(`${relative(resolve('.'), file).replaceAll('\\', '/')}: ${literal}`);
          }
        }
      }
    }
    expect(missing).toEqual([]);
  });

  it('applies the policy to the events page and the update-completion toast', () => {
    const events = readFileSync(resolve('browser/classic-runtime/events/event.ts'), 'utf8');
    const eventToasts = toastCallArguments(events, /showToast\(/gu)
      .map((argument) => stringLiterals(argument).join('X'))
      .filter((text) => text !== '');
    expect(eventToasts.length).toBeGreaterThan(0);
    for (const text of eventToasts) expect(policyViolations(text), text).toEqual([]);

    // The events toast shows a line break instead of collapsing it to a space.
    const eventCss = readFileSync(resolve('public/events/event.css'), 'utf8');
    expect(eventCss).toMatch(/\.toast \{[^}]*white-space: pre-line;/u);

    const completion = readFileSync(resolve('src/core/sw-update-completion.ts'), 'utf8');
    const block = completion.match(/const COMPLETION_MESSAGES = \{([\s\S]*?)\} as const/u)?.[1];
    expect(block).toBeTypeOf('string');
    const messages = stringLiterals(block ?? '').filter((text) => !/^[a-z-]+$/u.test(text));
    expect(messages).toHaveLength(42);
    for (const text of messages) expect(policyViolations(text), text).toEqual([]);
  });
});
