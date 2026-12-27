import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import ko from '../ko.ts';
import en from '../en.ts';
import de from '../de.ts';
import es from '../es.ts';
import fr from '../fr.ts';
import id from '../id.ts';
import italian from '../it.ts';
import ja from '../ja.ts';
import nl from '../nl.ts';
import pl from '../pl.ts';
import ptBr from '../pt-br.ts';
import ru from '../ru.ts';
import th from '../th.ts';
import tr from '../tr.ts';
import vi from '../vi.ts';
import zhHans from '../zh-hans.ts';
import zhHant from '../zh-hant.ts';
import { APP_DICTIONARIES } from '../catalogs.ts';
import { isOneSentenceUnderField } from './helpers/one-sentence-under-field.ts';

const koKeys = Object.keys(ko);
const locales = {
  ko,
  en,
  de,
  es,
  fr,
  id,
  italian,
  ja,
  nl,
  pl,
  ptBr,
  ru,
  th,
  tr,
  vi,
  zhHans,
  zhHant,
};

/** The catalog codes of the locales above whose names differ. */
const LOCALE_CODES: Readonly<Record<string, string>> = {
  italian: 'it',
  ptBr: 'pt-br',
  zhHans: 'zh-hans',
  zhHant: 'zh-hant',
};

describe('Translation key integrity', () => {
  it('all locales have the same number of keys as ko', () => {
    for (const [locale, dict] of Object.entries(locales)) {
      expect(Object.keys(dict), locale).toHaveLength(koKeys.length);
    }
  });

  it('every ko key exists in each locale', () => {
    for (const [locale, dict] of Object.entries(locales)) {
      const missing = koKeys.filter((k) => !(k in dict));
      expect(missing, locale).toEqual([]);
    }
  });

  it('every locale key exists in ko', () => {
    for (const [locale, dict] of Object.entries(locales)) {
      const extra = Object.keys(dict).filter((k) => !(k in ko));
      expect(extra, locale).toEqual([]);
    }
  });

  it('no empty values in any locale', () => {
    for (const [locale, dict] of Object.entries(locales)) {
      const empty = Object.entries(dict).filter(([, value]) => !value);
      expect(empty, locale).toEqual([]);
    }
  });

  it('uses a concise, self-contained app tour action in every locale', () => {
    const tourActions: Record<keyof typeof locales, string> = {
      ko: '앱 체험하기',
      en: 'Take a tour',
      de: 'App entdecken',
      es: 'Explorar la app',
      fr: 'Découvrir l’app',
      id: 'Jelajahi aplikasi',
      italian: 'Scopri l’app',
      ja: 'アプリを体験する',
      nl: 'Ontdek de app',
      pl: 'Poznaj aplikację',
      ptBr: 'Conheça o app',
      ru: 'Пройти тур',
      th: 'ลองใช้แอป',
      tr: 'Tura başla',
      vi: 'Trải nghiệm ứng dụng',
      zhHans: '体验应用',
      zhHant: '體驗應用程式',
    };

    for (const [locale, dict] of Object.entries(locales)) {
      expect(dict['setup.demo_button'], `${locale}.setup.demo_button`).toBe(
        tourActions[locale as keyof typeof locales],
      );
    }
  });

  it('keeps the returning-account welcome concise, personal, and two-line', () => {
    expect(ko['account.welcome_back']).toBe('다시 만나 반가워요\n{{name}} 님');
    expect(en['account.welcome_back']).toBe('Welcome back\n{{name}}');

    for (const [locale, dict] of Object.entries(locales)) {
      const welcome = dict['account.welcome_back'];
      expect(welcome.split('\n'), locale).toHaveLength(2);
      expect(welcome.match(/{{name}}/g), locale).toHaveLength(1);
    }
  });

  it('keeps the greeting separate from the first room choice', () => {
    const greetings: Record<keyof typeof locales, string> = {
      ko: '안녕하세요!',
      en: 'Hello!',
      de: 'Hallo!',
      es: '¡Hola!',
      fr: 'Bonjour !',
      id: 'Halo!',
      italian: 'Ciao!',
      ja: 'こんにちは！',
      nl: 'Hallo!',
      pl: 'Cześć!',
      ptBr: 'Olá!',
      ru: 'Здравствуйте!',
      th: 'สวัสดี!',
      tr: 'Merhaba!',
      vi: 'Xin chào!',
      zhHans: '你好！',
      zhHant: '你好！',
    };

    for (const [locale, dict] of Object.entries(locales)) {
      expect(dict['setup.greeting'], `${locale}.setup.greeting`).toBe(
        greetings[locale as keyof typeof locales],
      );
    }

    expect(ko['setup.hello_select_role']).toBe('방을 만들거나 참여해 주세요.');
    expect(ko['setup.host_button']).toBe('방 만들기');
    expect(ko['setup.guest_button']).toBe('방 참여하기');
    expect(en['setup.hello_select_role']).toBe('Create a room or join one.');
    expect(en['setup.host_button']).toBe('Create a room');
    expect(en['setup.guest_button']).toBe('Join a room');

    const recoveryKeys = [
      'common.retry',
      'pro.claim_retry_title',
      'pro.claim_retry_message',
      'pro.claim_login_title',
      'pro.claim_login_button',
      'pro.claim_login_message',
      'pro.claim_popup_blocked_message',
      'pro.claim_existing_account_title',
      'pro.claim_existing_account_message',
      'pro.claim_choose_account_button',
      'pro.claim_account_capacity_title',
      'pro.claim_account_capacity_message',
      'pro.claim_account_capacity_contact_message',
      'pro.claim_failed_title',
      'pro.claim_failed_message',
      'pro.claim_unavailable_title',
      'pro.new_link_message',
    ] as const;
    for (const [locale, dict] of Object.entries(locales)) {
      for (const key of recoveryKeys) {
        expect(dict[key], `${locale}.${key}`).toBeTruthy();
      }
    }
  });

  it('distinguishes invitation-code copy from six-digit number instructions', () => {
    const invitationTerms: Record<keyof typeof locales, RegExp> = {
      ko: /초대/,
      en: /invite/i,
      de: /Einladung/i,
      es: /invitación/i,
      fr: /invitation/i,
      id: /undangan/i,
      italian: /invito/i,
      ja: /招待/,
      nl: /uitnodiging/i,
      pl: /zaproszenia/i,
      ptBr: /convite/i,
      ru: /приглашения/i,
      th: /เชิญ/,
      tr: /davet/i,
      vi: /mời/i,
      zhHans: /邀请/,
      zhHant: /邀請/,
    };
    const invitationKeys = [
      'setup.enter_code',
      'setup.enter_host_code',
      'setup.enter_code_connect',
      'setup.invite_share_desc_html',
    ] as const;
    const compactCodeKeys = ['setup.enter_host_code_alt'] as const;
    const numericKeys = ['setup.six_digit_enter'] as const;

    for (const [locale, dict] of Object.entries(locales)) {
      const invitationTerm = invitationTerms[locale as keyof typeof locales];
      for (const key of invitationKeys) {
        expect(dict[key], `${locale}.${key}`).toMatch(invitationTerm);
      }
      for (const key of compactCodeKeys) {
        // Chinese has no short word for this code: 代码 reads as program code.
        if (locale === 'zhHans' || locale === 'zhHant') {
          expect(dict[key], `${locale}.${key}`).toMatch(invitationTerm);
        } else {
          expect(dict[key], `${locale}.${key}`).not.toMatch(invitationTerm);
        }
        expect(dict[key], `${locale}.${key}`).not.toContain('6');
      }
      for (const key of numericKeys) {
        expect(dict[key], `${locale}.${key}`).toContain('6');
        expect(dict[key], `${locale}.${key}`).not.toMatch(invitationTerm);
      }
    }

    expect(ko['setup.enter_code_connect']).toBe('초대 코드');
    expect(en['setup.enter_code_connect']).toBe('Invite code');

    expect(ko['setup.enter_host_code']).toBe('초대 코드 입력');
    expect(en['setup.enter_host_code']).toBe('Enter invite code');
  });

  it('uses the approved Korean signaling health and recovery copy', () => {
    expect(ko['connect.signaling_healthy']).toBe('연결 서버 정상');
    expect(ko['connect.signaling_recovering']).toBe('다시 연결 중…');
    expect(ko['connect.signaling_failed']).toBe('연결 복구 실패');
    expect(ko['connect.signaling_recover_action']).toBe('다시 연결');
    expect(ko['connect.signaling_exhausted']).toBe(
      '연결 서버가 응답하지 않아요.\n새 참여자를 초대할 수 없어요.',
    );
    expect(ko['connect.signaling_retry']).toBe('다시 시도');
    // A state, not a "disconnect" action, on the invite button and as the title.
    expect(ko['connect.signaling_expired']).toBe('방 연결이 끝났어요');
    expect(ko['connect.signaling_rejoin']).toBe('새로 입장');
  });

  it('keeps compact player actions paired with full accessible labels', () => {
    const compactActionPairs = [
      ['player.sync_compact', 'player.sync_aria'],
      // The full name drops the visible label's ellipsis; the overlay status
      // keeps toast.yt_sync_start.
      ['player.syncing_compact', 'player.syncing_aria'],
      ['player.play_media_compact', 'player.play_media'],
      ['system_audio.stop_compact', 'system_audio.stop'],
    ] as const;

    for (const [locale, dict] of Object.entries(locales)) {
      for (const [compactKey, fullKey] of compactActionPairs) {
        const compactLabel = dict[compactKey];
        expect(compactLabel, `${locale}.${compactKey} empty copy`).toBeTruthy();
        expect(compactLabel, `${locale}.${compactKey} surrounding whitespace`).toBe(
          compactLabel.trim(),
        );
        expect(compactLabel, `${locale}.${compactKey} multiline copy`).not.toMatch(/[\r\n]/);
        expect(compactLabel, `${locale}.${compactKey} markup`).not.toMatch(/[<>]/);
        expect(dict[fullKey], `${locale}.${fullKey}`).toBeTruthy();
      }
    }
  });

  // The denied-seek toast names what is blocked. The bar's hover hint and its
  // description use the short state system_audio.sharing instead, like the sync
  // and media buttons: the hint sits on the bar itself.
  it('keeps system-audio seek feedback explicit and distinct from sync feedback', () => {
    const expected: Record<keyof typeof locales, string> = {
      ko: '시스템 오디오 공유 중에는 재생 위치를 이동할 수 없어요',
      en: "You can't seek while system audio is being shared",
      de: 'Während der Systemaudio-Freigabe ist Spulen nicht möglich',
      es: 'No puedes cambiar la posición mientras se comparte el audio del sistema',
      fr: 'Impossible de changer la position pendant le partage de l’audio système',
      id: 'Posisi pemutaran tidak dapat diubah saat audio sistem dibagikan',
      italian: 'Non puoi cambiare posizione durante la condivisione dell’audio di sistema',
      ja: 'システムオーディオの共有中は再生位置を移動できません',
      nl: 'Je kunt niet spoelen terwijl systeemaudio wordt gedeeld',
      pl: 'Podczas udostępniania dźwięku systemowego nie można przewijać',
      ptBr: 'Não é possível mudar a posição enquanto o áudio do sistema é compartilhado',
      ru: 'Нельзя перематывать во время трансляции системного звука',
      th: 'เลื่อนตำแหน่งการเล่นไม่ได้ขณะแชร์เสียงระบบ',
      tr: 'Sistem sesi paylaşılırken oynatma konumu değiştirilemez',
      vi: 'Không thể tua khi đang chia sẻ âm thanh hệ thống',
      zhHans: '共享系统音频时无法调整播放位置',
      zhHant: '分享系統音訊時無法調整播放位置',
    };

    for (const [locale, dict] of Object.entries(locales)) {
      const key = 'player.seek_unavailable_system_audio';
      const value = dict[key];
      expect(value, `${locale}.${key}`).toBe(expected[locale as keyof typeof locales]);
      expect(value, `${locale}.${key} should not reuse sync feedback`).not.toBe(
        dict['toast.sync_not_in_system_audio'],
      );
      expect(value, `${locale}.${key} should stay single-line plain text`).not.toMatch(/[\r\n<>]/);
      expect(value.length, `${locale}.${key} should stay concise`).toBeLessThanOrEqual(100);
    }
  });

  it('keeps repeated modal actions concise except for approved Korean legacy labels', () => {
    // The grant crown is named per member (connect.administrator_grant_aria);
    // revoke stays the dialog action.
    const roleActionKeys = ['common.revoke'] as const;

    for (const [locale, dict] of Object.entries(locales)) {
      const administratorRole = dict['connect.administrator_role'].toLocaleLowerCase();
      if (locale !== 'ko') {
        for (const key of roleActionKeys) {
          const label = dict[key].toLocaleLowerCase();
          expect(label, `${locale}.${key}`).not.toContain(administratorRole);
        }
      }

      expect(dict['connect.signaling_recover_action'], `${locale}.recovery action`).toBeTruthy();
      expect(dict['pro.use_this_tab'], `${locale}.PRO tab action`).toBeTruthy();
    }

    expect(en['common.revoke']).toBe('Revoke');
    expect(en['connect.signaling_recover_action']).toBe('Reconnect');
    expect(en['pro.use_this_tab']).toBe('Continue here');
    expect(ko['common.revoke']).toBe('관리자 해제');
    expect(ko['pro.use_this_tab']).toBe('여기서 계속');
    // Owner direction 2026-10-27 (hint and name copy): a noun, not -으로.
    expect(ko['common.next']).toBe('다음');
    expect(ko['common.start']).toBe('시작하기');
    expect(ko['dialog.continue']).toBe('계속하기');
    expect(ko['dialog.continue_using']).toBe('계속 사용');
    expect(ko['dialog.leave_session']).toBe('세션 나가기');
  });

  it('keeps every code-used modal action contextual and safety-distinct', () => {
    // Inventory from the actual dialog/account/connect/PRO button call sites.
    // These labels may wrap responsively, but the translation itself must stay
    // a clean action rather than carrying title/body copy or interpolation.
    const actionKeys = [
      'common.ok',
      'common.cancel',
      'common.close',
      'common.retry',
      'common.later',
      'common.refresh',
      'common.reset',
      'common.leave',
      'common.stay',
      'common.next',
      'common.start',
      'common.done',
      'common.revoke',
      'connect.signaling_recover_action',
      'connect.signaling_retry',
      'connect.signaling_rejoin',
      'connect.kick_yes',
      'dialog.got_it',
      'dialog.continue',
      'dialog.reconnect',
      'dialog.go_back',
      'dialog.session_lost_btn',
      'account.google_continue',
      'account.change_nickname',
      'account.logout',
      'account.delete_account',
      'pro.claim_login_button',
      'pro.claim_choose_account_button',
      'pro.use_this_tab',
    ] as const;
    const safetyDistinctPairs = [
      ['connect.signaling_recover_action', 'connect.signaling_retry'],
      // Joining again after expiry leaves the page and stops playback; it must
      // never read like the in-place recovery it replaces on the same button.
      ['connect.signaling_rejoin', 'connect.signaling_recover_action'],
      ['connect.signaling_rejoin', 'connect.signaling_retry'],
      ['connect.kick_yes', 'common.cancel'],
      ['account.logout', 'account.delete_account'],
      ['account.delete_account', 'common.ok'],
      ['account.delete_account', 'common.cancel'],
      ['account.delete_account', 'common.close'],
      ['pro.claim_login_button', 'common.cancel'],
      ['pro.claim_choose_account_button', 'common.cancel'],
      ['pro.use_this_tab', 'common.cancel'],
    ] as const;

    // Every shipped locale, not only the 17 imported above: a duplicate label
    // in one of the other 25 (gu once had one) must fail here too.
    expect(Object.keys(APP_DICTIONARIES)).toHaveLength(42);
    for (const [locale, dict] of Object.entries(APP_DICTIONARIES)) {
      for (const key of actionKeys) {
        const label = dict[key];
        expect(label, `${locale}.${key} surrounding whitespace`).toBe(label.trim());
        expect(label, `${locale}.${key} multiline copy`).not.toMatch(/[\r\n]/);
        expect(label, `${locale}.${key} interpolation`).not.toContain('{{');
      }

      expect(dict['account.google_continue'], `${locale}.account.google_continue`).toContain(
        'Google',
      );
      for (const [leftKey, rightKey] of safetyDistinctPairs) {
        expect(
          dict[leftKey].toLocaleLowerCase(),
          `${locale}.${leftKey} must differ from ${rightKey}`,
        ).not.toBe(dict[rightKey].toLocaleLowerCase());
      }
    }

    // Destructive and authentication actions deliberately retain their
    // explicit object/intent even though contextual role actions got shorter.
    expect(en['account.delete_account']).toBe('Delete account');
    expect(en['pro.claim_login_button']).toBe('Sign in');
    expect(en['connect.kick_yes']).toBe('Kick');
    expect(ko['account.delete_account']).toBe('계정 삭제');
    expect(ko['pro.claim_login_button']).toBe('로그인');
    expect(ko['connect.kick_yes']).toBe('내보내기');
  });

  it('describes every configurable general and audio setting in every locale', () => {
    const generalDescriptionKeys = [
      'settings.language_desc',
      'settings.theme_desc',
      'settings.ui_sounds_desc',
      'settings.sync_settings_desc',
      'settings.virtual_effects_desc',
      'settings.reverb_desc',
      'settings.eq_desc',
      'settings.surround_desc',
      'settings.bass_desc',
      'settings.exciter_desc',
    ] as const;
    const roleDescriptionKeys = [
      'settings.role_center_desc',
      'settings.role_left_desc',
      'settings.role_right_desc',
      'settings.role_subwoofer_desc',
    ] as const;

    for (const [locale, dict] of Object.entries(locales)) {
      expect(dict['settings.sync_settings'], `${locale}.settings.sync_settings`).toBeTruthy();
      for (const key of generalDescriptionKeys) {
        expect(dict[key], `${locale}.${key}`).toBeTruthy();
        expect(dict[key], `${locale}.${key} surrounding whitespace`).toBe(dict[key].trim());
        expect(dict[key], `${locale}.${key} should not contain HTML`).not.toMatch(/<[^>]*>/);
        expect(dict[key], `${locale}.${key} should stay on one line`).not.toMatch(/[\r\n]/);
      }
      for (const key of roleDescriptionKeys) {
        const value = dict[key];
        expect(value, `${locale}.${key}`).toBeTruthy();
        expect(value, `${locale}.${key} surrounding whitespace`).toBe(value.trim());
        expect(value, `${locale}.${key} should not contain HTML`).not.toMatch(/<[^>]*>/);
        expect(value, `${locale}.${key} should not contain carriage returns`).not.toContain('\r');
        const lines = value.split('\n');
        expect(lines, `${locale}.${key} should contain exactly one newline`).toHaveLength(2);
        for (const line of lines) {
          expect(line.trim(), `${locale}.${key} should have text on both lines`).not.toBe('');
        }
      }
    }

    expect(en['settings.sync_settings']).toBe('Settings sync');
    expect(en['settings.sync_settings_desc']).toContain('Devices with this setting on');
    expect(ko['settings.sync_settings']).toBe('설정 동기화');
    expect(ko['settings.sync_settings_desc']).toBe(
      '이 설정이 켜진 기기들끼리 볼륨과 음향 효과가 동기화돼요.',
    );
    expect(en['settings.virtual_effects_desc']).toBe(
      'Apply synthesized effects to the audio. This may cause heavy distortion.',
    );
    expect(ko['settings.virtual_effects_desc']).toBe(
      '음향에 합성 기술을 적용해요. 왜곡이 심해질 수 있어요.',
    );
    expect(ko['settings.role_center_desc']).toBe(
      '이 기기가 중앙 스피커 역할을 하고 있어요.\n기기를 중앙에 놓아 주세요.',
    );
    expect(ko['settings.role_left_desc']).toBe(
      '이 기기가 왼쪽 스피커 역할을 하고 있어요.\n기기를 왼쪽에 놓아 주세요.',
    );
    expect(ko['settings.role_right_desc']).toBe(
      '이 기기가 오른쪽 스피커 역할을 하고 있어요.\n기기를 오른쪽에 놓아 주세요.',
    );
    expect(ko['settings.role_subwoofer_desc']).toBe(
      '이 기기가 서브우퍼 역할을 하고 있어요.\n저음이 잘 퍼지는 곳에 놓아 주세요.',
    );
  });

  it('provides virtual-effect controls and feedback in every locale', () => {
    const settingKeys = [
      'settings.virtual_effects_title',
      'settings.virtual_effects_desc',
      'settings.virtual_effect_bass',
      'settings.virtual_effect_treble',
      'settings.virtual_effect_surround',
    ] as const;
    const toastKeys = [
      'toast.settings_sync_enabled',
      'toast.virtual_bass_on',
      'toast.virtual_bass_off',
      'toast.virtual_treble_on',
      'toast.virtual_treble_off',
      'toast.virtual_surround_on',
      'toast.virtual_surround_off',
      'toast.virtual_effects_off',
    ] as const;

    for (const [locale, dict] of Object.entries(locales)) {
      for (const key of [...settingKeys, ...toastKeys]) {
        const value = dict[key];
        expect(value, `${locale}.${key}`).toBeTruthy();
        expect(value, `${locale}.${key} surrounding whitespace`).toBe(value.trim());
        expect(value, `${locale}.${key} should stay on one line`).not.toMatch(/[\r\n]/);
        expect(value, `${locale}.${key} should not contain HTML`).not.toMatch(/<[^>]*>/);
        expect(value, `${locale}.${key} interpolation`).not.toContain('{{');
      }
    }

    expect(en['settings.virtual_effects_title']).toBe('Virtual effects');
    expect(en['settings.virtual_effect_bass']).toBe('Bass');
    expect(en['settings.virtual_effect_treble']).toBe('Treble');
    expect(en['settings.virtual_effect_surround']).toBe('Surround');
    expect(en['toast.settings_sync_enabled']).toBe('Settings sync is on');
    expect(en['toast.virtual_bass_on']).toBe('Virtual bass is on');
    expect(en['toast.virtual_bass_off']).toBe('Virtual bass is off');
    expect(en['toast.virtual_treble_on']).toBe('Virtual treble is on');
    expect(en['toast.virtual_treble_off']).toBe('Virtual treble is off');
    expect(en['toast.virtual_surround_on']).toBe('Virtual surround is on');
    expect(en['toast.virtual_surround_off']).toBe('Virtual surround is off');
    expect(en['toast.virtual_effects_off']).toBe('All virtual effects are off');

    expect(ko['settings.virtual_effects_title']).toBe('가상 효과');
    expect(ko['settings.virtual_effect_bass']).toBe('베이스');
    expect(ko['settings.virtual_effect_treble']).toBe('트레블');
    expect(ko['settings.virtual_effect_surround']).toBe('서라운드');
    expect(ko['toast.settings_sync_enabled']).toBe('설정 동기화가 켜져 있어요');
    expect(ko['toast.virtual_bass_on']).toBe('가상 베이스가 켜졌어요');
    expect(ko['toast.virtual_bass_off']).toBe('가상 베이스가 꺼졌어요');
    expect(ko['toast.virtual_treble_on']).toBe('가상 트레블이 켜졌어요');
    expect(ko['toast.virtual_treble_off']).toBe('가상 트레블이 꺼졌어요');
    expect(ko['toast.virtual_surround_on']).toBe('가상 서라운드가 켜졌어요');
    expect(ko['toast.virtual_surround_off']).toBe('가상 서라운드가 꺼졌어요');
    expect(ko['toast.virtual_effects_off']).toBe('모든 가상 효과가 꺼졌어요');
  });

  it('explains synchronized audio authority explicitly in every locale without toast truncation', () => {
    const key = 'toast.settings_sync_admin_required' as const;
    const expected: Record<keyof typeof locales, string> = {
      ko: '설정 동기화가 켜져 있어요\n내 기기만 바꾸려면 설정에서 꺼 주세요',
      en: 'Settings sync is on\nFor this device only, turn it off in Settings',
      de: 'Die Einstellungssynchronisierung ist aktiviert\nNur für dieses Gerät: in den Optionen ausschalten',
      es: 'La sincronización de ajustes está activada\nPara este dispositivo, apágala en Ajustes',
      fr: 'La synchronisation des réglages est activée\nSur cet appareil : désactivez-la dans Réglages',
      id: 'Sinkronisasi pengaturan aktif\nKhusus perangkat ini, matikan di Pengaturan',
      italian:
        'La sincronizzazione delle impostazioni è attiva\nPer questo dispositivo disattivala dalle Opzioni',
      ja: '設定の同期がオンです\nこのデバイスだけ変更するには、設定でオフにしてください',
      nl: 'Instellingensynchronisatie staat aan\nZet uit in Opties voor alleen dit apparaat',
      pl: 'Synchronizacja ustawień jest włączona\nTylko na tym urządzeniu: wyłącz ją w Ustawieniach',
      ptBr: 'A sincronização de configurações está ativada\nSó neste dispositivo: desative em Ajustes',
      ru: 'Синхронизация настроек включена\nДля этого устройства отключите её в Настройках',
      th: 'เปิดการซิงก์การตั้งค่าอยู่\nเปลี่ยนเฉพาะอุปกรณ์นี้ได้โดยปิดในการตั้งค่า',
      tr: "Ayar senkronizasyonu açık\nSadece bu cihaz için Ayarlar'dan kapat",
      vi: 'Đồng bộ cài đặt đang bật\nĐể chỉ đổi thiết bị này, hãy tắt trong Cài đặt',
      zhHans: '设置同步已开启\n只想更改此设备，请在设置中关闭',
      zhHant: '設定同步已開啟\n只想變更此裝置，請在設定中關閉',
    };

    for (const locale of Object.keys(locales) as Array<keyof typeof locales>) {
      const value = locales[locale][key];
      expect(value, `${locale}.${key}`).toBe(expected[locale]);
      expect(value, `${locale}.${key} surrounding whitespace`).toBe(value.trim());
      expect(value, `${locale}.${key} should not contain HTML`).not.toMatch(/<[^>]*>/);
      expect(value, `${locale}.${key} interpolation`).not.toContain('{{');

      const lines = value.split('\n');
      expect(lines, `${locale}.${key} line count`).toHaveLength(2);
      expect(
        lines.every((line) => Array.from(line).length <= 50),
        `${locale}.${key} must fit the toast formatter`,
      ).toBe(true);

      if (locale !== 'en') {
        expect(value, `${locale}.${key} must not fall back to English`).not.toBe(en[key]);
      }
    }
  });

  it('provides plain-text subwoofer placement guidance in every locale', () => {
    const key = 'role.subwoofer_placement' as const;
    for (const [locale, dict] of Object.entries(locales)) {
      const value = dict[key];
      expect(value, `${locale}.${key}`).toBeTruthy();
      expect(value, `${locale}.${key} surrounding whitespace`).toBe(value.trim());
      expect(value, `${locale}.${key} should stay on one line`).not.toMatch(/[\r\n]/);
      expect(value, `${locale}.${key} should not contain HTML`).not.toMatch(/<[^>]*>/);
    }

    expect(en[key]).toBe('Place the device where the bass carries well');
    expect(ko[key]).toBe('저음이 잘 퍼지는 곳에 놓아 주세요');
  });

  it('uses one consistent Korean honorific form for presence messages', () => {
    expect(ko['chat.peer_connected']).toBe('{{name}} 님이 입장했어요');
    expect(ko['chat.peer_disconnected']).toBe('{{name}} 님이 퇴장했어요');
  });

  it('{{param}} placeholders match between ko and every locale', () => {
    const paramRe = /\{\{(\w+)\}\}/g;
    const mismatched: string[] = [];

    for (const [locale, dict] of Object.entries(locales)) {
      for (const key of koKeys) {
        const koVal = ko[key as keyof typeof ko] || '';
        const localeVal = dict[key as keyof typeof dict] || '';

        const koParams = [...koVal.matchAll(paramRe)].map((m) => m[1]).sort();
        const localeParams = [...localeVal.matchAll(paramRe)].map((m) => m[1]).sort();

        if (JSON.stringify(koParams) !== JSON.stringify(localeParams)) {
          mismatched.push(
            `${locale}.${key}: ko=${koParams.join(',')} ${locale}=${localeParams.join(',')}`,
          );
        }
      }
    }

    expect(mismatched).toEqual([]);
  });

  it('names the selected physical device in every kick confirmation message', () => {
    expect(ko['connect.kick_message']).toBe('{{name}}를 내보낼까요?');
    for (const [locale, dict] of Object.entries(locales)) {
      expect(dict['connect.kick_message'], `${locale}.connect.kick_message`).toContain('{{name}}');
    }
  });

  it('HTML tag sequences match Korean in every locale', () => {
    const tagRe = /<\/?([a-z][\w:-]*)\b[^>]*>/gi;
    const tagSequence = (value: string): string[] =>
      [...value.matchAll(tagRe)]
        .filter((match) => match[1].toLowerCase() !== 'bdi')
        .map((match) => {
          const raw = match[0];
          const name = match[1].toLowerCase();
          return raw.startsWith('</') ? `</${name}>` : `<${name}>`;
        });
    const mismatched: string[] = [];

    for (const [locale, dict] of Object.entries(locales)) {
      for (const key of koKeys) {
        const koVal = ko[key as keyof typeof ko] || '';
        const localeVal = dict[key as keyof typeof dict] || '';
        const koTags = tagSequence(koVal);
        const localeTags = tagSequence(localeVal);

        if (JSON.stringify(koTags) !== JSON.stringify(localeTags)) {
          mismatched.push(
            `${locale}.${key}: ko=${koTags.join(' ')} ${locale}=${localeTags.join(' ')}`,
          );
        }
      }
    }

    expect(mismatched).toEqual([]);
  });

  it('intentional line breaks match English in every translated locale', () => {
    const newlineSequence = (value: string): string[] => value.match(/\n/g) || [];
    const mismatched: string[] = [];

    for (const [locale, dict] of Object.entries(locales)) {
      // Korean and English are jointly authored sources and occasionally use
      // different line wrapping. All other locale files are translated from
      // the English reference and must preserve its intentional toast/dialog
      // breaks.
      if (locale === 'ko' || locale === 'en') continue;
      for (const key of koKeys) {
        const enNewlines = newlineSequence(en[key as keyof typeof en] || '');
        const localeNewlines = newlineSequence(dict[key as keyof typeof dict] || '');
        // A line under a field this locale says in one sentence stays on one
        // line (helpers/one-sentence-under-field.ts).
        const expected = isOneSentenceUnderField(LOCALE_CODES[locale] ?? locale, key)
          ? 0
          : enNewlines.length;

        if (expected !== localeNewlines.length) {
          mismatched.push(
            `${locale}.${key}: en=${enNewlines.length} expected=${expected} ${locale}=${localeNewlines.length}`,
          );
        }
      }
    }

    expect(mismatched).toEqual([]);
  });

  it('functional HTML attributes match Korean in every locale', () => {
    const attrRe = /\b(?:href|target|rel|class|style|data-[\w-]+)=(?:"[^"]*"|'[^']*')/g;
    const attributes = (value: string): string[] => (value.match(attrRe) || []).sort();
    const mismatched: string[] = [];

    for (const [locale, dict] of Object.entries(locales)) {
      for (const key of koKeys) {
        const koAttrs = attributes(ko[key as keyof typeof ko] || '');
        const localeAttrs = attributes(dict[key as keyof typeof dict] || '');

        if (JSON.stringify(koAttrs) !== JSON.stringify(localeAttrs)) {
          mismatched.push(`${locale}.${key}`);
        }
      }
    }

    expect(mismatched).toEqual([]);
  });

  it('keeps slash-command names executable in every locale', () => {
    const commandKeys = koKeys.filter((key) => key.startsWith('chat.cmd_u_'));
    const mismatched: string[] = [];

    for (const [locale, dict] of Object.entries(locales)) {
      for (const key of commandKeys) {
        const englishCommand = en[key as keyof typeof en].match(/^\/\w+/)?.[0];
        const localized = dict[key as keyof typeof dict] || '';
        if (englishCommand && !localized.startsWith(englishCommand)) {
          mismatched.push(`${locale}.${key}: expected ${englishCommand}`);
        }
      }
    }

    expect(mismatched).toEqual([]);
  });

  it('says that /mute and /unmute hold for a participant, as their usage does', () => {
    expect(ko['chat.cmd_d_mute']).toBe('참여자 채팅 금지');
    expect(ko['chat.cmd_d_unmute']).toBe('참여자 채팅 금지 해제');
    for (const [locale, dict] of Object.entries(APP_DICTIONARIES)) {
      // A description may inflect the word, and Arabic may join its article.
      const participant = dict['chat.cmd_u_mute'].match(/\[(?:ال)?(.+)\]/u)![1]!;
      const stem = Array.from(participant.toLowerCase()).slice(0, 4).join('');
      expect(dict['chat.cmd_d_mute'].toLowerCase(), locale).toContain(stem);
      // These three lift "the mute" and name nobody.
      if (['ja', 'zh-hans', 'zh-hant'].includes(locale)) continue;
      expect(dict['chat.cmd_d_unmute'].toLowerCase(), locale).toContain(stem);
    }
  });

  it('preserves all-caps status labels in scripts that support letter case', () => {
    const caseBearingLocales = { en, de, es, fr, id, italian, nl, pl, ptBr, ru, tr, vi };
    const keys = ['youtube.tap_to_play', 'chat.system_sender'] as const;
    const mismatched: string[] = [];

    for (const [locale, dict] of Object.entries(caseBearingLocales)) {
      for (const key of keys) {
        if (/\p{Ll}/u.test(dict[key])) mismatched.push(`${locale}.${key}: ${dict[key]}`);
      }
    }

    expect(mismatched).toEqual([]);
  });

  it('describes system-audio support as computer Chromium support, not desktop hardware', () => {
    const desktopHardwareTerms = /desktop|데스크톱|デスクトップ|桌面|เดสก์ท็อป|masaüstü|настольн/i;
    const keys = ['system_audio.desktop_only', 'player.play_media_action_html'] as const;

    for (const [locale, dict] of Object.entries(locales)) {
      for (const key of keys) {
        expect(dict[key], `${locale}.${key}`).toMatch(/Chrom(?:e|ium)/i);
        expect(dict[key], `${locale}.${key}`).not.toMatch(desktopHardwareTerms);
      }
    }
    expect(en['system_audio.desktop_only']).toBe(
      'Only available on computers using a Chromium-based browser (Chrome, Edge, etc.)',
    );
    expect(ko['system_audio.desktop_only']).toBe(
      '컴퓨터의 Chrome 계열 브라우저(Chrome, Edge 등)에서만 사용할 수 있어요',
    );
  });

  it('describes the subwoofer low-pass control as cutoff, not a full crossover', () => {
    const crossoverTerms = /crossover|croisement|cruce|кроссов|分频|分頻|ครอสโอเวอร์/i;
    const keys = ['settings.subwoofer_adjust', 'settings.subwoofer_cutoff'] as const;

    for (const [locale, dict] of Object.entries(locales)) {
      for (const key of keys) {
        expect(dict[key], `${locale}.${key}`).not.toMatch(crossoverTerms);
      }
    }
    // Sentence case, like every other accessible name (hint and name copy).
    expect(en['settings.subwoofer_cutoff']).toBe('Subwoofer cutoff frequency');
    expect(ko['settings.subwoofer_cutoff']).toBe('서브우퍼 컷오프 주파수');
  });

  it('no machine-translation protection tokens remain in locale values', () => {
    const tokenRe = /\b(?:QZX|ZXQ|ZZQ|QQZ)\w*\b/;
    const leftovers: string[] = [];

    for (const [locale, dict] of Object.entries(locales)) {
      for (const [key, value] of Object.entries(dict)) {
        if (tokenRe.test(value)) {
          leftovers.push(`${locale}.${key}: ${value}`);
        }
      }
    }

    expect(leftovers).toEqual([]);
  });

  it('keeps protected contact literals intact in legal copy', () => {
    const badLegalCopy: string[] = [];

    for (const [locale, dict] of Object.entries(locales)) {
      const legal = dict['legal.content_html' as keyof typeof dict] || '';
      const emailTexts = [...legal.matchAll(/>([^<>@]*@[\w.-]+)<\/a>/g)].map((match) => match[1]);

      if (
        !legal.includes('mailto:contact@musixquare.com') ||
        !legal.includes('data-copy-email="contact@musixquare.com"') ||
        emailTexts.some((email) => email !== 'contact@musixquare.com')
      ) {
        badLegalCopy.push(`${locale}: ${emailTexts.join(',') || '(no visible email)'}`);
      }
    }

    expect(badLegalCopy).toEqual([]);
  });

  it('keeps localized room-mode privacy summaries separate and linked to the full policy', () => {
    const badLegalCopy: string[] = [];

    for (const [locale, dict] of Object.entries(locales)) {
      const legal = dict['legal.content_html' as keyof typeof dict] || '';
      const standardMarker = '<span data-legal-standard-storage>';
      const proMarker = '<span data-legal-pro-storage>';
      const standardMarkerCount = legal.match(/data-legal-standard-storage/g)?.length ?? 0;
      const proMarkerCount = legal.match(/data-legal-pro-storage/g)?.length ?? 0;
      const standardStart = legal.indexOf(standardMarker);
      const standardEnd = legal.indexOf('</span>', standardStart);
      const proStart = legal.indexOf(proMarker);
      const proEnd = legal.indexOf('</span>', proStart);
      const privacyLinkIndex = legal.indexOf('<a href="/privacy"');
      const standardCopy = legal.slice(standardStart + standardMarker.length, standardEnd);
      const proCopy = legal.slice(proStart + proMarker.length, proEnd);

      if (
        standardMarkerCount !== 1 ||
        proMarkerCount !== 1 ||
        standardStart < 0 ||
        standardEnd <= standardStart ||
        proStart <= standardEnd ||
        proEnd <= proStart ||
        privacyLinkIndex <= proEnd ||
        standardCopy.trim().length < 30 ||
        proCopy.trim().length < 30 ||
        standardCopy === proCopy ||
        standardCopy.includes('<') ||
        proCopy.includes('<') ||
        !standardCopy.includes('Cloudflare') ||
        !standardCopy.includes('24') ||
        !proCopy.includes('Cloudflare') ||
        proCopy.includes('24') ||
        !proCopy.includes('PRO') ||
        standardCopy.includes('PRO')
      ) {
        badLegalCopy.push(locale);
      }
    }

    expect(badLegalCopy).toEqual([]);
    expect(ko['legal.content_html']).toContain(
      '<span data-legal-standard-storage>같은 네트워크에서는 세션 콘텐츠 대부분이 기기끼리 직접 전송돼요. 시그널링 서버는 방 운영·인증·재연결 정보만 잠시 처리하고, 원격·대규모 세션 일부 데이터는 Cloudflare를 거쳐요. 원격 파일은 Cloudflare 비공개 저장소에 최대 24시간 임시 보관되어 방 참여자에게만 한시적 다운로드가 허용돼요. MUSIXQUARE는 서비스 제공·운영·보안 외 목적으로 데이터를 열람·분석·보관하지 않아요.</span>',
    );
    expect(ko['legal.content_html']).toContain(
      '<span data-legal-pro-storage>PRO 방 운영에 필요한 세션·멤버·재생목록·재생·업로드 상태는 Cloudflare에 저장돼요. 재생목록 원본 파일은 Cloudflare 비공개 저장소에 보관되며, 방 참여자만 짧게 유효한 주소로 내려받을 수 있어요. 파일은 방 관리자가 재생목록에서 삭제하거나 운영자가 방 데이터를 삭제하면 말소돼요. MUSIXQUARE는 서비스 제공·운영·보안 외 목적으로 데이터를 열람·분석·보관하지 않아요.</span>',
    );
    expect(en['legal.content_html']).toContain(
      '<span data-legal-standard-storage>On the same network, most session content goes directly between devices. The signaling server only briefly processes room operation, authentication and reconnection data; some remote or large-session data goes via Cloudflare. Remote files are held for up to 24 hours in private Cloudflare storage; only room participants get temporary download access. MUSIXQUARE accesses, analyzes, or retains data only to provide, run, and secure the service.</span>',
    );
    expect(en['legal.content_html']).toContain(
      '<span data-legal-pro-storage>PRO rooms store on Cloudflare the session, member, playlist, playback, and upload state needed for operation. Original playlist files stay in private Cloudflare storage; only room participants can download them via short-lived URLs. Files are erased when a room administrator removes them from the playlist or the operator deletes the room data. MUSIXQUARE accesses, analyzes, or retains data only to provide, run, and secure the service.</span>',
    );
    expect(ko['share.remote.uploading']).toBe('파일을 업로드하고 있어요...');
    expect(en['share.remote.uploading']).toBe('Uploading file...');
  });

  it('keeps optional-account and deletion copy present in every locale', () => {
    const deletionContract: Record<keyof typeof locales, { authority: RegExp; retention: RegExp }> =
      {
        ko: { authority: /권한/, retention: /보관/ },
        en: { authority: /permissions/, retention: /retention/ },
        de: { authority: /Raumrechte/, retention: /Aufbewahrung/ },
        es: { authority: /permisos/, retention: /conservación/ },
        fr: { authority: /droits/, retention: /conservation/ },
        id: { authority: /izin/, retention: /penyimpanan/ },
        italian: { authority: /permessi/, retention: /conservazione/ },
        ja: { authority: /権限/, retention: /保存方針/ },
        nl: { authority: /kamerrechten/, retention: /bewaarbeleid/ },
        pl: { authority: /uprawnienia/, retention: /przechowywania/ },
        ptBr: { authority: /permissões/, retention: /retenção/ },
        ru: { authority: /права/, retention: /хранения/ },
        th: { authority: /สิทธิ์/, retention: /เก็บรักษา/ },
        tr: { authority: /izinlerin/, retention: /saklama/ },
        vi: { authority: /quyền/, retention: /lưu giữ/ },
        zhHans: { authority: /权限/, retention: /保留政策/ },
        zhHant: { authority: /權限/, retention: /保留政策/ },
      };
    const incomplete: string[] = [];

    for (const [locale, dict] of Object.entries(locales)) {
      const login = dict['account.login_message' as keyof typeof dict] || '';
      const deletion = dict['account.delete_confirm_message' as keyof typeof dict] || '';
      const terms = dict['account.terms' as keyof typeof dict] || '';
      const privacy = dict['account.privacy' as keyof typeof dict] || '';
      if (
        login.trim().length < 20 ||
        !login.includes('Google') ||
        deletion.trim().length < 20 ||
        Array.from(deletion).length > 350 ||
        !deletionContract[locale as keyof typeof locales].authority.test(deletion) ||
        !deletionContract[locale as keyof typeof locales].retention.test(deletion) ||
        terms.trim().length === 0 ||
        privacy.trim().length === 0
      ) {
        incomplete.push(locale);
      }
    }

    expect(incomplete).toEqual([]);
    expect(en['account.login_message']).toBe(
      'Sign in with Google to keep your nickname across rooms. You can continue without signing in.',
    );
    expect(ko['account.login_message']).toBe(
      'Google로 로그인하면 다른 방에서도 닉네임을 유지할 수 있어요. 로그인 없이도 계속 이용할 수 있어요.',
    );
    // The last step before an owned PRO room closes for everyone must say so.
    for (const [locale, dict] of Object.entries(APP_DICTIONARIES)) {
      expect(dict['account.delete_confirm_message'], locale).toContain('PRO');
    }
    expect(en['account.delete_confirm_message']).toBe(
      "Your nickname, sign-in sessions, listening stats, and account-linked room permissions will be deleted. If you own a PRO room, it closes for everyone right away and you can't reopen it yourself. Content shared in a room follows that room's retention policy.",
    );
    expect(ko['account.delete_confirm_message']).toBe(
      '닉네임, 로그인 세션, 감상 기록, 계정에 연결된 방 권한이 삭제돼요. PRO 방을 소유하고 있다면 그 방도 모두에게 바로 닫히고, 직접 다시 열 수 없어요. 방에 공유한 콘텐츠는 해당 방의 보관 정책을 따라요.',
    );
  });

  it('keeps the account locale key and placeholder contract explicit', () => {
    const accountKeys = koKeys.filter((key) => key.startsWith('account.'));
    expect(accountKeys).toEqual([
      'account.login_title',
      'account.login_cancelled',
      'account.login_failed',
      'account.login_popup_blocked',
      'account.session_ended',
      'account.welcome_back',
      'account.login_message',
      'account.login_message_nickname',
      'account.google_continue',
      'account.terms',
      'account.privacy',
      'account.unavailable',
      'account.still_unavailable',
      'account.account_title',
      'account.stats_sessions_label',
      'account.stats_listening_label',
      'account.stats_tracks_label',
      'account.stats_count_value',
      'account.stats_seconds_value',
      'account.stats_minutes_value',
      'account.stats_hours_minutes_value',
      'account.change_nickname',
      'account.logout',
      'account.delete_account',
      'account.nickname_title',
      'account.nickname_message',
      'account.nickname_placeholder',
      'account.nickname_hint',
      'account.nickname_required',
      'account.nickname_whitespace',
      'account.nickname_taken',
      'account.nickname_saved',
      'account.action_failed',
      'account.logout_failed',
      'account.delete_confirm_title',
      'account.delete_confirm_message',
      'account.deleting',
      'account.delete_pending',
      'account.deleted',
      'account.delete_failed',
    ]);

    const placeholders = (value: string): string[] =>
      [...value.matchAll(/\{\{(\w+)\}\}/g)].map((match) => match[1]).sort();
    for (const [locale, dict] of Object.entries(locales)) {
      expect(
        accountKeys.filter((key) => !(key in dict)),
        `${locale} account keys`,
      ).toEqual([]);
      for (const key of accountKeys) {
        expect(placeholders(dict[key as keyof typeof dict] || ''), `${locale}.${key}`).toEqual(
          placeholders(ko[key as keyof typeof ko] || ''),
        );
      }
    }

    expect(ko['account.stats_sessions_label']).toBe('참여한 세션');
    expect(ko['account.stats_listening_label']).toBe('감상 시간');
    expect(ko['account.stats_tracks_label']).toBe('재생한 미디어');
    expect(ko['account.stats_hours_minutes_value']).toBe('{{hours}}시간 {{minutes}}분');
  });
});

describe('PRO PIN membership and removal copy', () => {
  const NEW_KEYS = [
    'pro.pin_enable_title',
    'pro.pin_change_message',
    'pro.pin_enabled',
    'pro.pin_members_title',
    'pro.pin_members_keep',
    'pro.pin_members_keep_detail',
    'pro.pin_members_reenter',
    'pro.pin_members_reenter_detail',
    'pro.pin_enabled_removed_title',
    'pro.pin_enabled_removed_message',
    'pro.pin_changed_removed_title',
    'pro.pin_changed_removed_message',
    'pro.pin_owner_removed_message',
    'pro.removed_title',
    'pro.removed_message',
    'pro.device_removed_message',
  ] as const;
  const dictionaries = APP_DICTIONARIES as Readonly<Record<string, Record<string, string>>>;

  it('covers all 42 locales with a real, single-line translation of every key', () => {
    expect(Object.keys(dictionaries)).toHaveLength(42);
    for (const [locale, dict] of Object.entries(dictionaries)) {
      for (const key of NEW_KEYS) {
        const value = dict[key];
        expect(value, `${locale}.${key}`).toBeTruthy();
        expect(value!.trim(), `${locale}.${key}`).toBe(value);
        expect(value, `${locale}.${key}`).not.toMatch(/\n|\{\{|PRO/);
        // Only the 8-digit PIN instruction may carry a digit.
        if (key !== 'pro.pin_change_message') {
          expect(value, `${locale}.${key}`).not.toMatch(/\p{Nd}/u);
        }
        if (locale !== 'en') {
          expect(value, `${locale}.${key} must not fall back to English`).not.toBe(en[key]);
        }
      }
      expect(dict['pro.pin_members_keep'], `${locale} choice labels`).not.toBe(
        dict['pro.pin_members_reenter'],
      );
      expect(dict['pro.pin_members_keep_detail'], `${locale} choice details`).not.toBe(
        dict['pro.pin_members_reenter_detail'],
      );
      expect(dict['pro.pin_enable_title'], `${locale} enable vs change title`).not.toBe(
        dict['pro.pin_change_title'],
      );
      expect(dict['pro.removed_message'], `${locale} kick vs device copy`).not.toBe(
        dict['pro.device_removed_message'],
      );
    }
  });

  it('pins the approved English and Korean copy', () => {
    expect(NEW_KEYS.map((key) => en[key])).toEqual([
      'Set room password',
      'Set a new 8-digit password.',
      'Room password set',
      'What should happen to current participants?',
      'Keep everyone',
      'Only devices that rejoin or join for the first time need to enter the password.',
      'Everyone rejoins',
      "Everyone has to join again, including your other devices. Recommended for removing people you don't know all at once.",
      'Room password set',
      'The room owner set a password for this room. Enter it to rejoin.',
      'Room password changed',
      'The room owner changed the room password. Enter the new password to rejoin.',
      // Shown under both titles above, so it is true for a first password too.
      'A new room password was set on another of your devices, so this device left the room too. As the room owner, you can rejoin without the password.',
      'Removed from this room',
      'The room owner or an administrator removed you from this room.',
      'Another device signed in to your account disconnected this device from the room.',
    ]);
    expect(NEW_KEYS.map((key) => ko[key])).toEqual([
      '방 암호 설정',
      '새 8자리 암호를 설정해 주세요.',
      '방 암호를 설정했어요',
      '현재 참여자를 어떻게 할까요?',
      '그대로 두기',
      '다시 입장하거나, 새로 참여하는 기기만 암호를 입력하면 돼요.',
      '모두 재입장',
      '내 다른 기기까지 모두 다시 들어와야 해요. 모르는 사람들을 한 번에 내보내려면 이 방식을 추천해요.',
      '방 암호가 설정됐어요',
      '방 소유자가 방 암호를 설정했어요. 암호를 입력하면 다시 들어올 수 있어요.',
      '방 암호가 바뀌었어요',
      '방 소유자가 방 암호를 바꿨어요. 새 암호를 입력하면 다시 들어올 수 있어요.',
      '내 다른 기기에서 방 암호를 새로 설정해서 이 기기도 방에서 나왔어요. 방 소유자는 암호 없이 다시 들어올 수 있어요.',
      '방에서 내보내졌어요',
      '방 소유자나 관리자가 이 방에서 내보냈어요.',
      '내 계정으로 로그인한 다른 기기에서 이 기기의 연결을 끊었어요.',
    ]);
    // PRO copy names the room owner and administrators, never the standard
    // room's host ("방장") or its forced-kick wording ("강제퇴장").
    for (const key of NEW_KEYS) expect(ko[key]).not.toMatch(/방장|강제퇴장/);
  });

  it('no longer tells the owner that every PIN change makes everyone rejoin', () => {
    for (const [locale, dict] of Object.entries(dictionaries)) {
      // Each locale's PIN instruction is now exactly one sentence.
      const value = dict['pro.pin_change_message']!;
      expect(value.split(/[.。．।۔]\s*(?=\S)/u), locale).toHaveLength(1);
    }
  });

  it('labels the two-step PIN dialog actions in every locale and drops the in-dialog legend', () => {
    const STEP_KEYS = ['dialog.step_next', 'dialog.step_back'] as const;
    for (const [locale, dict] of Object.entries(dictionaries)) {
      expect(dict, `${locale} legend removed`).not.toHaveProperty(['pro.pin_members_legend']);
      for (const key of STEP_KEYS) {
        const value = dict[key];
        expect(value, `${locale}.${key}`).toBeTruthy();
        expect(value!.trim(), `${locale}.${key}`).toBe(value);
        expect(value, `${locale}.${key}`).not.toMatch(/\n|\{\{|\p{Nd}/u);
        if (locale !== 'en') expect(value, `${locale}.${key}`).not.toBe(en[key]);
      }
      expect(dict['dialog.step_next'], `${locale} next vs back`).not.toBe(dict['dialog.step_back']);
    }
    // The owner's approved Korean step actions are the bare "다음" / "이전",
    // not the onboarding's "다음으로" / "이전 설명".
    expect(STEP_KEYS.map((key) => ko[key])).toEqual(['다음', '이전']);
    expect(STEP_KEYS.map((key) => en[key])).toEqual(['Next', 'Back']);
  });
});

describe('Standard-room owner PIN copy', () => {
  const STANDARD_KEYS = [
    'connect.pin_enabled_removed_message',
    'connect.pin_changed_removed_message',
    'connect.room_password_apply_pending',
  ] as const;
  const REMOVED_KEYS = [
    'connect.room_password_set',
    'connect.room_password_input_aria',
    'connect.room_password_refresh_aria',
    'connect.room_password_off',
    'connect.room_password_pending',
    'connect.room_password_enabled',
  ];
  const dictionaries = APP_DICTIONARIES as Readonly<Record<string, Record<string, string>>>;

  it('covers all 42 locales with real, single-line copy distinct from the PRO notices', () => {
    expect(Object.keys(dictionaries)).toHaveLength(42);
    for (const [locale, dict] of Object.entries(dictionaries)) {
      for (const key of STANDARD_KEYS) {
        const value = dict[key];
        expect(value, `${locale}.${key}`).toBeTruthy();
        expect(value!.trim(), `${locale}.${key}`).toBe(value);
        expect(value, `${locale}.${key}`).not.toMatch(/\n|\{\{|PRO|\p{Nd}|[—–]/u);
        if (locale !== 'en') {
          expect(value, `${locale}.${key} must not fall back to English`).not.toBe(en[key]);
        }
      }
      // Standard rooms name the host; PRO keeps the room owner and administrators.
      expect(dict['connect.pin_enabled_removed_message'], locale).not.toBe(
        dict['pro.pin_enabled_removed_message'],
      );
      expect(dict['connect.pin_changed_removed_message'], locale).not.toBe(
        dict['pro.pin_changed_removed_message'],
      );
      expect(dict['connect.pin_enabled_removed_message'], locale).not.toBe(
        dict['connect.pin_changed_removed_message'],
      );
      // The array form: a dotted string would be read as a nested path.
      for (const key of REMOVED_KEYS)
        expect(dict, `${locale} drops ${key}`).not.toHaveProperty([key]);
    }
  });

  it('pins the approved Korean and English copy with the host wording', () => {
    expect(STANDARD_KEYS.map((key) => ko[key])).toEqual([
      '방장이 방 암호를 설정했어요. 암호를 입력하면 다시 들어올 수 있어요.',
      '방장이 방 암호를 바꿨어요. 새 암호를 입력하면 다시 들어올 수 있어요.',
      '연결이 회복되면 새 암호가 적용돼요',
    ]);
    expect(STANDARD_KEYS.map((key) => en[key])).toEqual([
      'The host set a room password. Enter it to join again.',
      'The host changed the room password. Enter the new password to join again.',
      'The new password will apply once the connection recovers',
    ]);
    expect(ko['connect.pin_enabled_removed_message']).not.toMatch(/소유자|강제퇴장/);
    expect(ko['connect.pin_changed_removed_message']).not.toMatch(/소유자|강제퇴장/);
  });

  it('names each locale host term from its standard-room kick copy', () => {
    // Spot-check locales whose host term differs from the PRO room owner.
    const hostTerms: Record<string, string> = {
      ko: '방장',
      en: 'host',
      de: 'Host',
      fr: 'hôte',
      es: 'anfitrión',
      ja: 'ホスト',
      ru: 'Хост',
      'pt-br': 'anfitrião',
    };
    for (const [locale, term] of Object.entries(hostTerms)) {
      expect(dictionaries[locale]!['connect.kicked_message'], locale).toContain(term);
      for (const key of [
        'connect.pin_enabled_removed_message',
        'connect.pin_changed_removed_message',
      ]) {
        expect(dictionaries[locale]![key], `${locale}.${key}`).toContain(term);
      }
    }
  });
});

describe('Playlist selection copy', () => {
  const dictionaries = APP_DICTIONARIES as Readonly<Record<string, Record<string, string>>>;
  /**
   * The delete wording each locale used when the minus was named "Select
   * {{title}} for deletion". The minus also picks tracks to move or copy, so
   * neither its name nor its hint may say delete.
   */
  const RETIRED_DELETION_WORDS: Readonly<Record<string, string>> = {
    ar: 'حذف',
    bg: 'изтрива',
    bn: 'মুছে',
    cs: 'smaz',
    da: 'slet',
    de: 'lösch',
    el: 'διαγραφ',
    en: 'delet',
    es: 'elimin',
    fa: 'حذف',
    fi: 'poist',
    fil: 'delete',
    fr: 'suppr',
    gu: 'કાઢી',
    he: 'מחיק',
    hi: 'मिटा',
    hu: 'törl',
    id: 'hapus',
    it: 'elimin',
    ja: '削除',
    kn: 'ಅಳಿಸ',
    ko: '삭제',
    ml: 'ഇല്ലാതാക്ക',
    mr: 'हटव',
    ms: 'padam',
    nb: 'slett',
    nl: 'verwijder',
    pa: 'ਮਿਟਾ',
    pl: 'usun',
    'pt-br': 'exclu',
    ro: 'șterg',
    ru: 'удал',
    sv: 'borttag',
    ta: 'நீக்குவ',
    te: 'తొలగ',
    th: 'ลบ',
    tr: 'sil',
    uk: 'видал',
    ur: 'حذف',
    vi: 'xóa',
    'zh-hans': '删除',
    'zh-hant': '刪除',
  };
  const RETIRED_KEYS = [
    'playlist.select_for_deletion',
    'playlist.deselect_for_deletion',
    'playlist.remove_title',
    'playlist.delete_selected',
  ];

  it('pins the approved Korean and English name and hint', () => {
    expect([ko['playlist.select_track'], ko['playlist.select_mode_hint']]).toEqual([
      '{{title}} 선택',
      '이 트랙을 선택하고 선택 모드로 들어가기',
    ]);
    expect([en['playlist.select_track'], en['playlist.select_mode_hint']]).toEqual([
      'Select {{title}}',
      'Select this track and enter selection mode',
    ]);
  });

  it('gives every locale a neutral, single-line name and mode hint', () => {
    expect(Object.keys(dictionaries)).toHaveLength(42);
    expect(Object.keys(RETIRED_DELETION_WORDS).sort()).toEqual(Object.keys(dictionaries).sort());
    for (const [locale, dict] of Object.entries(dictionaries)) {
      const name = dict['playlist.select_track'];
      const hint = dict['playlist.select_mode_hint'];
      expect(name, `${locale} name`).toBeTruthy();
      expect(hint, `${locale} hint`).toBeTruthy();
      // The name carries the track title once; the hint is one shared phrase.
      expect(name!.match(/\{\{\w+\}\}/g), `${locale} name`).toEqual(['{{title}}']);
      expect(hint, `${locale} hint`).not.toMatch(/\{\{/);
      for (const value of [name!, hint!]) {
        expect(value.trim(), locale).toBe(value);
        // A name and a hint are phrases: one line and no closing period.
        expect(value, locale).not.toMatch(/\n|[.。．।۔]$/u);
        expect(value.toLocaleLowerCase(locale), `${locale} says delete`).not.toContain(
          RETIRED_DELETION_WORDS[locale],
        );
      }
      expect(hint, locale).not.toBe(name);
      if (locale !== 'en') {
        expect(name, `${locale} name must not fall back to English`).not.toBe(
          en['playlist.select_track'],
        );
        expect(hint, `${locale} hint must not fall back to English`).not.toBe(
          en['playlist.select_mode_hint'],
        );
      }
      for (const key of RETIRED_KEYS) {
        expect(dict, `${locale} drops ${key}`).not.toHaveProperty([key]);
      }
    }
  });
});

describe('System audio option while a share prepares', () => {
  const dictionaries = APP_DICTIONARIES as Readonly<Record<string, Record<string, string>>>;
  const KEY = 'system_audio.button_preparing';

  it('pins the owner-approved Korean and the English label', () => {
    // Owner proposal 2026-11-03, worded as the owner wrote it.
    expect(ko[KEY]).toBe('공유 준비 중...');
    expect(en[KEY]).toBe('Preparing to share...');
  });

  it('labels the preparing system audio option in every locale in its own words and ellipsis', () => {
    expect(Object.keys(dictionaries)).toHaveLength(42);
    for (const [locale, dict] of Object.entries(dictionaries)) {
      // Ten locales spread English and would compile without the key, so only
      // the locale's own file shows it says this in its own words.
      expect(readFileSync(`src/i18n/${locale}.ts`, 'utf8'), `${locale} file`).toContain(
        `'${KEY}':`,
      );
      const label = dict[KEY]!;
      expect(label, locale).toBeTruthy();
      expect(label.trim(), locale).toBe(label);
      expect(label, `${locale} one line`).not.toMatch(/[\r\n]/u);
      expect(label, `${locale} interpolation`).not.toContain('{{');
      // Each locale keeps the ellipsis its own in-progress labels use.
      const joining = dict['setup.joining']!;
      const ellipsis = joining.endsWith('…') ? '…' : '...';
      expect(joining.endsWith(ellipsis), `${locale} setup.joining`).toBe(true);
      expect(label.endsWith(ellipsis), `${locale} ends with ${ellipsis}`).toBe(true);
      expect(label, `${locale} is not the idle label`).not.toBe(dict['system_audio.button']);
      expect(label, `${locale} is not the PRO toast`).not.toBe(dict['system_audio.pro_preparing']);
      if (locale !== 'en') {
        expect(label, `${locale} must not fall back to English`).not.toBe(en[KEY]);
      }
    }
    expect(ko[KEY]).not.toContain('곡');
  });

  it('names sharing in Persian with the word the locale uses when it stands alone', () => {
    // pro_preparing's shorter word needs its object ('... system audio');
    // standing alone it reads closer to 'subscription', so the label uses the
    // word Stop sharing and the cancelled-share toast use.
    const fa = dictionaries['fa']!;
    const sharing = fa['system_audio.stop']!.split(/\s+/u).at(-1)!;
    expect(fa['system_audio.capture_denied']!.split(/\s+/u)[0]).toBe(sharing);
    expect(fa[KEY]).toContain(sharing);
  });
});

describe('Owner copy for App 9.0.852', () => {
  // The owner's four copy requests of 2026-12-02. Korean is the source; the
  // other locales take these from the translation pass.
  const dictionaries = APP_DICTIONARIES as Readonly<Record<string, Record<string, string>>>;
  const koText = ko as Readonly<Record<string, string>>;
  const enText = en as Readonly<Record<string, string>>;
  const HOST_NOTICE_KEYS = [
    'chat.host_background_system_message',
    'chat.host_unresponsive_system_message',
    'chat.host_back_system_message',
  ] as const;
  const DROPPED_KEYS = [
    'network.host_waiting',
    'toast.host_back',
    // Owner 2026-12-03: the preload decode path shows toast.hprecision_sync too.
    'toast.decoding_audio',
  ] as const;

  it('says a PRO upload is finishing, not being confirmed', () => {
    expect(koText['pro.upload.confirming']).toBe('업로드 마무리 중 {{current}}/{{total}}');
    expect(koText['pro.upload.confirming_file']).toBe('{{name}} 업로드 마무리 중');
    expect(enText['pro.upload.confirming']).toBe('Finishing upload {{current}}/{{total}}');
    expect(enText['pro.upload.confirming_file']).toBe('Finishing upload of {{name}}');
  });

  it('names YouTube in the keep-open notice and keeps its title', () => {
    expect(koText['dialog.keep_open_title']).toBe('앱을 켜 둔 채로 사용해 주세요');
    expect(koText['dialog.keep_open_message']).toBe(
      '유튜브 트랙은 다른 앱으로 넘어가거나 화면이 꺼지면 멈추거나 싱크가 어긋날 수 있어요.\n방장 기기가 백그라운드로 가면 방 전체가 멈출 수 있어요.',
    );
    expect(koText['dialog.keep_open_message_pro']).toBe(
      '유튜브 트랙은 다른 앱으로 넘어가거나 화면이 꺼지면 멈추거나 싱크가 어긋날 수 있어요.',
    );
    expect(enText['dialog.keep_open_message']).toBe(
      'YouTube tracks can stop or fall out of sync when you switch apps or turn off the screen.\nIf the host device goes to the background, the whole room can stop.',
    );
    expect(enText['dialog.keep_open_message_pro']).toBe(
      'YouTube tracks can stop or fall out of sync when you switch apps or turn off the screen.',
    );
  });

  it('tells guests about the host in chat rows instead of a loader and a toast', () => {
    expect(HOST_NOTICE_KEYS.map((key) => koText[key])).toEqual([
      '방장이 백그라운드에 있어요. 방이 불안정할 수 있어요',
      '방장 기기가 응답하지 않아요. 방이 불안정할 수 있어요',
      '방장이 다시 돌아왔어요',
    ]);
    expect(HOST_NOTICE_KEYS.map((key) => enText[key])).toEqual([
      'The host is in the background. The room may be unstable',
      "The host device isn't responding. The room may be unstable",
      'The host is back',
    ]);
    expect(Object.keys(dictionaries)).toHaveLength(42);
    for (const [locale, dict] of Object.entries(dictionaries)) {
      for (const key of HOST_NOTICE_KEYS) {
        const value = dict[key];
        expect(value, `${locale}.${key}`).toBeTruthy();
        expect(value!.trim(), `${locale}.${key}`).toBe(value);
        expect(value, `${locale}.${key}`).not.toMatch(/\n|\{\{|[\u2013\u2014]/u);
      }
    }
  });

  it('drops the replaced loader and toast keys from every locale', () => {
    expect(Object.keys(dictionaries)).toHaveLength(42);
    for (const [locale, dict] of Object.entries(dictionaries)) {
      // Object.hasOwn: toHaveProperty would read a dotted key as a path.
      for (const key of DROPPED_KEYS)
        expect(Object.hasOwn(dict, key), `${locale} drops ${key}`).toBe(false);
    }
  });

  it('says the audio is being prepared, without the high-precision sync prefix', () => {
    expect(koText['toast.hprecision_sync']).toBe('오디오를 준비하고 있어요...');
    expect(enText['toast.hprecision_sync']).toBe('Preparing audio…');
  });

  it('carries the four requests into every other locale', () => {
    const KEEP_OPEN_BODIES = ['dialog.keep_open_message', 'dialog.keep_open_message_pro'] as const;
    // Earlier upload copy in these locales said "confirming the upload".
    const CONFIRM_WORDS: Readonly<Record<string, string>> = {
      ko: '확정',
      th: 'ยืนยัน',
      'zh-hans': '确认',
      'zh-hant': '確認',
      ja: '確認',
    };
    for (const [locale, dict] of Object.entries(dictionaries)) {
      for (const key of KEEP_OPEN_BODIES) {
        expect(dict[key], `${locale}.${key} names YouTube`).toContain(
          locale === 'ko' ? '유튜브' : 'YouTube',
        );
      }
      // The PRO body is the standard body without its host sentence.
      expect(
        dict['dialog.keep_open_message']!.startsWith(dict['dialog.keep_open_message_pro']!),
        locale,
      ).toBe(true);
      const preparing = dict['toast.hprecision_sync']!;
      expect(preparing, `${locale} drops the prefix`).not.toMatch(/[:：]/u);
      expect(preparing, `${locale} keeps its ellipsis`).toMatch(/(?:…|...)$/u);
      const confirm = CONFIRM_WORDS[locale];
      if (confirm) {
        expect(dict['pro.upload.confirming'], locale).not.toContain(confirm);
        expect(dict['pro.upload.confirming_file'], locale).not.toContain(confirm);
      }
      if (locale === 'en') continue;
      for (const key of [...HOST_NOTICE_KEYS, ...KEEP_OPEN_BODIES, 'toast.hprecision_sync']) {
        expect(dict[key], `${locale}.${key} is translated`).not.toBe(enText[key]);
      }
    }
  });
});

describe('Remote sharing limit notices', () => {
  it('asks for the wait first, and never for a replay as if playback had a limit too', () => {
    const toastKeys = ['share.remote.upload_limited', 'share.remote.quota_reached'] as const;
    const chatKeys = [
      'chat.remote_upload_limited_system_message',
      'chat.remote_storage_quota_system_message',
    ] as const;
    const advice = (text: string): string => text.split('\n')[1]!.replace(/[.।。۔]$/u, '');
    for (const key of toastKeys) {
      expect(advice(ko[key])).toBe('최대 1시간 기다린 뒤 다시 시도해 주세요');
      expect(advice(en[key])).toBe('Wait up to an hour, then try again');
    }
    // Only the people who did not get the file read the first one; everybody reads the second.
    expect(advice(ko[chatKeys[0]])).toBe('방장이 최대 1시간 뒤 다시 시도하면 들을 수 있어요');
    expect(advice(ko[chatKeys[1]])).toBe(`원격 참여자는 ${advice(ko[chatKeys[0]])}`);
    for (const key of chatKeys) {
      expect(advice(en[key])).toBe(
        'Remote participants can listen once the host waits up to an hour and tries again',
      );
    }
    for (const [locale, dict] of Object.entries(APP_DICTIONARIES)) {
      expect(advice(dict[toastKeys[1]]), locale).toBe(advice(dict[toastKeys[0]]));
      expect(advice(dict[chatKeys[1]]), locale).toContain(advice(dict[chatKeys[0]]));
    }
  });
});

describe('Notices of a file that did not reach a guest', () => {
  it('name the one step that every guest can take', () => {
    expect(ko['transfer.recovery_failed']).toBe(
      '파일을 받지 못했어요\n방에 다시 입장하면 재생될 수 있어요',
    );
    const keys = [
      'transfer.recovery_failed',
      'share.remote.expired',
      'share.remote.download_network_error',
    ] as const;
    for (const [locale, dict] of Object.entries(APP_DICTIONARIES)) {
      const rejoin = dict['toast.track_unplayable_here'].split('\n')[1];
      for (const key of keys) {
        const lines = dict[key].split('\n');
        expect(lines, `${locale} ${key}`).toHaveLength(2);
        expect(lines[1], `${locale} ${key}`).toBe(rejoin);
      }
    }
  });
});

describe('Manual sync reset notice', () => {
  it('names the setting of the dialog and its value, not the stored offset', () => {
    expect(ko['player.manual_sync_label']).toContain('수동 싱크');
    expect(ko['toast.sync_reset']).toBe('수동 싱크를 0으로 되돌렸어요');
    for (const [locale, dict] of Object.entries(APP_DICTIONARIES)) {
      expect(dict['toast.sync_reset'], locale).toMatch(/0/u);
    }
  });
});

describe('Maintenance notices', () => {
  // The full sentence takes a third line beside the account button of a 320 px phone.
  const SHORT_HEADER_NOTICES: Readonly<Record<string, string>> = {
    ml: 'സേവനം അറ്റകുറ്റപ്പണിയിൽ',
    ru: 'Идёт техобслуживание сервиса',
    uk: 'Триває технічне обслуговування',
  };

  it('say it in one sentence, in the header, in a window and after a press', () => {
    for (const [locale, dict] of Object.entries(APP_DICTIONARIES)) {
      const sentence = dict['error.service_maintenance'].split('\n')[0]!;
      expect(dict['pro.maintenance_notice'], locale).toBe(SHORT_HEADER_NOTICES[locale] ?? sentence);
      expect(dict['pro.upload.maintenance'].startsWith(sentence), locale).toBe(true);
    }
    expect(ko['pro.maintenance_notice']).toBe('지금 서비스 점검 중이에요');
    expect(ko['pro.upload.maintenance']).toBe(
      '지금 서비스 점검 중이에요. 잠시 후 다시 시도해 주세요.',
    );
  });
});

describe('File loading notices', () => {
  it('keeps a failed try apart from a track that can never play', () => {
    for (const [locale, dict] of Object.entries(APP_DICTIONARIES)) {
      expect(dict['error.audio_decode_fail'], locale).not.toBe(dict['error.track_unplayable']);
    }
    // One more word is not enough: the text has to say that the track cannot be played.
    expect(APP_DICTIONARIES.ru['error.track_unplayable']).toMatch(/нельзя воспроизвести/u);
    expect(APP_DICTIONARIES.ru['player.track_unplayable_tip']).toMatch(/нельзя воспроизвести/u);
    expect(APP_DICTIONARIES.ru['chat.decode_skip_system_message']).toMatch(/нельзя воспроизвести/u);
    expect(APP_DICTIONARIES.ru['error.audio_decode_fail']).toMatch(/^Не удалось/u);
  });

  it('calls a track by one word in Romanian', () => {
    const other = Object.entries(APP_DICTIONARIES.ro).filter(([, text]) =>
      /\bpies[aăe]/iu.test(text),
    );
    expect(other).toEqual([]);
    expect(APP_DICTIONARIES.ro['pro.track_load_failed']).toMatch(/^Pista /u);
  });

  it('describes the file or the track, not how the app handles it', () => {
    const keys = [
      'toast.remote_decode_device_wait',
      'toast.session_mismatch',
      'transfer.check_conn_type',
      'transfer.preload_fail',
      'transfer.preparation_delayed',
      'error.audio_decode_fail',
      'error.peer_not_ready',
    ] as const;
    expect(keys.map((key) => ko[key])).toEqual([
      '이 트랙을 재생하지 못하는 기기가 있어요\n다른 기기에서는 재생할 수 있어요',
      '파일을 다시 받아 올게요',
      '연결을 확인하고 있어요...',
      '트랙을 불러오지 못했어요\n파일을 다시 받아 올게요',
      '준비가 늦어지고 있어요\n방장에게 다시 요청할게요',
      '트랙을 재생하지 못했어요',
      '아직 연결할 준비가 되지 않았어요',
    ]);
    const lines = (text: string): number => text.split('\n').length;
    for (const [locale, dict] of Object.entries(APP_DICTIONARIES)) {
      for (const key of keys) {
        expect(lines(dict[key]), `${locale}.${key}`).toBe(lines(en[key]));
        expect(dict[key], `${locale}.${key}`).not.toMatch(/P2P|peer|preload|decod/iu);
      }
    }
  });
});

describe('Transfer labels for App 9.0.863', () => {
  // The header adds the visible percentage from the same value as the fill.
  // Translated labels stay number-free so it appears exactly once.
  const dictionaries = APP_DICTIONARIES as Readonly<Record<string, Record<string, string>>>;
  const STATUS_KEYS = [
    'transfer.download_finishing',
    'transfer.preparing_next',
    'transfer.receiving',
  ] as const;
  const DROPPED_KEYS = [
    'toast.preparing_next_pct',
    'toast.receiving_pct',
    'transfer.receiving_0pct',
  ] as const;

  it('keeps the transfer progress statuses free of a number in every locale', () => {
    for (const [locale, dict] of Object.entries(dictionaries)) {
      for (const key of STATUS_KEYS) {
        expect(dict[key], `${locale}.${key}`).toBeTypeOf('string');
        expect(dict[key], `${locale}.${key}`).not.toMatch(/[%٪\p{Nd}{}]/u);
      }
      for (const key of DROPPED_KEYS) expect(dict[key], `${locale}.${key}`).toBeUndefined();
    }
    expect(ko['transfer.download_finishing']).toBe('다운로드 마무리 중...');
    expect(ko['transfer.preparing_next']).toBe('다음 트랙 준비 중...');
    expect(ko['transfer.receiving']).toBe('수신 중...');
    expect(en['transfer.preparing_next']).toBe('Preparing next track...');
    expect(en['transfer.receiving']).toBe('Receiving...');
  });
});
