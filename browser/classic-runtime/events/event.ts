(function () {
  'use strict';

  interface JsonObject {
    readonly [key: string]: unknown;
  }

  interface ApiError extends Error {
    readonly code: string;
    readonly status: number;
  }

  interface JsonRequestOptions {
    readonly method?: string;
    readonly headers?: Readonly<Record<string, string>>;
    readonly body?: string;
  }

  interface EventRedemption {
    readonly status?: string;
    readonly roomCode: string;
    readonly roomGeneration: number;
    readonly setupRequired: boolean;
  }

  interface EventSession {
    readonly campaignStatus: string;
    readonly campaignTitle: string;
    readonly authenticated: boolean;
    readonly profileComplete: boolean;
    readonly statsScope: string | null;
    readonly redemption: EventRedemption | null;
  }

  interface LoadSessionOptions {
    readonly keepView?: boolean;
  }

  type CampaignNotice = readonly [title: string, message: string, retryable: boolean];
  type TextParts = readonly (string | Node)[];

  function reportUnexpectedAsyncFailure(error: unknown): void {
    console.error('[event] Unexpected asynchronous action failure.', error);
  }

  function addAsyncEventListener(
    target: EventTarget,
    type: string,
    listener: (event: Event) => Promise<void>,
  ): void {
    target.addEventListener(type, (event) => {
      listener(event).catch(reportUnexpectedAsyncFailure);
    });
  }

  function requiredElement(id: string): HTMLElement {
    const element = document.getElementById(id);
    if (!(element instanceof HTMLElement)) throw new Error('Missing event control: #' + id);
    return element;
  }

  function requiredButton(id: string): HTMLButtonElement {
    const element = document.getElementById(id);
    if (!(element instanceof HTMLButtonElement)) throw new Error('Missing event button: #' + id);
    return element;
  }

  function requiredInput(id: string): HTMLInputElement {
    const element = document.getElementById(id);
    if (!(element instanceof HTMLInputElement)) throw new Error('Missing event input: #' + id);
    return element;
  }

  function requiredDialog(id: string): HTMLDialogElement {
    const element = document.getElementById(id);
    if (!(element instanceof HTMLDialogElement)) throw new Error('Missing event dialog: #' + id);
    return element;
  }

  function requiredForm(id: string): HTMLFormElement {
    const element = document.getElementById(id);
    if (!(element instanceof HTMLFormElement)) throw new Error('Missing event form: #' + id);
    return element;
  }

  function requiredSelector(selector: string): HTMLElement {
    const element = document.querySelector(selector);
    if (!(element instanceof HTMLElement)) throw new Error('Missing event element: ' + selector);
    return element;
  }

  const CAMPAIGN_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/;
  const CAMPAIGN_SLUG = campaignSlugFromPathname(window.location.pathname);
  const CAMPAIGN_API_BASE = CAMPAIGN_SLUG
    ? '/api/pro-grants/campaigns/' + encodeURIComponent(CAMPAIGN_SLUG)
    : '';
  const SESSION_ENDPOINT = CAMPAIGN_API_BASE + '/session';
  const REDEEM_ENDPOINT = CAMPAIGN_API_BASE + '/redeem';
  const SETUP_LINK_ENDPOINT = CAMPAIGN_API_BASE + '/setup-link';
  const ACCOUNT_SYNC_CHANNEL = 'mxqr-account-v1';
  const ACCOUNT_SYNC_STORAGE_KEY = 'mxqr-account-refresh';
  // The app's pulse id bounds (src/account/account-sync-protocol.ts), pinned by
  // src/account/__tests__/account-pulse-contract.test.ts.
  const ACCOUNT_PULSE_ID_MIN_LENGTH = 8;
  const ACCOUNT_PULSE_ID_MAX_LENGTH = 160;
  const REQUEST_TIMEOUT_MS = 15000;
  const RESPONSE_MAX_BYTES = 64 * 1024;
  const CONTACT_EMAIL = 'contact@musixquare.com';
  const ROOM_CODE_PATTERN = /^0\d{5}$/;

  const steps = Array.from(document.querySelectorAll<HTMLElement>('.step'));
  const eventPanel = requiredSelector('.event-panel');
  const eventBrand = requiredSelector('.event-brand');
  const campaignName = requiredElement('campaign-name');
  const accountAction = requiredButton('account-action');
  const accountActionLabel = requiredElement('account-action-label');
  const loginDescription = requiredElement('login-description');
  const loginMessage = requiredElement('login-message');
  const redeemCode = requiredInput('redeem-code');
  const viewport = document.querySelector('meta[name="viewport"]');
  const viewportContent = viewport?.getAttribute('content') ?? '';
  const redeemMessage = requiredElement('redeem-message');
  const redeemSubmit = requiredButton('redeem-submit');
  const usedTitle = requiredElement('used-title');
  const usedMessage = requiredElement('used-message');
  const noticeTitle = requiredElement('notice-title');
  const noticeMessage = requiredElement('notice-message');
  const noticeSignIn = requiredButton('notice-sign-in');
  const noticeOpenApp = requiredElement('notice-open-app');
  const noticeRetry = requiredButton('notice-retry');
  const nicknameDialog = requiredDialog('nickname-dialog');
  const nicknameForm = requiredForm('nickname-form');
  const nicknameInput = requiredInput('nickname-input');
  const nicknameMessage = requiredElement('nickname-message');
  const nicknameSubmit = requiredButton('nickname-submit');
  const nicknameCancel = requiredButton('nickname-cancel');
  const successRoomInline = requiredElement('success-room-inline');
  const successRoomGuide = requiredElement('success-room-guide');
  const setupGuide = requiredElement('setup-guide');
  const copyRoomButton = requiredButton('copy-room');
  const openRoomButton = requiredButton('open-room');
  const toast = requiredElement('toast');
  const tryAnotherButton = requiredButton('try-another');

  let currentRoomCode = '';
  let currentRoomGeneration: number | null = null;
  let roomSetupRequired = false;
  let needsProfile = false;
  // A signed-out visitor of a stopped campaign asked to sign in for a room they already have.
  let roomSignInRequested = false;
  let currentAccountScope: string | null = null;
  let accountGeneration = 0;
  let viewGeneration = 0;
  let redeemIntent: object | null = null;
  let setupIntent: object | null = null;
  let nicknameIntent: { scope: string; pending: boolean } | null = null;
  let profilePromptOffered = false;
  let authPopup: Window | null = null;
  let authPopupMonitor = 0;
  let authRefreshInFlight: Promise<void> | null = null;
  let sessionGeneration = 0;
  let sessionMutationRevision = 0;
  let toastTimer = 0;
  let toastLift = 0;
  let authChannel: BroadcastChannel | null = null;
  const accountClientId = createClientId();

  function campaignSlugFromPathname(pathname: unknown): string {
    const path = String(pathname || '').replace(/\/$/, '');
    const direct = /^\/events\/([^/]+)$/.exec(path);
    if (direct && direct[1] && CAMPAIGN_SLUG_PATTERN.test(direct[1])) return direct[1];
    const legacy = /^\/events\/([a-z0-9]+(?:-[a-z0-9]+)*)\/(\d+)$/.exec(path);
    if (!legacy) return '';
    const slug = legacy[1] + '-' + legacy[2];
    return CAMPAIGN_SLUG_PATTERN.test(slug) ? slug : '';
  }

  function normalizeCampaignTitle(value: unknown): string {
    if (typeof value !== 'string') return '';
    const title = value.trim();
    if (!title || title.length > 100 || /[\u0000-\u001f\u007f]/.test(title)) return '';
    return title;
  }

  function renderCampaignTitle(title: unknown): void {
    const normalized = normalizeCampaignTitle(title) || 'MUSIXQUARE PRO 이벤트';
    const shortTitle = normalized.replace(/^MUSIXQUARE\s+/i, '') || 'PRO 이벤트';
    document.title = normalized;
    campaignName.textContent = shortTitle;
    eventPanel.setAttribute('aria-label', normalized);
    eventBrand.setAttribute('aria-label', normalized);
  }

  function createClientId(): string {
    try {
      if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
    } catch (_error) {
      // A correlation token is not an authorization credential.
    }
    return (
      Date.now().toString(36) +
      '-' +
      Math.random().toString(36).slice(2) +
      '-' +
      Math.random().toString(36).slice(2)
    );
  }

  function isObject(value: unknown): value is JsonObject {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
  }

  function safeFocus(element: HTMLElement | null): void {
    if (!element) return;
    try {
      element.focus({ preventScroll: true });
    } catch (_error) {
      element.focus();
    }
  }

  /** Scrolls the step only when the element sits below its visible part. */
  function revealInStep(element: HTMLElement): void {
    const scroller = element.closest('.step-scroll');
    if (!scroller) return;
    const hidden = element.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
    if (hidden > 0) scroller.scrollTop += Math.ceil(hidden);
  }

  /**
   * Tells the stylesheet how much room the buttons of this step take below the toast.
   * A toast that already shows only makes way for taller buttons. Shorter ones leave it in place.
   */
  function placeToast(isNew: boolean): void {
    const actions = document.querySelector<HTMLElement>('.step.is-active .step-actions');
    // The step that only loads has no buttons, and the next step is on its way.
    if (!actions) return;
    const height = actions.offsetHeight;
    if (!isNew && height <= toastLift) return;
    toastLift = height;
    toast.style.setProperty('--step-actions-height', height + 'px');
  }

  function showToast(message: string): void {
    window.clearTimeout(toastTimer);
    placeToast(true);
    toast.textContent = message;
    toast.classList.add('is-visible');
    toastTimer = window.setTimeout(function () {
      toast.classList.remove('is-visible');
    }, 2200);
  }

  function setView(view: string, focus?: boolean): void {
    const generation = ++viewGeneration;
    if (view !== 'redeem' && redeemIntent) releaseRedeemForm();
    if (view !== 'success') {
      setupIntent = null;
      setBusy(openRoomButton, false, '불러오는 중', '방 설정 시작하기');
    }
    document.documentElement.dataset.view = view;
    steps.forEach(function (step) {
      const active = step.dataset.step === view;
      step.classList.toggle('is-active', active);
      step.setAttribute('aria-hidden', String(!active));
      try {
        step.inert = !active;
      } catch (_error) {
        // aria-hidden and pointer-events remain the compatibility fallback.
      }
    });
    placeToast(false);
    if (focus === false) return;
    window.requestAnimationFrame(function () {
      if (generation !== viewGeneration || nicknameDialog.open) return;
      if (view === 'redeem') safeFocus(redeemCode);
      else safeFocus(document.querySelector<HTMLElement>('[data-step="' + view + '"] h1'));
    });
  }

  function setBusy(
    button: HTMLButtonElement,
    busy: boolean,
    busyText: string,
    idleText: string,
  ): void {
    button.disabled = busy;
    button.setAttribute('aria-busy', String(busy));
    if (busyText && idleText) button.textContent = busy ? busyText : idleText;
  }

  function makeApiError(code: string, status: number): ApiError {
    return Object.assign(new Error(code), { code: code, status: status });
  }

  function isApiError(error: unknown): error is ApiError {
    return (
      error instanceof Error &&
      'code' in error &&
      typeof error.code === 'string' &&
      'status' in error &&
      typeof error.status === 'number'
    );
  }

  async function requestJson(path: string, options?: JsonRequestOptions): Promise<JsonObject> {
    const controller = new AbortController();
    const timeout = window.setTimeout(function () {
      controller.abort();
    }, REQUEST_TIMEOUT_MS);
    try {
      const response = await fetch(path, {
        method: options && options.method ? options.method : 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: Object.assign(
          { Accept: 'application/json' },
          options && options.headers ? options.headers : {},
        ),
        ...(options && options.body ? { body: options.body } : {}),
        signal: controller.signal,
      });
      const declaredLength = Number(response.headers.get('Content-Length') || '0');
      if (Number.isFinite(declaredLength) && declaredLength > RESPONSE_MAX_BYTES) {
        throw makeApiError('INVALID_RESPONSE', 502);
      }
      const text = await response.text();
      if (text.length > RESPONSE_MAX_BYTES) throw makeApiError('INVALID_RESPONSE', 502);
      let payload: unknown = {};
      if (text) {
        try {
          payload = JSON.parse(text);
        } catch (_error) {
          throw makeApiError('INVALID_RESPONSE', response.status || 502);
        }
      }
      if (!response.ok) {
        const code =
          isObject(payload) && typeof payload.error === 'string' ? payload.error : 'REQUEST_FAILED';
        throw makeApiError(code, response.status);
      }
      if (!isObject(payload)) throw makeApiError('INVALID_RESPONSE', 502);
      return payload;
    } catch (error) {
      if (isApiError(error)) throw error;
      throw makeApiError(
        error instanceof Error && error.name === 'AbortError' ? 'REQUEST_TIMEOUT' : 'NETWORK_ERROR',
        0,
      );
    } finally {
      window.clearTimeout(timeout);
    }
  }

  function normalizeRoomCode(value: unknown): string {
    return typeof value === 'string' && ROOM_CODE_PATTERN.test(value) ? value : '';
  }

  function normalizeRoomGeneration(value: unknown): number | null {
    return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
  }

  function safeRoomTarget(value: unknown, expectedRoomCode: string): string {
    if (typeof value !== 'string' || !value || value.length > 4096) return '';
    try {
      const url = new URL(value, window.location.origin);
      if (url.origin !== window.location.origin || url.username || url.password) return '';
      if (url.search) return '';
      if (expectedRoomCode && url.pathname.replace(/\/+$/, '') !== '/' + expectedRoomCode) {
        return '';
      }
      return url.pathname + url.search + url.hash;
    } catch (_error) {
      return '';
    }
  }

  function normalizeSession(payload: JsonObject): EventSession {
    const campaign = payload.campaign;
    const account = payload.account;
    if (!isObject(campaign) || !isObject(account)) {
      throw makeApiError('INVALID_RESPONSE', 502);
    }
    const campaignStatus = typeof campaign.status === 'string' ? campaign.status.toLowerCase() : '';
    if (
      campaign.slug !== CAMPAIGN_SLUG ||
      !campaignStatus ||
      typeof account.authenticated !== 'boolean'
    ) {
      throw makeApiError('INVALID_RESPONSE', 502);
    }
    const campaignTitle = normalizeCampaignTitle(campaign.title);
    if (campaign.title !== undefined && !campaignTitle) {
      throw makeApiError('INVALID_RESPONSE', 502);
    }
    let redemption: EventRedemption | null = null;
    if (payload.redemption !== null && payload.redemption !== undefined) {
      if (!isObject(payload.redemption)) throw makeApiError('INVALID_RESPONSE', 502);
      const roomCode = normalizeRoomCode(payload.redemption.roomCode);
      const roomGeneration = normalizeRoomGeneration(payload.redemption.roomGeneration);
      if (
        !roomCode ||
        roomGeneration === null ||
        typeof payload.redemption.setupRequired !== 'boolean'
      ) {
        throw makeApiError('INVALID_RESPONSE', 502);
      }
      redemption = {
        status:
          typeof payload.redemption.status === 'string'
            ? payload.redemption.status.toLowerCase()
            : '',
        roomCode: roomCode,
        roomGeneration: roomGeneration,
        setupRequired: payload.redemption.setupRequired,
      };
    }
    return {
      campaignStatus: campaignStatus,
      campaignTitle: campaignTitle,
      authenticated: account.authenticated,
      profileComplete: account.profileComplete === true,
      statsScope:
        account.authenticated &&
        typeof account.statsScope === 'string' &&
        /^[A-Za-z0-9_-]{43}$/.test(account.statsScope)
          ? account.statsScope
          : null,
      redemption: redemption,
    };
  }

  function campaignNotice(status: string): CampaignNotice {
    if (status === 'scheduled' || status === 'draft') {
      return ['이벤트가 아직 시작되지 않았어요', '이벤트가 시작된 뒤 다시 방문해 주세요.', false];
    }
    if (status === 'ended' || status === 'revoked') {
      return ['이 이벤트는 종료됐어요', '참여해 주셔서 감사합니다.', false];
    }
    return ['이벤트를 잠시 이용할 수 없어요', '잠시 후 다시 시도해 주세요.', true];
  }

  function showNotice(
    title: string,
    message: string | TextParts,
    retryable: boolean,
    offersSignIn = false,
  ): void {
    noticeTitle.textContent = title;
    noticeMessage.replaceChildren(...(typeof message === 'string' ? [message] : message));
    noticeSignIn.hidden = !offersSignIn;
    noticeOpenApp.hidden = retryable;
    noticeRetry.hidden = !retryable;
    setView('notice');
  }

  function contactParts(): TextParts {
    const contact = document.createElement('a');
    contact.href = 'mailto:' + CONTACT_EMAIL;
    contact.textContent = CONTACT_EMAIL;
    return ['도움이 필요하면 ', contact, '으로 문의해 주세요.'];
  }

  function showUnavailableRoomNotice(): void {
    showNotice('이 PRO 방을 사용할 수 없어요', contactParts(), false);
  }

  function showSessionError(error: ApiError): void {
    if (error.code === 'CAMPAIGN_NOT_FOUND' || error.code === 'INVALID_CAMPAIGN_PATH') {
      showNotice('이벤트를 찾을 수 없어요', '받은 주소가 맞는지 확인해 주세요.', false);
    } else if (error.status === 429) {
      showNotice('지금 요청이 많아요', '1분쯤 뒤에 다시 시도해 주세요.', true);
    } else {
      // Status 0 means no answer arrived; anything else is the server's own trouble.
      showNotice(
        '이벤트를 불러오지 못했어요',
        error.status === 0 ? '연결을 확인한 뒤 다시 시도해 주세요.' : '잠시 후 다시 시도해 주세요.',
        true,
      );
    }
  }

  function renderLogin(profileIncomplete: boolean): void {
    needsProfile = profileIncomplete;
    accountAction.classList.toggle('is-nickname', profileIncomplete);
    if (profileIncomplete) {
      loginDescription.textContent = '이벤트에 참여하려면 닉네임 설정을 마쳐 주세요.';
      accountActionLabel.textContent = '닉네임 설정하기';
    } else {
      loginDescription.textContent = roomSignInRequested
        ? '방을 받은 계정으로 로그인해 주세요.'
        : '이벤트에 참여하시려면 먼저 로그인해 주세요.';
      accountActionLabel.textContent = 'Google로 계속하기';
    }
    setView('login');
  }

  function renderSuccess(redemption: EventRedemption): void {
    if (
      currentRoomCode !== redemption.roomCode ||
      currentRoomGeneration !== redemption.roomGeneration ||
      roomSetupRequired !== redemption.setupRequired
    ) {
      setupIntent = null;
      setBusy(openRoomButton, false, '불러오는 중', '방 설정 시작하기');
    }
    currentRoomCode = redemption.roomCode;
    currentRoomGeneration = redemption.roomGeneration;
    roomSetupRequired = redemption.setupRequired;
    successRoomInline.textContent = currentRoomCode;
    successRoomGuide.textContent = currentRoomCode;
    openRoomButton.textContent = roomSetupRequired ? '방 설정 시작하기' : 'MUSIXQUARE로 이동';

    if (roomSetupRequired) {
      renderGuide([
        [createStrong('방 설정 시작하기'), '를 눌러요.'],
        ['MUSIXQUARE에서 ', createStrong('시작하기'), '를 선택해요.'],
        ['계정을 확인하고 ', createStrong('등록'), '을 누르면 바로 시작해요.'],
        ['이후에는 ', successRoomGuide, '번 방으로 입장해요.'],
        ['방 암호는 원하면 나중에 ', createStrong('연결'), ' 탭에서 켤 수 있어요.'],
      ]);
    } else {
      // The button opens the room's own address, which asks for no number.
      renderGuide([
        [createStrong('MUSIXQUARE로 이동'), '해요.'],
        [createStrong('시작하기'), '를 눌러 입장해요.'],
      ]);
    }
    setView('success');
  }

  function renderGuide(rows: readonly TextParts[]): void {
    setupGuide.replaceChildren(
      ...rows.map(function (parts) {
        const item = document.createElement('li');
        const row = document.createElement('span');
        row.append(...parts);
        item.append(row);
        return item;
      }),
    );
  }

  function createStrong(text: string): HTMLElement {
    const strong = document.createElement('strong');
    strong.textContent = text;
    return strong;
  }

  async function loadSession(options?: LoadSessionOptions): Promise<void> {
    const generation = ++sessionGeneration;
    const mutationRevision = sessionMutationRevision;
    if (!options || options.keepView !== true) setView('loading', false);
    try {
      if (!CAMPAIGN_SLUG) throw makeApiError('INVALID_CAMPAIGN_PATH', 400);
      const session = normalizeSession(await requestJson(SESSION_ENDPOINT));
      if (generation !== sessionGeneration) return;
      if (mutationRevision !== sessionMutationRevision) {
        await loadSession({ keepView: true });
        return;
      }
      if (currentAccountScope !== session.statsScope) {
        currentAccountScope = session.statsScope;
        accountGeneration += 1;
        currentRoomCode = '';
        currentRoomGeneration = null;
        roomSetupRequired = false;
        setupIntent = null;
        setBusy(openRoomButton, false, '불러오는 중', '방 설정 시작하기');
        resetRedeemForm();
        closeNicknameDialog();
        profilePromptOffered = false;
      }
      renderCampaignTitle(session.campaignTitle);
      // The login message stays until the next attempt or a finished sign-in.
      if (session.authenticated) loginMessage.textContent = '';
      if (session.authenticated || session.campaignStatus === 'active') roomSignInRequested = false;
      if (session.authenticated && session.profileComplete && session.redemption) {
        needsProfile = false;
        profilePromptOffered = false;
        if (session.redemption.status === 'orphaned' || session.redemption.status === 'revoked') {
          showUnavailableRoomNotice();
          return;
        }
        renderSuccess(session.redemption);
        return;
      }
      if (session.campaignStatus !== 'active') {
        if (roomSignInRequested) {
          renderLogin(false);
          return;
        }
        const notice = campaignNotice(session.campaignStatus);
        // The server tells only a signed-in account about its room, and nobody
        // has one before the campaign starts.
        const mayHaveRoom =
          !session.authenticated &&
          session.campaignStatus !== 'scheduled' &&
          session.campaignStatus !== 'draft';
        showNotice(notice[0], notice[1], notice[2], mayHaveRoom);
        return;
      }
      if (!session.authenticated) {
        profilePromptOffered = false;
        renderLogin(false);
        return;
      }
      if (!session.profileComplete) {
        renderLogin(true);
        if (!profilePromptOffered) {
          profilePromptOffered = true;
          window.setTimeout(openNicknameDialog, 0);
        }
        return;
      }
      needsProfile = false;
      profilePromptOffered = false;
      setView('redeem');
    } catch (error) {
      if (generation !== sessionGeneration) return;
      if (mutationRevision !== sessionMutationRevision) {
        await loadSession({ keepView: true });
        return;
      }
      showSessionError(isApiError(error) ? error : makeApiError('INVALID_RESPONSE', 502));
    }
  }

  function resetAccountAction() {
    if (authPopup) {
      // The button stays pressable: a press brings the login window forward.
      accountActionLabel.textContent = '로그인 창을 확인해 주세요';
      return;
    }
    accountAction.disabled = false;
    accountActionLabel.textContent = needsProfile ? '닉네임 설정하기' : 'Google로 계속하기';
  }

  function stopAuthPopupMonitor() {
    if (!authPopupMonitor) return;
    window.clearInterval(authPopupMonitor);
    authPopupMonitor = 0;
  }

  function monitorAuthPopup(popup: Window): void {
    stopAuthPopupMonitor();
    authPopupMonitor = window.setInterval(function () {
      if (authPopup !== popup) {
        stopAuthPopupMonitor();
        return;
      }
      let closed = false;
      try {
        closed = popup.closed;
      } catch (_error) {
        return;
      }
      if (!closed) return;
      authPopup = null;
      stopAuthPopupMonitor();
      resetAccountAction();
      refreshAfterAuthSignal().catch(reportUnexpectedAsyncFailure);
    }, 250);
  }

  function refreshAfterAuthSignal(): Promise<void> {
    if (authRefreshInFlight) {
      // A newer auth signal may postdate the cookie sampled by the pending read.
      sessionMutationRevision += 1;
      return authRefreshInFlight;
    }
    authRefreshInFlight = loadSession({ keepView: true }).finally(function () {
      authRefreshInFlight = null;
      resetAccountAction();
    });
    return authRefreshInFlight;
  }

  function handleAuthSignal(data: unknown): void {
    // Every pulse has carried an id since 8.3.30; a message without one is
    // not a pulse.
    if (
      !isObject(data) ||
      data.type !== 'refresh' ||
      typeof data.id !== 'string' ||
      data.id.length < ACCOUNT_PULSE_ID_MIN_LENGTH ||
      data.id.length > ACCOUNT_PULSE_ID_MAX_LENGTH
    ) {
      return;
    }
    if (
      (data.accountAuth === 'cancelled' || data.accountAuth === 'error') &&
      data.accountClient === accountClientId
    ) {
      loginMessage.textContent =
        data.accountAuth === 'cancelled'
          ? '로그인이 취소됐어요.'
          : '로그인하지 못했어요. 다시 시도해 주세요.';
    }
    // The window is done: a press must not open another one before the session
    // read below has answered and released the button.
    if (authPopup) accountAction.disabled = true;
    authPopup = null;
    stopAuthPopupMonitor();
    refreshAfterAuthSignal().catch(reportUnexpectedAsyncFailure);
  }

  function focusOpenAuthPopup(): boolean {
    if (!authPopup) return false;
    try {
      if (authPopup.closed) return false;
      authPopup.focus();
    } catch (_error) {
      // The provider may own a window that cannot be read or focused; it is still open.
    }
    return true;
  }

  function openGoogleLogin(): void {
    if (focusOpenAuthPopup()) return;
    loginMessage.textContent = '';

    const completionPath =
      '/account-complete.html?accountClient=' + encodeURIComponent(accountClientId);
    const loginUrl = '/api/auth/google/start?returnTo=' + encodeURIComponent(completionPath);
    let popup = null;
    try {
      popup = window.open(
        'about:blank',
        'mxqr-event-google-' + accountClientId,
        'popup=yes,width=520,height=720,resizable=yes,scrollbars=yes',
      );
    } catch (_error) {
      popup = null;
    }
    if (!popup) {
      loginMessage.textContent = '로그인 창을 열 수 없어요. 브라우저의 팝업 설정을 확인해 주세요.';
      resetAccountAction();
      return;
    }

    authPopup = popup;
    try {
      popup.opener = null;
      popup.location.replace(loginUrl);
      popup.focus();
    } catch (_error) {
      try {
        popup.close();
      } catch (_closeError) {
        // Best-effort cleanup only.
      }
      authPopup = null;
      loginMessage.textContent = '로그인 창을 열지 못했어요. 다시 시도해 주세요.';
      resetAccountAction();
      return;
    }
    resetAccountAction();
    monitorAuthPopup(popup);
  }

  function showNicknameDialog(): void {
    try {
      nicknameDialog.showModal();
    } catch (_error) {
      nicknameDialog.setAttribute('open', '');
    }
    fitNicknameDialog();
  }

  /**
   * Centre the open dialog in the part of the page the soft keyboard leaves,
   * so its buttons stay in reach while the nickname is typed. A page the
   * visitor has zoomed keeps the plain centre.
   */
  function fitNicknameDialog(): void {
    const viewport = window.visualViewport;
    if (!viewport || !nicknameDialog.open) return;
    const zoomed = viewport.scale > 1.01;
    const top = zoomed ? 0 : Math.max(0, Math.round(viewport.offsetTop));
    const bottom = zoomed ? 0 : Math.max(0, Math.round(window.innerHeight - viewport.height) - top);
    nicknameDialog.style.setProperty('--view-top', `${top}px`);
    nicknameDialog.style.setProperty('--view-bottom', `${bottom}px`);
    nicknameDialog.classList.toggle('is-keyboard-open', top + bottom > 0);
    if (nicknameDialog.scrollHeight > nicknameDialog.clientHeight + 1) {
      nicknameInput.scrollIntoView({ block: 'nearest' });
    }
  }

  function openNicknameDialog(): void {
    if (!needsProfile || !currentAccountScope || nicknameDialog.open) return;
    const intent = { scope: currentAccountScope, pending: false };
    nicknameIntent = intent;
    nicknameMessage.textContent = '12자 이내로 입력해 주세요.';
    nicknameMessage.classList.remove('is-error');
    nicknameInput.setAttribute('aria-invalid', 'false');
    showNicknameDialog();
    window.requestAnimationFrame(function () {
      if (nicknameIntent !== intent || !nicknameDialog.open) return;
      safeFocus(nicknameInput);
    });
  }

  function releaseNicknameForm(): void {
    if (nicknameIntent) nicknameIntent.pending = false;
    nicknameInput.disabled = false;
    setBusy(nicknameSubmit, false, '저장하는 중', '확인');
    nicknameCancel.disabled = false;
  }

  function closeNicknameDialog(): void {
    nicknameIntent = null;
    if (nicknameDialog.open) nicknameDialog.close();
    nicknameInput.value = '';
    releaseNicknameForm();
  }

  function nicknameValidationMessage(value: string): string {
    const normalized = value.normalize('NFC');
    if (!normalized) return '닉네임을 입력해 주세요.';
    if (/\s/u.test(normalized) || /[\u115f\u1160\u2800\u3164\uffa0]/iu.test(normalized)) {
      return '닉네임에는 공백이나 보이지 않는 문자를 사용할 수 없어요.';
    }
    if (Array.from(normalized).length > 12) return '12자 이내로 입력해 주세요.';
    return '';
  }

  function showNicknameError(message: string): void {
    // A disabled field cannot take the focus.
    releaseNicknameForm();
    nicknameMessage.textContent = message;
    nicknameMessage.classList.add('is-error');
    nicknameInput.setAttribute('aria-invalid', 'true');
    safeFocus(nicknameInput);
  }

  /**
   * Tell the open app tabs to read the account again, with the pulse the app
   * sends for its own nickname change (src/account/account-sync-protocol.ts).
   * Neither transport comes back to this page: a channel does not deliver to
   * the object that posts, and a storage event skips the window that wrote.
   */
  function announceAccountChange(): void {
    const pulse = {
      type: 'refresh',
      id: `refresh:${Date.now().toString(36)}:${Math.random().toString(36).slice(2)}`,
    };
    try {
      if (authChannel) authChannel.postMessage(pulse);
    } catch (_error) {
      // The storage copy below still reaches the other tabs.
    }
    try {
      window.localStorage.setItem(ACCOUNT_SYNC_STORAGE_KEY, JSON.stringify(pulse));
    } catch (_error) {
      // Without storage the app reads the account when it is next opened.
    }
  }

  async function saveNickname(event: Event): Promise<void> {
    event.preventDefault();
    const intent = nicknameIntent;
    if (!intent || intent.pending || !nicknameDialog.open || intent.scope !== currentAccountScope)
      return;
    const isCurrent = () => nicknameIntent === intent && currentAccountScope === intent.scope;
    // A phone keyboard adds a space after a suggested word. Spaces around the
    // name go; one inside it is refused (src/account/nickname.ts).
    const nickname = nicknameInput.value
      .normalize('NFC')
      .replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '');
    const validationMessage = nicknameValidationMessage(nickname);
    if (validationMessage) {
      showNicknameError(validationMessage);
      return;
    }
    intent.pending = true;
    nicknameInput.disabled = true;
    setBusy(nicknameSubmit, true, '저장하는 중', '확인');
    nicknameCancel.disabled = true;
    try {
      await requestJson('/api/auth/profile', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-MXQR-Account-CSRF': '1',
          'X-MXQR-Account-Expected-Scope': intent.scope,
        },
        body: JSON.stringify({ nickname: nickname }),
      });
      announceAccountChange();
      if (!isCurrent()) return;
      closeNicknameDialog();
      showToast('닉네임을 설정했어요');
      await loadSession({ keepView: true });
    } catch (error) {
      if (!isCurrent()) return;
      const apiError = isApiError(error) ? error : makeApiError('NETWORK_ERROR', 0);
      if (apiError.code === 'ACCOUNT_SESSION_CHANGED') {
        closeNicknameDialog();
        showToast('로그인 상태를 다시 확인해 주세요');
        await loadSession({ keepView: true });
      } else if (apiError.code === 'NICKNAME_TAKEN') {
        showNicknameError('이미 사용 중인 닉네임이에요.');
      } else if (apiError.code === 'NICKNAME_INVALID') {
        showNicknameError('사용할 수 없는 닉네임이에요.');
      } else if (apiError.status === 401 || apiError.code === 'AUTH_REQUIRED') {
        closeNicknameDialog();
        renderLogin(false);
        loginMessage.textContent = '로그인이 만료됐어요. 다시 로그인해 주세요.';
      } else {
        showNicknameError('닉네임을 설정하지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
    } finally {
      if (isCurrent()) releaseNicknameForm();
    }
  }

  function normalizeRedeemCode(value: string): string {
    return value.toUpperCase().replace(/\s+/g, '');
  }

  /** Rewrites the typed code and keeps the caret where the person is typing. */
  function normalizeRedeemInput(): void {
    const typed = redeemCode.value;
    const normalized = normalizeRedeemCode(typed);
    if (normalized === typed) return;
    const caretAfter = (position: number | null) =>
      normalizeRedeemCode(typed.slice(0, position ?? typed.length)).length;
    const start = caretAfter(redeemCode.selectionStart);
    const end = caretAfter(redeemCode.selectionEnd);
    // Writing the value moves the caret to the end.
    redeemCode.value = normalized;
    redeemCode.setSelectionRange(start, end);
  }

  /**
   * iOS zooms the page into a focused field whose text is smaller than 16px and
   * stays zoomed. The code needs smaller text to fit a phone, so the zoom is
   * held only for this field: browsers inside other apps obey the limit for
   * pinch zoom too. Only iOS engines know this property.
   */
  function holdFieldZoom(held: boolean): void {
    if (typeof CSS === 'undefined' || !CSS.supports('-webkit-touch-callout', 'none')) return;
    viewport?.setAttribute('content', viewportContent + (held ? ', maximum-scale=1' : ''));
  }

  function releaseRedeemForm(): void {
    redeemIntent = null;
    redeemCode.disabled = false;
    setBusy(redeemSubmit, false, '확인하는 중', '확인하기');
  }

  function resetRedeemForm(): void {
    releaseRedeemForm();
    redeemCode.value = '';
    redeemCode.setAttribute('aria-invalid', 'false');
    redeemMessage.textContent = '';
  }

  function showRedeemError(message: string): void {
    // A disabled field cannot take the focus.
    releaseRedeemForm();
    redeemCode.setAttribute('aria-invalid', 'true');
    redeemMessage.textContent = message;
    safeFocus(redeemCode);
    revealInStep(redeemMessage);
  }

  function showRefusedCode(title: string, message: string | TextParts): void {
    resetRedeemForm();
    usedTitle.textContent = title;
    usedMessage.replaceChildren(...(typeof message === 'string' ? [message] : message));
    setView('used');
  }

  async function submitRedeem(event: Event): Promise<void> {
    event.preventDefault();
    if (
      redeemIntent ||
      !currentAccountScope ||
      document.documentElement.dataset.view !== 'redeem'
    ) {
      return;
    }
    const code = normalizeRedeemCode(redeemCode.value);
    if (!code) {
      showRedeemError('리딤 코드를 입력해 주세요.');
      return;
    }
    const intent = {};
    const generation = accountGeneration;
    const scope = currentAccountScope;
    redeemIntent = intent;
    const isCurrent = () =>
      redeemIntent === intent &&
      accountGeneration === generation &&
      currentAccountScope === scope &&
      document.documentElement.dataset.view === 'redeem';
    redeemCode.value = code;
    redeemCode.disabled = true;
    // A disabled field can lose the focus without a blur event.
    holdFieldZoom(false);
    setBusy(redeemSubmit, true, '확인하는 중', '확인하기');
    redeemCode.setAttribute('aria-invalid', 'false');
    redeemMessage.textContent = '';

    try {
      const payload = await requestJson(REDEEM_ENDPOINT, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-MXQR-Account-CSRF': '1',
          'X-MXQR-Account-Expected-Scope': scope,
        },
        body: JSON.stringify({ code: code }),
      });
      if (!isCurrent()) return;
      if (payload.outcome !== 'redeemed' && payload.outcome !== 'already_redeemed') {
        throw makeApiError('INVALID_RESPONSE', 502);
      }
      const roomCode = normalizeRoomCode(payload.roomCode);
      const roomGeneration = normalizeRoomGeneration(payload.roomGeneration);
      if (!roomCode || roomGeneration === null || typeof payload.setupRequired !== 'boolean') {
        throw makeApiError('INVALID_RESPONSE', 502);
      }
      redeemCode.value = '';
      // A status read started before this accepted mutation may still carry
      // the pre-redemption view. Re-read it after completion, preserving any
      // account-change signal instead of allowing that snapshot to undo success.
      sessionMutationRevision += 1;
      renderSuccess({
        roomCode: roomCode,
        roomGeneration: roomGeneration,
        setupRequired: payload.setupRequired,
      });
    } catch (error) {
      if (!isCurrent()) return;
      const apiError = isApiError(error) ? error : makeApiError('NETWORK_ERROR', 0);
      if (apiError.code === 'REDEEM_CODE_USED') {
        showRefusedCode(
          '아쉽게도 이미 사용된 코드예요',
          '다른 리딤 코드가 있다면 다시 입력해 주세요.',
        );
        return;
      }
      if (apiError.code === 'REDEEM_CODE_REVOKED') {
        showRefusedCode('더 이상 사용할 수 없는 코드예요', [
          '취소된 코드예요. ',
          ...contactParts(),
        ]);
        return;
      }
      if (apiError.code === 'ACCOUNT_SESSION_CHANGED') {
        resetRedeemForm();
        showToast('로그인 상태를 다시 확인해 주세요');
        await loadSession();
      } else if (apiError.code === 'REDEEM_CODE_INVALID') {
        showRedeemError('리딤 코드를 확인해 주세요.');
      } else if (apiError.code === 'ACCOUNT_SESSION_REQUIRED' || apiError.status === 401) {
        resetRedeemForm();
        renderLogin(false);
        loginMessage.textContent = '로그인이 만료됐어요. 다시 로그인해 주세요.';
      } else if (apiError.code === 'ACCOUNT_PROFILE_REQUIRED') {
        resetRedeemForm();
        needsProfile = true;
        profilePromptOffered = true;
        renderLogin(true);
        openNicknameDialog();
      } else if (apiError.code === 'ACCOUNT_PRO_ROOM_LIMIT_REACHED') {
        resetRedeemForm();
        showNotice(
          '이 계정에는 이미 PRO 방이 있어요',
          'PRO 방은 계정당 하나만 받을 수 있어요.',
          false,
        );
      } else if (apiError.code === 'CAMPAIGN_NOT_ACTIVE') {
        resetRedeemForm();
        loadSession().catch(reportUnexpectedAsyncFailure);
      } else if (apiError.code === 'PRO_GRANT_UNAVAILABLE' && apiError.status === 409) {
        // The room this account got earlier was withdrawn. The same code with
        // 503 is a passing server fault, which keeps the code for another try.
        resetRedeemForm();
        showUnavailableRoomNotice();
      } else if (apiError.status === 429) {
        showRedeemError('지금 요청이 많아요. 1분쯤 뒤에 다시 시도해 주세요.');
      } else {
        showRedeemError('연결이 원활하지 않아요. 잠시 후 다시 시도해 주세요.');
      }
    } finally {
      if (isCurrent()) releaseRedeemForm();
    }
  }

  /**
   * Copies from a hidden field while the tap is still being handled, as the
   * app does (copyTextToClipboard in src/ui/dom.ts): the browser inside some
   * apps refuses the Clipboard API. A classic script cannot import it.
   */
  function copyFromField(text: string): boolean {
    if (typeof document.execCommand !== 'function') return false;
    const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.setAttribute('aria-hidden', 'true');
    field.style.cssText =
      'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
    document.body.appendChild(field);
    try {
      field.focus({ preventScroll: true });
      field.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      field.remove();
      active?.focus({ preventScroll: true });
    }
  }

  async function copyText(value: string): Promise<void> {
    if (!copyFromField(value)) await navigator.clipboard.writeText(value);
  }

  async function requestSetupTarget(
    expectedRoomCode: string,
    expectedRoomGeneration: number,
  ): Promise<string> {
    const payload = await requestJson(SETUP_LINK_ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-MXQR-Account-CSRF': '1',
      },
      body: JSON.stringify({}),
    });
    const roomCode = normalizeRoomCode(payload.roomCode);
    const roomGeneration = normalizeRoomGeneration(payload.roomGeneration);
    if (
      roomCode !== expectedRoomCode ||
      roomGeneration !== expectedRoomGeneration ||
      typeof payload.setupRequired !== 'boolean'
    ) {
      throw makeApiError('INVALID_RESPONSE', 502);
    }
    if (!payload.setupRequired) return '/' + expectedRoomCode;

    // The link was made for this request. The server checks its age when it is
    // used; the clock of this device may be wrong.
    const target = safeRoomTarget(payload.activationUrl, expectedRoomCode);
    if (!target) throw makeApiError('INVALID_RESPONSE', 502);
    return target;
  }

  accountAction.addEventListener('click', function () {
    if (needsProfile) openNicknameDialog();
    else openGoogleLogin();
  });

  redeemCode.addEventListener('input', function (event) {
    // Rewriting the text while an input method composes it would break it up.
    if (!(event as InputEvent).isComposing) normalizeRedeemInput();
    redeemCode.setAttribute('aria-invalid', 'false');
    redeemMessage.textContent = '';
  });
  redeemCode.addEventListener('compositionend', normalizeRedeemInput);
  // iOS may read the limit before the focus event, so a touch sets it already.
  redeemCode.addEventListener('pointerdown', function () {
    if (!redeemCode.disabled) holdFieldZoom(true);
  });
  redeemCode.addEventListener('pointercancel', function () {
    if (document.activeElement !== redeemCode) holdFieldZoom(false);
  });
  redeemCode.addEventListener('focus', function () {
    holdFieldZoom(true);
  });
  redeemCode.addEventListener('blur', function () {
    holdFieldZoom(false);
  });
  addAsyncEventListener(redeemSubmit, 'click', submitRedeem);
  redeemCode.addEventListener('keydown', function (event) {
    // Safari sends the Enter that confirms composed text after the composition
    // has ended, marked only by keyCode 229.
    if (event.key !== 'Enter' || event.isComposing || event.keyCode === 229) return;
    event.preventDefault();
    submitRedeem(event).catch(reportUnexpectedAsyncFailure);
  });

  tryAnotherButton.addEventListener('click', function () {
    resetRedeemForm();
    setView('redeem');
  });

  noticeSignIn.addEventListener('click', function () {
    roomSignInRequested = true;
    renderLogin(false);
  });

  noticeRetry.addEventListener('click', function () {
    loadSession().catch(reportUnexpectedAsyncFailure);
  });

  addAsyncEventListener(nicknameForm, 'submit', saveNickname);
  nicknameCancel.addEventListener('click', function () {
    closeNicknameDialog();
    safeFocus(accountAction);
  });
  // Escape and the Android back button wait for a running save like Cancel does.
  nicknameDialog.addEventListener('cancel', function (event) {
    if (nicknameIntent && nicknameIntent.pending) event.preventDefault();
  });
  nicknameDialog.addEventListener('close', function () {
    if (nicknameDialog.open) return;
    // A repeated Escape closes the dialog without asking, so bring it back
    // until the save settles.
    if (nicknameIntent && nicknameIntent.pending) showNicknameDialog();
    else closeNicknameDialog();
  });
  window.visualViewport?.addEventListener('resize', fitNicknameDialog);
  window.visualViewport?.addEventListener('scroll', fitNicknameDialog);
  nicknameInput.addEventListener('input', function () {
    nicknameInput.setAttribute('aria-invalid', 'false');
    nicknameMessage.textContent = '12자 이내로 입력해 주세요.';
    nicknameMessage.classList.remove('is-error');
  });

  addAsyncEventListener(copyRoomButton, 'click', async function () {
    if (!currentRoomCode || document.documentElement.dataset.view !== 'success') return;
    const roomCode = currentRoomCode;
    const generation = accountGeneration;
    const isCurrent = () =>
      generation === accountGeneration &&
      roomCode === currentRoomCode &&
      document.documentElement.dataset.view === 'success';
    try {
      await copyText(roomCode);
      if (isCurrent()) showToast('방 번호를 복사했어요');
    } catch (_error) {
      if (isCurrent()) showToast('방 번호는 ' + roomCode + '번이에요');
    }
  });

  addAsyncEventListener(openRoomButton, 'click', async function () {
    if (
      setupIntent ||
      !currentAccountScope ||
      !currentRoomCode ||
      currentRoomGeneration === null ||
      document.documentElement.dataset.view !== 'success'
    ) {
      return;
    }
    if (!roomSetupRequired) {
      window.location.assign('/' + currentRoomCode);
      return;
    }

    const expectedRoomCode = currentRoomCode;
    const expectedRoomGeneration = currentRoomGeneration;
    const intent = {};
    const generation = accountGeneration;
    setupIntent = intent;
    const isCurrent = () =>
      setupIntent === intent &&
      generation === accountGeneration &&
      currentRoomCode === expectedRoomCode &&
      currentRoomGeneration === expectedRoomGeneration &&
      document.documentElement.dataset.view === 'success';
    setBusy(openRoomButton, true, '불러오는 중', '방 설정 시작하기');
    try {
      const target = await requestSetupTarget(expectedRoomCode, expectedRoomGeneration);
      if (!isCurrent()) return;
      window.location.assign(target);
    } catch (error) {
      if (!isCurrent()) return;
      const apiError = isApiError(error) ? error : makeApiError('NETWORK_ERROR', 0);
      if (apiError.code === 'ACCOUNT_SESSION_REQUIRED' || apiError.status === 401) {
        showToast('로그인 상태를 다시 확인해 주세요');
        await loadSession();
      } else if (apiError.code === 'ACCOUNT_PROFILE_REQUIRED') {
        await loadSession();
      } else if (apiError.status === 429) {
        showToast('지금 요청이 많아요\n1분쯤 뒤에 다시 시도해 주세요');
      } else {
        showToast('방 설정 링크를 불러오지 못했어요\n다시 시도해 주세요');
      }
    } finally {
      if (isCurrent()) {
        setupIntent = null;
        setBusy(openRoomButton, false, '불러오는 중', '방 설정 시작하기');
      }
    }
  });

  window.addEventListener('message', function (event) {
    if (event.origin === window.location.origin) handleAuthSignal(event.data);
  });
  window.addEventListener('storage', function (event) {
    if (event.key !== ACCOUNT_SYNC_STORAGE_KEY || !event.newValue) return;
    let data: unknown;
    try {
      data = JSON.parse(event.newValue);
    } catch (_error) {
      return;
    }
    handleAuthSignal(data);
  });
  window.addEventListener('focus', function () {
    if (authPopup) refreshAfterAuthSignal().catch(reportUnexpectedAsyncFailure);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible' && authPopup) {
      refreshAfterAuthSignal().catch(reportUnexpectedAsyncFailure);
    }
  });

  if (typeof BroadcastChannel !== 'undefined') {
    try {
      authChannel = new BroadcastChannel(ACCOUNT_SYNC_CHANNEL);
      authChannel.addEventListener('message', function (event) {
        handleAuthSignal(event.data);
      });
    } catch (_error) {
      authChannel = null;
    }
  }
  window.addEventListener('pagehide', function () {
    stopAuthPopupMonitor();
    try {
      if (authChannel) authChannel.close();
    } catch (_error) {
      // Page teardown is best-effort.
    }
  });

  loadSession().catch(reportUnexpectedAsyncFailure);
})();
