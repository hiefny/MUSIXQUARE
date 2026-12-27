type AdminTimestamp = string | number | null | undefined;

interface ProGrantPool {
  readonly firstRoomCode: string;
  readonly lastRoomCode: string;
  readonly roomCount: number;
}

interface ProGrantCounts {
  readonly available?: number;
  readonly redeemed?: number;
  readonly revoked?: number;
  readonly total?: number;
}

interface ProGrantCampaign {
  readonly counts?: ProGrantCounts;
  readonly endsAt: AdminTimestamp;
  readonly firstRoomCode?: string;
  readonly perAccountLimit: number;
  readonly pool?: ProGrantPool;
  readonly roomCodes?: readonly string[];
  readonly roomCount?: number;
  readonly roomStartCode?: string;
  readonly slug: string;
  readonly startsAt: AdminTimestamp;
  readonly status?: string;
  readonly title: string;
}

interface ProGrantCampaignEntry extends Partial<ProGrantCampaign> {
  readonly campaign?: ProGrantCampaign;
  readonly counts?: ProGrantCounts;
  readonly isDraft?: boolean;
  readonly pool?: ProGrantPool;
  readonly roomCodes?: readonly string[];
  readonly roomLabelPrefix?: string;
  readonly voucherCounts?: ProGrantCounts;
}

interface NormalizedProGrantCampaignEntry extends ProGrantCampaignEntry {
  readonly campaign: ProGrantCampaign;
}

interface ProGrantConfig {
  readonly campaign: {
    readonly endsAt: number | null;
    readonly perAccountLimit: number;
    readonly roomCount?: number;
    readonly roomStartCode?: string;
    readonly slug: string;
    readonly startsAt: number;
    readonly title: string;
  };
  readonly isDraft: boolean;
  readonly roomCodes: readonly string[];
  readonly roomLabelPrefix: string;
}

interface ProGrantVoucher {
  readonly code: string;
  readonly roomCode: string;
}

interface ProGrantVoucherBatch {
  applied?: boolean;
  readonly campaign: {
    readonly endsAt: number | null;
    readonly perAccountLimit: number;
    readonly slug: string;
    readonly startsAt: number;
    readonly title: string;
  };
  readonly exportedAt: string;
  readonly format: typeof PRO_GRANT_VOUCHER_FILE_FORMAT;
  readonly pool: ProGrantPool;
  readonly requestId: string;
  readonly roomLabelPrefix: string;
  readonly vouchers: readonly ProGrantVoucher[];
  readonly warning: string;
}

interface ProRoomRecord {
  readonly activationState: string;
  readonly createdAt?: AdminTimestamp;
  label: string;
  readonly ownerAccountLinked?: boolean;
  readonly ownerHasAnotherRoom?: boolean;
  readonly ownerTransferPrepared?: boolean;
  readonly roomCode: string;
  readonly roomGeneration: number;
  readonly status: string;
  readonly suspensionReason?: string | null;
}

interface ProGrantInventoryGap {
  readonly reason: 'missing' | 'provisioning';
  readonly roomCode: string;
}

interface ProGrantInventory {
  readonly needsProvisioning: readonly ProGrantInventoryGap[];
  readonly ready: readonly ProRoomRecord[];
  readonly unavailable: readonly ProRoomRecord[];
}

interface VerifiedProGrantPool {
  readonly fingerprint: string;
  readonly inventory: ProGrantInventory;
  readonly verifiedAt: number;
}

interface PendingAnnouncementMutation {
  readonly requestId: string;
  readonly signature: string;
}

interface ServiceStatusPayload {
  readonly activatedAt: AdminTimestamp;
  readonly enabled: boolean;
  readonly revision: number;
  readonly settlesAt: AdminTimestamp;
  readonly updatedAt: AdminTimestamp;
}

interface ServiceStatusState extends Omit<ServiceStatusPayload, 'settlesAt'> {
  /** The performance.now() time at which the change has settled. */
  readonly settledAtTick: number;
}

interface AdminLatestLoad {
  readonly controller: AbortController;
  readonly key: string;
  readonly sessionEpoch: number;
}

interface AdminRequestFailure extends Error {
  code: string;
  payload?: AdminApiPayload;
  status?: number;
}

interface AdminFetchOptions extends Omit<RequestInit, 'headers' | 'method' | 'signal'> {
  readonly headers?: Readonly<Record<string, string>>;
  readonly maxResponseBytes?: number;
  readonly method?: string;
  readonly sessionBound?: boolean;
  readonly signal?: AbortSignal;
  readonly timeoutMs?: number;
}

interface AdminApiPayload {
  readonly alreadyRegistered?: boolean;
  readonly appBuildFloor?: unknown;
  readonly floorHistory?: unknown;
  readonly floorHistoryTruncated?: unknown;
  readonly suggestion?: unknown;
  readonly suggestions?: readonly AdminTranslationSuggestion[];
  readonly nextCursor?: string | null;
  readonly kind?: string;
  readonly version?: number;
  readonly exportedAt?: string;
  readonly drafts?: readonly unknown[];
  readonly accounts?: AdminAccountSummary | null;
  readonly active?: boolean;
  readonly activationUrl?: string;
  readonly announcement?: AdminAnnouncement;
  readonly apiKey?: string;
  readonly articles?: readonly AdminArticle[];
  readonly authenticated?: boolean;
  readonly campaign?: ProGrantCampaign;
  readonly campaigns?: readonly ProGrantCampaignEntry[];
  readonly cards?: readonly AdminMetricCard[];
  readonly changed?: boolean;
  readonly configured?: boolean;
  readonly count?: number;
  readonly counts?: ProGrantCounts;
  readonly error?: string;
  readonly expiresAt?: AdminTimestamp;
  readonly generatedAt?: AdminTimestamp;
  readonly history?: readonly AdminAnnouncementHistory[];
  readonly keys?: readonly DeveloperApiKey[];
  readonly key?: DeveloperApiKey;
  readonly label?: string;
  readonly lifetime?: AdminLifetimeMetrics | null;
  readonly mappings?: readonly ProGrantVoucherMapping[];
  readonly message?: string;
  readonly maxActiveKeys?: number;
  readonly note?: AdminAnnouncement;
  readonly ok?: boolean;
  readonly ownerAccountLinked?: boolean;
  readonly recoveryUrl?: string;
  readonly replayed?: boolean;
  readonly retainedRoomCode?: string;
  readonly requestId?: string;
  readonly revision?: number;
  readonly room?: ProRoomRecord;
  readonly roomCode?: string;
  readonly roomGeneration?: number;
  readonly rooms?: readonly ProRoomRecord[];
  readonly serviceStatus?: ServiceStatusPayload;
  readonly slug?: string;
  readonly source?: string;
  readonly status?: string;
  readonly summary?: AdminMetricsSummary;
  readonly suspensionReason?: string | null;
  readonly targetAccountId?: string;
  readonly targetNickname?: string;
  readonly transferUrl?: string;
  readonly truncated?: boolean;
  readonly voucherCounts?: ProGrantCounts;
}

interface AdminAnnouncement {
  readonly enabled?: boolean;
  readonly expiresAt?: AdminTimestamp;
  readonly id?: string;
  readonly message?: string;
  readonly updatedAt?: AdminTimestamp;
}

interface AdminAnnouncementHistory extends AdminAnnouncement {
  readonly action?: string;
}

interface AdminArticle {
  readonly hidden?: boolean;
  readonly href?: string;
  readonly pubDate?: AdminTimestamp;
  readonly slug?: string;
  readonly source?: string;
  readonly title?: string;
}

interface AdminTranslationSuggestion {
  readonly id: string;
  readonly locale: string;
  readonly surface: string;
  readonly key: string;
  readonly sourceEn: string;
  readonly sourceKo: string;
  readonly current: string;
  readonly proposed: string;
  readonly reason: string;
  readonly author: string;
  readonly createdAt: number;
  readonly status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  readonly revision: number;
  readonly votes: number;
  readonly outdated: boolean;
  readonly applied: boolean;
}

interface AdminMetricCard {
  readonly delta?: number | null;
  readonly label?: string;
  readonly value?: number | string;
}

interface AdminMetricBucket {
  readonly events: Readonly<Record<string, number>>;
  readonly start: string;
}

interface AdminMetricsSummary {
  readonly daily?: readonly AdminMetricBucket[];
  readonly daily30?: readonly AdminMetricBucket[];
  readonly hourly?: readonly AdminMetricBucket[];
  readonly last24?: Readonly<Record<string, number>>;
}

interface AdminAccountSummary {
  readonly inactiveAccounts: number;
  readonly inactiveDays: number;
  readonly nicknameCompleteAccounts: number;
  readonly totalAccounts: number;
}

interface AdminLifetimeMetricPoint {
  readonly guestJoins: number;
  readonly roomsOpened: number;
  readonly start: string;
}

interface AdminLifetimeMetrics {
  readonly points: readonly AdminLifetimeMetricPoint[];
  readonly startedAt: AdminTimestamp;
  readonly totals: {
    readonly guestJoins: number;
    readonly roomsOpened: number;
  };
}

interface DeveloperApiKey {
  readonly createdAt?: AdminTimestamp;
  readonly expiresAt?: AdminTimestamp;
  readonly keyId?: string;
  readonly label?: string;
  readonly lastUsedAt?: AdminTimestamp;
  readonly lastUsedHour?: AdminTimestamp;
  readonly scopes?: readonly string[];
  readonly status?: string;
}

interface DeveloperApiSecret {
  readonly apiKey: string;
  readonly keyId: string;
}

interface ProGrantVoucherMapping {
  readonly roomCode?: string;
  readonly roomGeneration?: number;
  readonly status?: string;
  readonly voucherId?: string;
}

interface ProRoomDestroyDialogElements {
  readonly cancelButton: HTMLButtonElement;
  readonly confirmButton: HTMLButtonElement;
  readonly dialog: HTMLDialogElement;
  readonly error: HTMLElement;
  readonly fieldLabel: HTMLElement;
  readonly form: HTMLFormElement;
  readonly input: HTMLInputElement;
  readonly title: HTMLElement;
}

interface ProRoomLegacyOwnerDetachDialogElements {
  readonly cancelButton: HTMLButtonElement;
  readonly confirmButton: HTMLButtonElement;
  readonly dialog: HTMLDialogElement;
  readonly error: HTMLElement;
  readonly form: HTMLFormElement;
  readonly retainedInput: HTMLInputElement;
  readonly targetInput: HTMLInputElement;
  readonly targetLabel: HTMLElement;
  readonly title: HTMLElement;
}

interface ProRoomTransferDialogElements {
  readonly cancelButton: HTMLButtonElement;
  readonly dialog: HTMLDialogElement;
  readonly error: HTMLElement;
  readonly form: HTMLFormElement;
  readonly input: HTMLInputElement;
  readonly issueButton: HTMLButtonElement;
  readonly title: HTMLElement;
}

interface ProRoomDialogTarget {
  busy: boolean;
  readonly requestId?: string;
  restoreFocus: HTMLElement | null;
  readonly roomCode: string;
  readonly roomGeneration: number;
}

// Null stands for the generation that has the room number now.
interface ProRoomActionResult {
  readonly roomGeneration: number | null;
  readonly message: string;
  readonly isError: boolean;
}

interface ProRoomApiKeyDraft {
  readonly label: string;
  readonly preset: string;
  readonly days: string;
}

type ProRoomApiRefresh = (message?: string, isError?: boolean, reload?: boolean) => Promise<void>;

const ADMIN_SCRIPT_VERSION = '9.0.888';

function reportUnexpectedAdminActionFailure(error: unknown): void {
  console.error('[admin] Unexpected asynchronous action failure.', error);
}

function addAsyncAdminEventListener(
  target: EventTarget | null,
  type: string,
  listener: (event: Event) => Promise<void>,
): void {
  target?.addEventListener(type, (event) => {
    listener(event).catch(reportUnexpectedAdminActionFailure);
  });
}

const root = document.querySelector<HTMLElement>('.admin-shell');
const loginPanel = document.querySelector<HTMLElement>('[data-login-panel]');
const dashboard = document.querySelector<HTMLElement>('[data-dashboard]');
const dashboardTitle = document.querySelector<HTMLElement>('[data-dashboard-title]');
const loginForm = document.querySelector<HTMLFormElement>('[data-login-form]');
const loginStatus = document.querySelector<HTMLElement>('[data-login-status]');
const cardsEl = document.querySelector<HTMLElement>('[data-metric-cards]');
const accountMetricsEl = document.querySelector<HTMLElement>('[data-account-metrics]');
const hourlyEl = document.querySelector<HTMLElement>('[data-hourly-chart]');
const dailyEl = document.querySelector<HTMLElement>('[data-daily-list]');
const monthlyEl = document.querySelector<HTMLElement>('[data-monthly-chart]');
const monthlyDayEl = document.querySelector<HTMLElement>('[data-monthly-day]');
const monthlyDayHint = monthlyDayEl?.textContent ?? '';
const signalEl = document.querySelector<HTMLElement>('[data-signal-grid]');
const lifetimeSinceEl = document.querySelector<HTMLElement>('[data-lifetime-since]');
const lifetimeMetricsEl = document.querySelector<HTMLElement>('[data-lifetime-metrics]');
const lifetimeChartEl = document.querySelector<HTMLElement>('[data-lifetime-chart]');
const adminTabs = [...document.querySelectorAll<HTMLButtonElement>('[data-admin-tab]')];
const adminViews = [...document.querySelectorAll<HTMLElement>('[data-admin-view]')];
const proRoomForm = document.querySelector<HTMLFormElement>('[data-pro-room-form]');
const proRoomCodeEl = document.querySelector<HTMLInputElement>('[data-pro-room-code]');
const proRoomLabelEl = document.querySelector<HTMLInputElement>('[data-pro-room-label]');
const proRoomRegisterBtn = document.querySelector<HTMLButtonElement>('[data-pro-room-register]');
const proRoomStatusEl = document.querySelector<HTMLElement>('[data-pro-room-status]');
const proRoomListStatusEl = document.querySelector<HTMLElement>('[data-pro-room-list-status]');
const proRoomListEl = document.querySelector<HTMLElement>('[data-pro-room-list]');
const proRoomSearchEl = document.querySelector<HTMLInputElement>('[data-pro-room-search]');
const proRoomClaimEl = document.querySelector<HTMLElement>('[data-pro-room-claim]');
const proRoomClaimTitleEl = document.querySelector<HTMLElement>('[data-pro-room-claim-title]');
const proRoomClaimExpiryEl = document.querySelector<HTMLElement>('[data-pro-room-claim-expiry]');
const proRoomClaimUrlEl = document.querySelector<HTMLInputElement>('[data-pro-room-claim-url]');
const proRoomClaimCopyBtn = document.querySelector<HTMLButtonElement>('[data-pro-room-claim-copy]');
const proRoomClaimDismissBtn = document.querySelector<HTMLButtonElement>(
  '[data-pro-room-claim-dismiss]',
);
const articleListEl = document.querySelector<HTMLElement>('[data-article-list]');
const articleStatusEl = document.querySelector<HTMLElement>('[data-article-status]');
const translationListEl = document.querySelector<HTMLElement>('[data-translation-list]');
const translationStatusEl = document.querySelector<HTMLElement>('[data-translation-status]');
const translationStatusFilter = document.querySelector<HTMLSelectElement>(
  '[data-translation-status-filter]',
);
const translationLocaleFilter = document.querySelector<HTMLSelectElement>(
  '[data-translation-locale-filter]',
);
const translationMoreBtn = document.querySelector<HTMLButtonElement>('[data-translation-more]');
const translationExportBtn = document.querySelector<HTMLButtonElement>('[data-translation-export]');
let translationsRequested = false;
let translationsLoaded = false;
let translationNextCursor: string | null = null;
let translationRows: {
  readonly item: AdminTranslationSuggestion;
  readonly row: HTMLElement;
}[] = [];
// The filter and length of the list as it was last loaded. The controls can
// already show another filter when a load failed.
let translationListFilter = '';
let translationListLength = 0;
const announcementForm = document.querySelector<HTMLFormElement>('[data-announcement-form]');
const announcementMessageEl = document.querySelector<HTMLTextAreaElement>(
  '[data-announcement-message]',
);
const announcementEnabledEl = document.querySelector<HTMLInputElement>(
  '[data-announcement-enabled]',
);
const announcementExpiresEl = document.querySelector<HTMLInputElement>(
  '[data-announcement-expires]',
);
const announcementStatusEl = document.querySelector<HTMLElement>('[data-announcement-status]');
const announcementPreviewEl = document.querySelector<HTMLElement>('[data-announcement-preview]');
const announcementClearBtn = document.querySelector<HTMLButtonElement>('[data-announcement-clear]');
const announcementHistoryStatusEl = document.querySelector<HTMLElement>(
  '[data-announcement-history-status]',
);
const announcementHistoryListEl = document.querySelector<HTMLElement>(
  '[data-announcement-history-list]',
);
const announcementTabEl = document.querySelector<HTMLButtonElement>(
  '[data-admin-tab="announcements"]',
);
const serviceStatusTrigger = document.querySelector<HTMLButtonElement>(
  '[data-service-status-trigger]',
);
const serviceStatusDot = document.querySelector<HTMLElement>('[data-service-status-dot]');
const serviceStatusLabel = document.querySelector<HTMLElement>('[data-service-status-label]');
const serviceStatusPanel = document.querySelector<HTMLElement>('[data-service-status-panel]');
const serviceStatusConfirmation = document.querySelector<HTMLElement>(
  '[data-service-status-confirmation]',
);
const serviceStatusConfirmationCopy = document.querySelector<HTMLElement>(
  '[data-service-status-confirmation-copy]',
);
const serviceStatusChangeBtn = document.querySelector<HTMLButtonElement>(
  '[data-service-status-change]',
);
const serviceStatusStateEl = document.querySelector<HTMLElement>('[data-service-status-state]');
const serviceStatusDescriptionEl = document.querySelector<HTMLElement>(
  '[data-service-status-description]',
);
const serviceStatusUpdatedAtEl = document.querySelector<HTMLElement>(
  '[data-service-status-updated]',
);
const serviceStatusErrorEl = document.querySelector<HTMLElement>('[data-service-status-error]');
const serviceStatusConfirmBtn = document.querySelector<HTMLButtonElement>(
  '[data-service-status-confirm]',
);
const serviceStatusPreviewBtn = document.querySelector<HTMLButtonElement>(
  '[data-service-status-preview]',
);
const serviceStatusCancelBtns = [
  ...document.querySelectorAll<HTMLButtonElement>('[data-service-status-cancel]'),
];
const serviceHistoryStatusEl = document.querySelector<HTMLElement>('[data-service-history-status]');
const serviceHistoryListEl = document.querySelector<HTMLElement>('[data-service-history-list]');
const serviceHistoryRefreshBtn = document.querySelector<HTMLButtonElement>(
  '[data-service-history-refresh]',
);
const appBuildFloorPanel = document.querySelector<HTMLElement>('[data-app-build-floor-panel]');
const appBuildFloorStateEl = document.querySelector<HTMLElement>('[data-app-build-floor-state]');
const appBuildFloorFactsEl = document.querySelector<HTMLElement>('[data-app-build-floor-facts]');
const appBuildFloorForm = document.querySelector<HTMLFormElement>('[data-app-build-floor-form]');
const appBuildFloorInput = document.querySelector<HTMLInputElement>('[data-app-build-floor-input]');
const appBuildFloorLowerBtn = document.querySelector<HTMLButtonElement>(
  '[data-app-build-floor-lower]',
);
const appBuildFloorRefreshBtn = document.querySelector<HTMLButtonElement>(
  '[data-app-build-floor-refresh]',
);
const appBuildFloorErrorEl = document.querySelector<HTMLElement>('[data-app-build-floor-error]');
const appBuildFloorHistoryStatusEl = document.querySelector<HTMLElement>(
  '[data-app-build-floor-history-status]',
);
const appBuildFloorHistoryListEl = document.querySelector<HTMLElement>(
  '[data-app-build-floor-history-list]',
);
// The status page note panel lives in the Maintenance view. An older shell
// paired with this script has none of these hooks, and the note stays idle.
const statusNotePanel = document.querySelector<HTMLElement>('[data-status-note-panel]');
const statusNoteForm = document.querySelector<HTMLFormElement>('[data-status-note-form]');
const statusNoteMessageEl = document.querySelector<HTMLTextAreaElement>(
  '[data-status-note-message]',
);
const statusNoteExpiresEl = document.querySelector<HTMLInputElement>('[data-status-note-expires]');
const statusNotePublishBtn = document.querySelector<HTMLButtonElement>(
  '[data-status-note-publish]',
);
const statusNoteClearBtn = document.querySelector<HTMLButtonElement>('[data-status-note-clear]');
const statusNoteStatusEl = document.querySelector<HTMLElement>('[data-status-note-status]');
const statusNoteErrorEl = document.querySelector<HTMLElement>('[data-status-note-error]');
const statusNotePreviewEl = document.querySelector<HTMLElement>('[data-status-note-preview]');
const statusNoteHistoryStatusEl = document.querySelector<HTMLElement>(
  '[data-status-note-history-status]',
);
const statusNoteHistoryListEl = document.querySelector<HTMLElement>(
  '[data-status-note-history-list]',
);
const updatedAtEl = document.querySelector<HTMLElement>('[data-updated-at]');
const refreshBtn = document.querySelector<HTMLButtonElement>('[data-refresh]');
const logoutBtn = document.querySelector<HTMLButtonElement>('[data-logout]');
const logoutRetryBtn = document.querySelector<HTMLButtonElement>('[data-logout-retry]');

const formatter = new Intl.NumberFormat();
// "1 room", "2 rooms"
const formatCount = (count: number, noun: string): string =>
  `${formatter.format(count)} ${noun}${count === 1 ? '' : 's'}`;
const ADMIN_REQUEST_TIMEOUT_MS = 20_000;
const ADMIN_RESPONSE_MAX_BYTES = 1_048_576;
let proRoomsLoaded = false;
let proRoomsSnapshot: readonly ProRoomRecord[] = [];
let proRoomSearchTimer: number | null = null;
let articlesLoaded = false;
let announcementLoaded = false;
let currentAnnouncementRevision: number | null = null;
let announcementDraftBaseline: string | null = null;
let announcementPersistedExpiresAt: string | null = null;
let announcementPersistedExpiresValue = '';
let pendingAnnouncementMutation: PendingAnnouncementMutation | null = null;
let announcementMutationBusy = false;
let announcementStoredMessage = '';
let announcementLive = false;
let serviceStatusLoaded = false;
let currentServiceStatus: ServiceStatusState | null = null;
let serviceStatusBusy = false;
let serviceStatusConfirmationRevision: number | null = null;
let serviceStatusRestoreConfirmationFocus = false;
let serviceStatusRequestId: string | null = null;
let serviceStatusSettleTimer: number | null = null;
let currentAppBuildFloor: AppBuildFloorAdminState | null = null;
let appBuildFloorBusy = false;
// Kept across an unknown outcome so a retry of the same lower replays it.
let pendingAppBuildFloorLower: AppBuildFloorLowerRequest | null = null;
let announcementExpiryTimer: number | null = null;
let statusNoteLoaded = false;
let currentStatusNoteRevision: number | null = null;
let statusNoteDraftBaseline: string | null = null;
let statusNotePersistedExpiresAt: string | null = null;
let statusNotePersistedExpiresValue = '';
let statusNoteStoredMessage = '';
let statusNoteLive = false;
let statusNoteStateText = '';
// Kept after a 5xx or an unknown outcome so a retry of the same change replays.
let pendingStatusNoteMutation: PendingAnnouncementMutation | null = null;
let statusNoteMutationBusy = false;
let statusNoteExpiryTimer: number | null = null;
let activeAdminTab = 'operations';
// When each tab last got its data. The header shows the time of the open one,
// and whether the last refresh left a section without its new data.
const adminTabUpdatedAt = new Map<string, AdminTimestamp>();
let adminSectionsFailed = false;
let shownAdminTabTime: string | null = null;
let adminSessionEpoch = 0;
let adminLogoutInFlight: Promise<void> | null = null;
const adminRequestControllers = new Set<AbortController>();
const adminLatestLoads = new Map<string, AbortController>();
const issuedActivationLinks = new Set<string>();
const issuedOwnerRecoveryLinks = new Set<string>();
const issuedOwnerTransferLinks = new Set<string>();
const expandedProRooms = new Set<string>();
const proRoomApiCache = new Map<string, AdminApiPayload>();
const proRoomApiSecrets = new Map<string, DeveloperApiSecret>();
const proRoomApiIssuanceOwners = new Map<string, symbol>();
const proRoomApiRequestGenerations = new Map<string, number>();
// Typed but not saved, by room and generation. The list rebuilds its forms.
const proRoomLabelDrafts = new Map<string, string>();
const proRoomApiKeyDrafts = new Map<string, ProRoomApiKeyDraft>();
// By room number. Most room actions rebuild the list, which drops the row.
const proRoomActionResults = new Map<string, ProRoomActionResult>();
let proRoomDestroyDialogElements: ProRoomDestroyDialogElements | null = null;
let proRoomDestroyTarget: ProRoomDialogTarget | null = null;
let proRoomLegacyOwnerDetachDialogElements: ProRoomLegacyOwnerDetachDialogElements | null = null;
let proRoomLegacyOwnerDetachTarget: ProRoomDialogTarget | null = null;
let proRoomTransferDialogElements: ProRoomTransferDialogElements | null = null;
let proRoomTransferTarget: ProRoomDialogTarget | null = null;
let visibleProRoomClaimIncarnation: string | null = null;
let proGrantCampaignListState: 'loading' | 'failed' | 'known' = 'loading';
let proGrantCampaignState: NormalizedProGrantCampaignEntry | null = null;
let proGrantCampaigns: NormalizedProGrantCampaignEntry[] = [];
let selectedProGrantCampaignSlug: string | null = null;
let proGrantCampaignDraft: NormalizedProGrantCampaignEntry | null = null;
// What the form was opened for. Its fields are kept until it opens for something
// else, or until this is null.
let proGrantCampaignFormEvent: NormalizedProGrantCampaignEntry | 'new' | null = null;
let verifiedProGrantPool: VerifiedProGrantPool | null = null;
let proGrantCampaignBusy = false;
let proGrantCampaignLoadErrorShown = false;
let pendingProGrantVoucherExport: ProGrantVoucherBatch | null = null;
let proGrantCampaignPanelEl: HTMLElement | null = null;
let proGrantCampaignListEl: HTMLElement | null = null;
let proGrantCampaignDetailEl: HTMLElement | null = null;
let proGrantCampaignTitleEl: HTMLElement | null = null;
let proGrantCampaignMetaEl: HTMLElement | null = null;
let proGrantCampaignEventLinkEl: HTMLElement | null = null;
let proGrantCampaignStateEl: HTMLElement | null = null;
let proGrantCampaignStatusEl: HTMLElement | null = null;
let proGrantCampaignCountsEl: HTMLElement | null = null;
let proGrantCampaignNewBtn: HTMLButtonElement | null = null;
let proGrantCampaignImportBtn: HTMLButtonElement | null = null;
let proGrantCampaignImportInput: HTMLInputElement | null = null;
let proGrantCampaignFormEl: HTMLFormElement | null = null;
let proGrantCampaignFormStatusEl: HTMLElement | null = null;
let proGrantCampaignFormCancelBtn: HTMLButtonElement | null = null;
let proGrantCampaignEditBtn: HTMLButtonElement | null = null;
let proGrantCampaignVerifyBtn: HTMLButtonElement | null = null;
let proGrantCampaignCreateBtn: HTMLButtonElement | null = null;
let proGrantCampaignApplyBtn: HTMLButtonElement | null = null;
let proGrantCampaignPauseBtn: HTMLButtonElement | null = null;
let proGrantCampaignEndBtn: HTMLButtonElement | null = null;
let proGrantCampaignRevokeBtn: HTMLButtonElement | null = null;
let proGrantCampaignExportEl: HTMLElement | null = null;
let proGrantCampaignDownloadBtn: HTMLButtonElement | null = null;
let proGrantCampaignCopyBtn: HTMLButtonElement | null = null;
let proGrantCampaignLinkCopyBtn: HTMLButtonElement | null = null;
const PRO_GRANT_ASAMO_SLUG = 'asamo-0';
const PRO_GRANT_ASAMO_TITLE = 'MUSIXQUARE ASAMO Event';
const PRO_GRANT_ASAMO_ROOM_CODES = Object.freeze(
  Array.from({ length: 50 }, (_, index) => String(100 + index).padStart(6, '0')),
);
const PRO_GRANT_MAX_CAMPAIGN_ROOMS = 100;
const PRO_GRANT_BUILTIN_CAMPAIGNS = Object.freeze({
  [PRO_GRANT_ASAMO_SLUG]: Object.freeze({
    slug: PRO_GRANT_ASAMO_SLUG,
    title: PRO_GRANT_ASAMO_TITLE,
    roomCodes: PRO_GRANT_ASAMO_ROOM_CODES,
    roomLabelPrefix: 'ASAMO 0',
  }),
});

function proGrantBuiltinCampaign(slug: unknown) {
  return slug === PRO_GRANT_ASAMO_SLUG ? PRO_GRANT_BUILTIN_CAMPAIGNS[PRO_GRANT_ASAMO_SLUG] : null;
}

function proGrantCampaignDisplayTitle(
  campaign: { slug?: unknown; title?: unknown } | null | undefined,
): string {
  if (campaign?.slug === PRO_GRANT_ASAMO_SLUG) return PRO_GRANT_ASAMO_TITLE;
  return typeof campaign?.title === 'string' ? campaign.title : '';
}
const PRO_GRANT_CODE_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const PRO_GRANT_VOUCHER_CODE_RE = /^MXQ(?:-[0-9A-HJKMNP-TV-Z]{5}){4}$/;
const PRO_GRANT_BATCH_REQUEST_ID_RE = /^batch_[A-Za-z0-9_-]{22}$/;
const PRO_GRANT_VOUCHER_FILE_FORMAT = 'mxqr-pro-grant-vouchers-v1';
const PRO_GRANT_VOUCHER_FILE_MAX_BYTES = 256 * 1024;
const PRO_GRANT_ROOM_PROVISION_CONCURRENCY = 4;
// The rules for a saved code file are the ones of scripts/pro-grant-campaign.mts,
// so that a file from either tool can be finished with the other. A classic
// script cannot import them.
const PRO_GRANT_VOUCHER_FILE_SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{0,62}[a-z0-9])?$/u;
const PRO_GRANT_VOUCHER_FILE_MAX_PER_ACCOUNT = 10;
const PRO_GRANT_RANGE_HINT = 'Enter a first room code and room count.';
const developerApiScopeLabels: Readonly<Record<string, string>> = Object.freeze({
  'room:read': 'Room',
  'playback:read': 'Playback read',
  'playback:control': 'Playback control',
  'queue:read': 'Playlist read',
  'queue:write': 'Playlist write',
  'media:upload': 'File upload',
  'effects:read': 'Effects read',
  'effects:control': 'Effects control',
});
const developerApiPresets: Readonly<Record<string, readonly string[]>> = Object.freeze({
  read: ['room:read', 'playback:read', 'queue:read', 'effects:read'],
  playlist: [
    'room:read',
    'playback:read',
    'playback:control',
    'queue:read',
    'queue:write',
    'media:upload',
    'effects:read',
  ],
  full: Object.keys(developerApiScopeLabels),
});
// The release workflow's Developer API smoke authenticates to this room with a
// stored key, so only this room offers No expiry. The App Worker accepts the
// No expiry lifetime there alone and keeps it as 36,525 days (100 years), since
// a key always has an expiry; the key list shows a key of exactly that lifetime
// as No expiry. developer-api-smoke-room-key.test.ts pins these three copies to
// cloudflare/app-worker.ts.
const DEVELOPER_API_SMOKE_ROOM_CODE = '000001';
const DEVELOPER_API_KEY_NO_EXPIRY_DAYS = 36_525;
const DEVELOPER_API_DAY_MS = 86_400_000;

function isDeveloperApiNoExpiryKey(key: DeveloperApiKey): boolean {
  const createdAt = key?.createdAt;
  const expiresAt = key?.expiresAt;
  return (
    typeof createdAt === 'number' &&
    typeof expiresAt === 'number' &&
    expiresAt - createdAt === DEVELOPER_API_KEY_NO_EXPIRY_DAYS * DEVELOPER_API_DAY_MS
  );
}

function createAdminRequestId(): string {
  if (typeof crypto?.randomUUID === 'function') return crypto.randomUUID();
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function bytesToAdminBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/u, '');
}

function createProGrantBatchRequestId(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return `batch_${bytesToAdminBase64Url(bytes)}`;
}

function createProGrantVoucherCode(): string {
  const entropy = new Uint8Array(13);
  crypto.getRandomValues(entropy);
  let bits = 0;
  let bitCount = 0;
  let encoded = '';
  for (const byte of entropy) {
    bits = (bits << 8) | byte;
    bitCount += 8;
    while (bitCount >= 5 && encoded.length < 20) {
      bitCount -= 5;
      encoded += PRO_GRANT_CODE_ALPHABET[(bits >>> bitCount) & 31] ?? '';
      bits &= (1 << bitCount) - 1;
    }
  }
  if (encoded.length !== 20) throw new Error('Secure voucher generation failed.');
  return `MXQ-${encoded.slice(0, 5)}-${encoded.slice(5, 10)}-${encoded.slice(10, 15)}-${encoded.slice(15)}`;
}

function campaignRoomCodesFromRange(startCode: unknown, roomCount: unknown): readonly string[] {
  const normalizedStart = normalizeProRoomCode(startCode);
  const normalizedCount = Number(roomCount);
  if (
    !normalizedStart ||
    !Number.isSafeInteger(normalizedCount) ||
    normalizedCount < 1 ||
    normalizedCount > PRO_GRANT_MAX_CAMPAIGN_ROOMS
  ) {
    throw new Error(
      `Check the first room code and room count (max ${PRO_GRANT_MAX_CAMPAIGN_ROOMS}).`,
    );
  }
  const first = Number(normalizedStart);
  const last = first + normalizedCount - 1;
  if (last > 99_999)
    throw new Error('The range exceeds six-digit PRO room codes beginning with 0.');
  return Object.freeze(
    Array.from({ length: normalizedCount }, (_, index) => String(first + index).padStart(6, '0')),
  );
}

function normalizeCampaignTimestamp(
  value: AdminTimestamp,
  fallback: number | null = null,
): number | null {
  if (value === null || value === undefined || value === '') return fallback;
  const number = typeof value === 'number' ? value : new Date(value).getTime();
  return Number.isSafeInteger(number) && number >= 0 ? number : fallback;
}

function formatCampaignLocalDateTime(value: AdminTimestamp): string {
  const timestamp = normalizeCampaignTimestamp(value);
  if (timestamp === null) return '';
  const date = new Date(timestamp);
  const offset = date.getTimezoneOffset() * 60_000;
  return new Date(timestamp - offset).toISOString().slice(0, 16);
}

function parseCampaignLocalDateTime(
  value: unknown,
  { required = false }: { readonly required?: boolean } = {},
): number | null {
  const normalized = String(value || '').trim();
  if (!normalized && !required) return null;
  const timestamp = new Date(normalized).getTime();
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new Error(required ? 'Enter a start time.' : 'Check the end time.');
  }
  return timestamp;
}

function proGrantCampaignRoomCodes(
  entry: ProGrantCampaignEntry | null | undefined,
): readonly string[] {
  const campaign = entry?.campaign || entry;
  const explicit = entry?.roomCodes || campaign?.roomCodes;
  if (Array.isArray(explicit) && explicit.length > 0) {
    const normalized = explicit.map(normalizeProRoomCode);
    const valid = normalized.filter((roomCode): roomCode is string => roomCode !== null);
    if (valid.length === normalized.length && new Set(valid).size === normalized.length) {
      return Object.freeze(valid);
    }
  }
  const builtin = proGrantBuiltinCampaign(campaign?.slug);
  if (builtin) return builtin.roomCodes;
  const pool = entry?.pool || campaign?.pool;
  if (pool && typeof pool === 'object') {
    const firstRoomCode = normalizeProRoomCode(pool.firstRoomCode);
    const lastRoomCode = normalizeProRoomCode(pool.lastRoomCode);
    const roomCount = Number(pool.roomCount);
    if (
      firstRoomCode &&
      lastRoomCode &&
      Number.isSafeInteger(roomCount) &&
      roomCount > 0 &&
      Number(lastRoomCode) - Number(firstRoomCode) + 1 === roomCount
    ) {
      try {
        return campaignRoomCodesFromRange(firstRoomCode, roomCount);
      } catch {
        return Object.freeze([]);
      }
    }
    return Object.freeze([]);
  }
  const startCode =
    entry?.roomStartCode ||
    campaign?.roomStartCode ||
    entry?.firstRoomCode ||
    campaign?.firstRoomCode;
  const roomCount = Number(entry?.roomCount || campaign?.roomCount);
  try {
    return campaignRoomCodesFromRange(startCode, roomCount);
  } catch {
    return Object.freeze([]);
  }
}

function proGrantCampaignConfig(
  entry: ProGrantCampaignEntry | null = selectedProGrantCampaign(),
): ProGrantConfig | null {
  if (!entry) return null;
  const campaign = entry.campaign || entry;
  const roomCodes = proGrantCampaignRoomCodes(entry);
  const builtin = proGrantBuiltinCampaign(campaign.slug);
  const startsAt = normalizeCampaignTimestamp(campaign.startsAt, Date.now());
  if (
    startsAt === null ||
    typeof campaign.slug !== 'string' ||
    typeof campaign.title !== 'string'
  ) {
    return null;
  }
  return {
    campaign: {
      slug: campaign.slug,
      title: campaign.title,
      startsAt,
      endsAt: normalizeCampaignTimestamp(campaign.endsAt),
      perAccountLimit: Number(campaign.perAccountLimit) || 1,
      ...(roomCodes.length > 0 ? { roomStartCode: roomCodes[0], roomCount: roomCodes.length } : {}),
    },
    roomCodes,
    roomLabelPrefix:
      entry.roomLabelPrefix || builtin?.roomLabelPrefix || String(campaign.title || campaign.slug),
    isDraft: entry.isDraft === true,
  };
}

function selectedProGrantCampaign(): NormalizedProGrantCampaignEntry | null {
  if (
    proGrantCampaignDraft?.campaign?.slug &&
    proGrantCampaignDraft.campaign.slug === selectedProGrantCampaignSlug
  ) {
    return proGrantCampaignDraft;
  }
  return (
    proGrantCampaigns.find(
      (entry) => (entry?.campaign?.slug || entry?.slug) === selectedProGrantCampaignSlug,
    ) || null
  );
}

function createProGrantVoucherExport(
  config: ProGrantConfig | null = proGrantCampaignConfig(),
): ProGrantVoucherBatch {
  if (!config?.campaign?.slug || config.roomCodes.length === 0) {
    throw new Error('Review the event and room range first.');
  }
  const requestId = createProGrantBatchRequestId();
  const seen = new Set<string>();
  const vouchers = config.roomCodes.map((roomCode) => {
    let code: string;
    do code = createProGrantVoucherCode();
    while (seen.has(code));
    seen.add(code);
    return { roomCode, code };
  });
  const firstRoomCode = config.roomCodes[0];
  const lastRoomCode = config.roomCodes.at(-1);
  if (!firstRoomCode || !lastRoomCode) throw new Error('Voucher room range is empty.');
  return {
    format: PRO_GRANT_VOUCHER_FILE_FORMAT,
    warning: 'PLAINTEXT VOUCHER CODES. Store and distribute securely.',
    exportedAt: new Date().toISOString(),
    requestId,
    campaign: {
      slug: config.campaign.slug,
      title: config.campaign.title,
      startsAt: config.campaign.startsAt,
      endsAt: config.campaign.endsAt,
      perAccountLimit: config.campaign.perAccountLimit,
    },
    pool: {
      firstRoomCode,
      lastRoomCode,
      roomCount: config.roomCodes.length,
    },
    roomLabelPrefix: config.roomLabelPrefix,
    vouchers,
  };
}

function proGrantVoucherFilename(batch: ProGrantVoucherBatch | null): string {
  const suffix = String(batch?.requestId || '').replace(/^batch_/u, '');
  const slug = String(batch?.campaign?.slug || 'pro-event');
  return `${slug}-${suffix || 'vouchers'}.json`;
}

function objectHasOnlyKeys(
  value: unknown,
  allowed: readonly string[],
): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).every((key) => allowed.includes(key))
  );
}

function parseProGrantVoucherExport(value: unknown): ProGrantVoucherBatch {
  if (
    !objectHasOnlyKeys(value, [
      'format',
      'warning',
      'exportedAt',
      'requestId',
      'campaign',
      'pool',
      'roomLabelPrefix',
      'vouchers',
    ]) ||
    value.format !== PRO_GRANT_VOUCHER_FILE_FORMAT ||
    typeof value.warning !== 'string' ||
    typeof value.exportedAt !== 'string' ||
    !Number.isFinite(Date.parse(value.exportedAt)) ||
    typeof value.requestId !== 'string' ||
    !PRO_GRANT_BATCH_REQUEST_ID_RE.test(value.requestId)
  ) {
    throw new Error('The code file is unsupported or corrupted.');
  }
  const campaign = value.campaign;
  if (
    !objectHasOnlyKeys(campaign, ['slug', 'title', 'startsAt', 'endsAt', 'perAccountLimit']) ||
    typeof campaign.slug !== 'string' ||
    !PRO_GRANT_VOUCHER_FILE_SLUG_RE.test(campaign.slug) ||
    typeof campaign.title !== 'string' ||
    campaign.title.trim() !== campaign.title ||
    campaign.title.length < 1 ||
    campaign.title.length > 100 ||
    !Number.isSafeInteger(campaign.startsAt) ||
    typeof campaign.startsAt !== 'number' ||
    campaign.startsAt < 0 ||
    (campaign.endsAt !== null &&
      (typeof campaign.endsAt !== 'number' ||
        !Number.isSafeInteger(campaign.endsAt) ||
        campaign.endsAt <= campaign.startsAt)) ||
    typeof campaign.perAccountLimit !== 'number' ||
    !Number.isSafeInteger(campaign.perAccountLimit) ||
    campaign.perAccountLimit < 1 ||
    campaign.perAccountLimit > PRO_GRANT_VOUCHER_FILE_MAX_PER_ACCOUNT
  ) {
    throw new Error('The event details in the code file are invalid.');
  }
  if (
    !Array.isArray(value.vouchers) ||
    value.vouchers.length < 1 ||
    value.vouchers.length > PRO_GRANT_MAX_CAMPAIGN_ROOMS
  ) {
    throw new Error('The redemption-code count in the code file is invalid.');
  }
  const seenCodes = new Set<string>();
  const seenRooms = new Set<string>();
  const vouchers = value.vouchers.map((voucher) => {
    if (
      !objectHasOnlyKeys(voucher, ['roomCode', 'code']) ||
      typeof voucher.roomCode !== 'string' ||
      !/^0\d{5}$/u.test(voucher.roomCode) ||
      seenRooms.has(voucher.roomCode) ||
      typeof voucher.code !== 'string' ||
      !PRO_GRANT_VOUCHER_CODE_RE.test(voucher.code) ||
      seenCodes.has(voucher.code)
    ) {
      throw new Error('A room code or redemption code in the file is invalid.');
    }
    seenRooms.add(voucher.roomCode);
    seenCodes.add(voucher.code);
    return { roomCode: voucher.roomCode, code: voucher.code };
  });
  // The rooms may have gaps and may be in any order.
  const roomCodes = vouchers.map((voucher) => voucher.roomCode).sort();
  const firstRoomCode = roomCodes[0];
  const lastRoomCode = roomCodes.at(-1);
  if (!firstRoomCode || !lastRoomCode) throw new Error('Voucher file contains no vouchers.');
  if (value.pool !== undefined) {
    const pool = value.pool;
    if (
      !objectHasOnlyKeys(pool, ['firstRoomCode', 'lastRoomCode', 'roomCount']) ||
      pool.firstRoomCode !== firstRoomCode ||
      pool.lastRoomCode !== lastRoomCode ||
      pool.roomCount !== roomCodes.length
    ) {
      throw new Error('The room ranges in the code file do not match.');
    }
  }
  const roomLabelPrefix =
    value.roomLabelPrefix === undefined ? campaign.title : String(value.roomLabelPrefix);
  if (
    !roomLabelPrefix ||
    roomLabelPrefix.length > 100 ||
    roomLabelPrefix.trim() !== roomLabelPrefix
  ) {
    throw new Error('The room label in the code file is invalid.');
  }
  return {
    format: value.format,
    warning: value.warning,
    exportedAt: value.exportedAt,
    requestId: value.requestId,
    campaign: {
      slug: campaign.slug,
      title: campaign.title,
      startsAt: campaign.startsAt,
      endsAt: campaign.endsAt,
      perAccountLimit: campaign.perAccountLimit,
    },
    pool: {
      firstRoomCode,
      lastRoomCode,
      roomCount: roomCodes.length,
    },
    roomLabelPrefix,
    vouchers,
  };
}

function sameImportedCampaign(
  existing: ProGrantCampaignEntry | null | undefined,
  imported: ProGrantVoucherBatch['campaign'],
): boolean {
  if (!existing) return true;
  const campaign = existing.campaign || existing;
  return (
    campaign.slug === imported.slug &&
    campaign.title === imported.title &&
    normalizeCampaignTimestamp(campaign.startsAt) === imported.startsAt &&
    normalizeCampaignTimestamp(campaign.endsAt) === imported.endsAt &&
    Number(campaign.perAccountLimit) === imported.perAccountLimit
  );
}

async function importProGrantVoucherExport(file: File | null | undefined): Promise<void> {
  if (!file || proGrantCampaignBusy) return;
  const sessionEpoch = adminSessionEpoch;
  setProGrantCampaignBusy(true);
  try {
    if (
      !Number.isSafeInteger(file.size) ||
      file.size < 1 ||
      file.size > PRO_GRANT_VOUCHER_FILE_MAX_BYTES
    ) {
      throw new Error('The code file must be a JSON file no larger than 256 KB.');
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error('The code file could not be read. Check that it is valid JSON.');
    }
    if (sessionEpoch !== adminSessionEpoch) return;
    const batch = parseProGrantVoucherExport(parsed);
    if (pendingProGrantVoucherExport && pendingProGrantVoucherExport.applied !== true) {
      const { applied: _applied, ...pendingBatch } = pendingProGrantVoucherExport;
      if (
        pendingBatch.requestId !== batch.requestId ||
        JSON.stringify(pendingBatch) !== JSON.stringify(batch)
      ) {
        throw new Error(
          `A code file for “${proGrantCampaignDisplayTitle(pendingProGrantVoucherExport.campaign)}” is already waiting to be applied.`,
        );
      }
    }
    await loadProGrantCampaignStatus();
    if (sessionEpoch !== adminSessionEpoch) return;
    const existing = proGrantCampaigns.find(
      (entry) => (entry.campaign || entry).slug === batch.campaign.slug,
    );
    const existingCampaign = existing?.campaign || existing;
    if (existingCampaign?.status && ['ended', 'revoked'].includes(existingCampaign.status)) {
      throw new Error('A code file cannot be imported into an event that has ended.');
    }
    // The server refuses such a new event, but only after step 3 added its rooms.
    if (!existing && batch.campaign.perAccountLimit !== 1) {
      throw new Error(
        'This event is not on the server yet, and a new event allows only 1 room per account.',
      );
    }
    if (!sameImportedCampaign(existing, batch.campaign)) {
      throw new Error('The event details stored on the server do not match the code file.');
    }
    const roomCodes = batch.vouchers.map((voucher) => voucher.roomCode).sort();
    const existingRoomCodes = proGrantCampaignRoomCodes(existing);
    if (
      existingRoomCodes.length > 0 &&
      (existingRoomCodes.length !== roomCodes.length ||
        existingRoomCodes.some((roomCode, index) => roomCode !== roomCodes[index]))
    ) {
      throw new Error('The room range stored on the server does not match the code file.');
    }
    pendingProGrantVoucherExport = batch;
    proGrantCampaignDraft = {
      campaign: {
        ...batch.campaign,
        status: existingCampaign?.status || 'not-created',
        roomStartCode: batch.pool.firstRoomCode,
        roomCount: batch.pool.roomCount,
      },
      counts: existing?.counts || {},
      pool: { ...batch.pool },
      roomCodes,
      roomLabelPrefix: batch.roomLabelPrefix,
      isDraft: true,
    };
    selectedProGrantCampaignSlug = batch.campaign.slug;
    proGrantCampaignState = proGrantCampaignDraft;
    verifiedProGrantPool = null;
    closeProGrantCampaignForm();
    renderProGrantCampaignState(proGrantCampaignDraft);
    setProGrantCampaignMessage(
      `Loaded ${formatCount(batch.vouchers.length, 'code')} for “${proGrantCampaignDisplayTitle(batch.campaign)}” into memory. You can safely continue the same batch at step 3.`,
    );
  } finally {
    setProGrantCampaignBusy(false);
  }
}

function downloadProGrantVoucherExport(
  batch: ProGrantVoucherBatch | null = pendingProGrantVoucherExport,
): boolean {
  if (!batch) return false;
  const { applied: _applied, ...exportedBatch } = batch;
  const blob = new Blob([`${JSON.stringify(exportedBatch, null, 2)}\n`], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = proGrantVoucherFilename(batch);
  link.rel = 'noopener';
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
  return true;
}

/**
 * Copies from a hidden field while the click is still being handled, as the
 * app does (copyTextToClipboard in src/ui/dom.ts): some browsers refuse the
 * Clipboard API. A classic script cannot import it.
 */
function copyFromField(text: string): boolean {
  if (typeof document.execCommand !== 'function') return false;
  const active = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  const field = document.createElement('textarea');
  field.value = text;
  field.readOnly = true;
  field.setAttribute('aria-hidden', 'true');
  field.style.cssText = 'position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;font-size:16px';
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

async function copyAdminText(text: string): Promise<void> {
  if (!copyFromField(text)) await navigator.clipboard.writeText(text);
}

async function copyProGrantVoucherExport(
  batch: ProGrantVoucherBatch | null = pendingProGrantVoucherExport,
): Promise<boolean> {
  if (!batch) return false;
  const text = batch.vouchers.map((voucher) => `${voucher.roomCode}\t${voucher.code}`).join('\n');
  await copyAdminText(text);
  return true;
}

function classifyProGrantRoomInventory(
  payload: AdminApiPayload,
  roomCodes: readonly string[],
): ProGrantInventory {
  if (!payload || !Array.isArray(payload.rooms)) {
    throw new Error('PRO room inventory response is invalid.');
  }
  const requested = new Set(roomCodes);
  const found = new Map<string, ProRoomRecord>();
  for (const room of payload.rooms) {
    if (!requested.has(room?.roomCode)) continue;
    if (
      found.has(room.roomCode) ||
      !Number.isSafeInteger(room.roomGeneration) ||
      room.roomGeneration < 0 ||
      typeof room.status !== 'string' ||
      !['unactivated', 'active'].includes(room.activationState)
    ) {
      throw new Error('PRO room inventory contains an invalid room record.');
    }
    found.set(room.roomCode, room);
  }
  const ready: ProRoomRecord[] = [];
  const needsProvisioning: ProGrantInventoryGap[] = [];
  const unavailable: ProRoomRecord[] = [];
  for (const roomCode of roomCodes) {
    const room = found.get(roomCode);
    if (!room) {
      needsProvisioning.push({ roomCode, reason: 'missing' });
    } else if (room.status === 'registered' && room.activationState === 'unactivated') {
      ready.push(room);
    } else if (room.status === 'provisioning' && room.activationState === 'unactivated') {
      needsProvisioning.push({ roomCode, reason: 'provisioning' });
    } else {
      unavailable.push(room);
    }
  }
  return { ready, needsProvisioning, unavailable };
}

async function loadProGrantRoomInventory(roomCodes: readonly string[]): Promise<ProGrantInventory> {
  return classifyProGrantRoomInventory(await fetchJson('/api/admin/pro-rooms'), roomCodes);
}

// A room that was registered before keeps its own label, so the label in the
// answer may differ from the one that was sent.
function validateAsamoProvisionedRoom(payload: AdminApiPayload, roomCode: string): ProRoomRecord {
  const room = payload?.room;
  if (
    room?.roomCode !== roomCode ||
    !Number.isSafeInteger(room?.roomGeneration) ||
    room.roomGeneration < 0 ||
    room.status !== 'registered' ||
    room.activationState !== 'unactivated'
  ) {
    throw new Error(`PRO room ${roomCode} provisioning response is invalid.`);
  }
  return room;
}

// After a failure no further room is sent. The requests already sent finish
// first, so nothing runs on behind the released buttons.
async function mapProGrantRoomPool<Item, Result>(
  items: readonly Item[],
  operation: (item: Item, index: number) => Promise<Result>,
): Promise<Result[]> {
  const results: Result[] = [];
  const failures: unknown[] = [];
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(PRO_GRANT_ROOM_PROVISION_CONCURRENCY, items.length) },
    async () => {
      while (failures.length === 0 && cursor < items.length) {
        const index = cursor;
        cursor += 1;
        const item = items[index];
        if (item === undefined) break;
        try {
          results[index] = await operation(item, index);
        } catch (error) {
          failures.push(error);
        }
      }
    },
  );
  await Promise.all(workers);
  if (failures.length > 0) throw failures[0];
  return results;
}

// Reads the list again instead of counting the answers, because a failed
// request can leave a room too.
async function describeNewProGrantRooms(before: ProGrantInventory): Promise<string> {
  const isMissing = (gap: ProGrantInventoryGap) => gap.reason === 'missing';
  const missing = before.needsProvisioning.filter(isMissing).map((gap) => gap.roomCode);
  const after = await loadProGrantRoomInventory(missing);
  const added = missing.length - after.needsProvisioning.filter(isMissing).length;
  if (added === 0) return 'No new rooms were added to PRO Rooms.';
  return `${formatter.format(added)} new ${added === 1 ? 'room was' : 'rooms were'} added to PRO Rooms.`;
}

async function provisionProGrantRoomPool(config: ProGrantConfig) {
  const before = await loadProGrantRoomInventory(config.roomCodes);
  if (before.unavailable.length > 0) {
    return { replayOnly: true, inventory: before, rooms: [] };
  }
  const sessionEpoch = adminSessionEpoch;
  const rooms = await mapProGrantRoomPool(config.roomCodes, async (roomCode) => {
    const label = `${String(config.roomLabelPrefix).slice(0, 55)} · ${roomCode}`;
    return validateAsamoProvisionedRoom(
      await fetchJson('/api/admin/pro-rooms', {
        method: 'POST',
        body: JSON.stringify({ roomCode, label }),
      }),
      roomCode,
    );
  }).catch(async (error: unknown) => {
    if (sessionEpoch !== adminSessionEpoch) throw error;
    const added = await describeNewProGrantRooms(before).catch(() => '');
    const reason = adminErrorMessage(error, 'A room could not be registered.');
    throw new Error(`${reason} Registration stopped. ${added}`.trim(), { cause: error });
  });
  const after = await loadProGrantRoomInventory(config.roomCodes);
  if (
    after.ready.length !== config.roomCodes.length ||
    after.needsProvisioning.length > 0 ||
    after.unavailable.length > 0
  ) {
    throw new Error('Not every event room is safely prepared in an inactive state.');
  }
  return { replayOnly: false, inventory: after, rooms };
}

function mountProGrantCampaignPanel(): void {
  const registerPanel = document.querySelector<HTMLElement>('.pro-room-register-panel');
  if (!registerPanel || document.querySelector('[data-pro-grant-campaign]')) return;
  const panel = document.createElement('section');
  panel.className = 'panel pro-grant-campaign-panel';
  panel.dataset.proGrantCampaign = '';
  panel.innerHTML = `
    <div class="panel-head pro-grant-campaign-head">
      <div>
        <h2>PRO Events</h2>
        <p>Create events and manage redemption progress and publication status in one place.</p>
      </div>
      <div class="pro-grant-head-actions">
        <button class="is-secondary" type="button" data-pro-grant-import>Import code file</button>
        <button class="is-secondary" type="button" data-pro-grant-new>New event</button>
        <input data-pro-grant-import-input type="file" accept="application/json,.json" hidden>
      </div>
    </div>
    <form class="pro-grant-campaign-form" data-pro-grant-create-form hidden>
      <div class="pro-grant-form-heading">
        <div>
          <h3 data-pro-grant-form-title>New event</h3>
          <p>Room ranges are checked for conflicts before anything is saved.</p>
        </div>
        <button class="is-quiet" type="button" data-pro-grant-form-cancel>Close</button>
      </div>
      <div class="pro-grant-form-grid">
        <label class="pro-room-field pro-grant-form-wide">
          <span>Event name</span>
          <input name="title" maxlength="80" autocomplete="off" placeholder="MUSIXQUARE ASAMO Event" required>
        </label>
        <label class="pro-room-field">
          <span>URL slug</span>
          <input name="slug" maxlength="48" inputmode="url" autocomplete="off" placeholder="asamo-1" pattern="[a-z0-9]+(?:-[a-z0-9]+)*" required>
          <small>musixquare.com/events/<b data-pro-grant-slug-preview>event</b>/</small>
        </label>
        <label class="pro-room-field">
          <span>First room code</span>
          <input name="roomStartCode" inputmode="numeric" maxlength="6" autocomplete="off" placeholder="000200" pattern="0[0-9]{5}" required>
        </label>
        <label class="pro-room-field">
          <span>Room count</span>
          <input name="roomCount" type="number" min="1" max="${PRO_GRANT_MAX_CAMPAIGN_ROOMS}" value="50" required>
        </label>
        <label class="pro-room-field">
          <span>Starts</span>
          <input name="startsAt" type="datetime-local" required>
        </label>
        <label class="pro-room-field">
          <span>Automatic end (optional)</span>
          <input name="endsAt" type="datetime-local">
        </label>
      </div>
      <p class="pro-grant-range-preview" data-pro-grant-range-preview>${PRO_GRANT_RANGE_HINT}</p>
      <p class="pro-room-status" role="status" aria-live="polite" data-pro-grant-form-status></p>
      <button type="submit">Review event</button>
    </form>
    <div class="pro-grant-campaign-layout">
      <div class="pro-grant-campaign-list" data-pro-grant-list aria-label="Event list"></div>
      <section class="pro-grant-campaign-detail" data-pro-grant-detail>
        <div class="pro-grant-detail-head">
          <div>
            <h3 data-pro-grant-title>Select an event</h3>
            <p data-pro-grant-meta>Select an event from the list or create a new one.</p>
          </div>
          <span class="pro-grant-campaign-state" data-pro-grant-state>Loading</span>
        </div>
        <div class="pro-grant-event-link" data-pro-grant-event-link hidden>
          <a target="_blank" rel="noopener"></a>
          <button class="is-secondary" type="button" data-pro-grant-link-copy>Copy link</button>
        </div>
        <div class="pro-grant-campaign-summary" data-pro-grant-counts>Loading event status.</div>
        <ol class="pro-grant-workflow" aria-label="Event creation steps">
          <li><strong>Verify room codes</strong><span>Check for conflicts with other events or active rooms.</span></li>
          <li><strong>Save the codes</strong><span>Store the plaintext code file somewhere secure first.</span></li>
          <li><strong>Start the event</strong><span>Apply the exact saved batch to the server once.</span></li>
        </ol>
        <div class="pro-grant-campaign-actions pro-grant-workflow-actions">
          <button class="is-secondary" type="button" data-pro-grant-verify>1. Verify room codes</button>
          <button type="button" data-pro-grant-create disabled>2. Create code file</button>
          <button type="button" data-pro-grant-apply disabled>3. Start event</button>
          <button class="is-secondary" type="button" data-pro-grant-edit hidden>Edit details</button>
        </div>
        <div class="pro-grant-campaign-export" data-pro-grant-export hidden>
          <strong>Plaintext codes are held in this browser's memory.</strong>
          <p>The server cannot reveal them again. Store the downloaded file securely before leaving this page.</p>
          <div>
            <button class="is-secondary" type="button" data-pro-grant-download>Download again</button>
            <button class="is-secondary" type="button" data-pro-grant-copy>Copy room codes + codes</button>
          </div>
        </div>
        <div class="pro-grant-lifecycle">
          <div class="pro-grant-lifecycle-section">
            <div><strong>Publication</strong><p>A paused event can be resumed later.</p></div>
            <button class="is-secondary" type="button" data-pro-grant-pause disabled>Pause</button>
          </div>
          <div class="pro-grant-lifecycle-section is-danger-zone">
            <div><strong>End event</strong><p>Ending preserves unused codes; revoking permanently invalidates them. Already granted PRO rooms are unchanged.</p></div>
            <div>
              <button class="is-secondary" type="button" data-pro-grant-end disabled>End event</button>
              <button class="is-danger" type="button" data-pro-grant-revoke disabled>Revoke unused codes</button>
            </div>
          </div>
        </div>
      </section>
    </div>
    <p class="pro-room-status" role="status" aria-live="polite" data-pro-grant-status></p>
  `;
  registerPanel.insertAdjacentElement('afterend', panel);
  proGrantCampaignPanelEl = panel;
  proGrantCampaignListEl = panel.querySelector<HTMLElement>('[data-pro-grant-list]');
  proGrantCampaignDetailEl = panel.querySelector<HTMLElement>('[data-pro-grant-detail]');
  proGrantCampaignTitleEl = panel.querySelector<HTMLElement>('[data-pro-grant-title]');
  proGrantCampaignMetaEl = panel.querySelector<HTMLElement>('[data-pro-grant-meta]');
  proGrantCampaignEventLinkEl = panel.querySelector<HTMLElement>('[data-pro-grant-event-link]');
  proGrantCampaignStateEl = panel.querySelector<HTMLElement>('[data-pro-grant-state]');
  proGrantCampaignStatusEl = panel.querySelector<HTMLElement>('[data-pro-grant-status]');
  proGrantCampaignCountsEl = panel.querySelector<HTMLElement>('[data-pro-grant-counts]');
  proGrantCampaignNewBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-new]');
  proGrantCampaignImportBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-import]');
  proGrantCampaignImportInput = panel.querySelector<HTMLInputElement>(
    '[data-pro-grant-import-input]',
  );
  proGrantCampaignFormEl = panel.querySelector<HTMLFormElement>('[data-pro-grant-create-form]');
  proGrantCampaignFormStatusEl = panel.querySelector<HTMLElement>('[data-pro-grant-form-status]');
  proGrantCampaignFormCancelBtn = panel.querySelector<HTMLButtonElement>(
    '[data-pro-grant-form-cancel]',
  );
  proGrantCampaignEditBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-edit]');
  proGrantCampaignVerifyBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-verify]');
  proGrantCampaignCreateBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-create]');
  proGrantCampaignApplyBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-apply]');
  proGrantCampaignPauseBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-pause]');
  proGrantCampaignEndBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-end]');
  proGrantCampaignRevokeBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-revoke]');
  proGrantCampaignExportEl = panel.querySelector<HTMLElement>('[data-pro-grant-export]');
  proGrantCampaignDownloadBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-download]');
  proGrantCampaignCopyBtn = panel.querySelector<HTMLButtonElement>('[data-pro-grant-copy]');
  proGrantCampaignLinkCopyBtn = panel.querySelector<HTMLButtonElement>(
    '[data-pro-grant-link-copy]',
  );
}

function setStatus(message: string, isError = false): void {
  if (!loginStatus) return;
  loginStatus.textContent = message || '';
  loginStatus.classList.toggle('is-error', isError);
}

function setLoginFormDisabled(disabled: boolean): void {
  if (!loginForm) return;
  for (const control of loginForm.elements) {
    if (
      control instanceof HTMLButtonElement ||
      control instanceof HTMLInputElement ||
      control instanceof HTMLSelectElement ||
      control instanceof HTMLTextAreaElement ||
      control instanceof HTMLFieldSetElement
    ) {
      control.disabled = disabled;
    }
  }
  if (disabled) loginForm.setAttribute('aria-busy', 'true');
  else loginForm.removeAttribute('aria-busy');
}

function adminRequestError(code: string, message: string, cause?: unknown): AdminRequestFailure {
  const error: AdminRequestFailure = Object.assign(new Error(message), { code });
  if (cause !== undefined) error.cause = cause;
  return error;
}

function isAdminRequestFailure(value: unknown): value is AdminRequestFailure {
  return value instanceof Error && 'code' in value && typeof value.code === 'string';
}

function isAdminApiPayload(value: unknown): value is AdminApiPayload {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function invalidateAdminSession(): void {
  adminSessionEpoch += 1;
  for (const controller of adminRequestControllers) controller.abort();
  adminRequestControllers.clear();
  for (const controller of adminLatestLoads.values()) controller.abort();
  adminLatestLoads.clear();
  closeServiceStatusConfirmation({ restoreFocus: false });
  setServiceStatusBusy(false);
}

function beginAdminSession(): number {
  invalidateAdminSession();
  return adminSessionEpoch;
}

function beginLatestAdminLoad(key: string): AdminLatestLoad {
  adminLatestLoads.get(key)?.abort();
  const controller = new AbortController();
  adminLatestLoads.set(key, controller);
  return {
    key,
    controller,
    sessionEpoch: adminSessionEpoch,
  };
}

function isLatestAdminLoad(load: AdminLatestLoad): boolean {
  return (
    load?.sessionEpoch === adminSessionEpoch &&
    adminLatestLoads.get(load.key) === load.controller &&
    !load.controller.signal.aborted
  );
}

function finishLatestAdminLoad(load: AdminLatestLoad): void {
  if (adminLatestLoads.get(load.key) === load.controller) {
    adminLatestLoads.delete(load.key);
  }
}

function throwIfAdminLoadStale(load: AdminLatestLoad): void {
  if (!isLatestAdminLoad(load)) {
    throw adminRequestError('ADMIN_REQUEST_CANCELLED', 'Request cancelled.');
  }
}

async function readAdminResponseText(
  response: Response,
  maxBytes = ADMIN_RESPONSE_MAX_BYTES,
): Promise<string> {
  const contentLength = response.headers.get('Content-Length');
  if (contentLength !== null) {
    const parsedLength = Number(contentLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      await response.body?.cancel().catch(() => {});
      throw adminRequestError(
        'ADMIN_RESPONSE_TOO_LARGE',
        'The server returned an unexpectedly large response.',
      );
    }
  }
  if (!response.body?.getReader) {
    const text = await response.text();
    if (new TextEncoder().encode(text).byteLength > maxBytes) {
      throw adminRequestError(
        'ADMIN_RESPONSE_TOO_LARGE',
        'The server returned an unexpectedly large response.',
      );
    }
    return text;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let totalBytes = 0;
  let text = '';
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > maxBytes) {
        await reader.cancel().catch(() => {});
        throw adminRequestError(
          'ADMIN_RESPONSE_TOO_LARGE',
          'The server returned an unexpectedly large response.',
        );
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
    return text;
  } finally {
    reader.releaseLock();
  }
}

async function fetchJson(url: string, options: AdminFetchOptions = {}): Promise<AdminApiPayload> {
  const {
    method: optionMethod = 'GET',
    headers: optionHeaders = {},
    signal: callerSignal,
    timeoutMs = ADMIN_REQUEST_TIMEOUT_MS,
    maxResponseBytes = ADMIN_RESPONSE_MAX_BYTES,
    sessionBound = url !== '/api/admin/login' && url !== '/api/admin/session',
    ...requestOptions
  } = options;
  const method = String(optionMethod).toUpperCase();
  // A login leaves nothing to check before the next try.
  const isMutation = !['GET', 'HEAD'].includes(method) && url !== '/api/admin/login';
  const requestEpoch = adminSessionEpoch;
  const controller = new AbortController();
  adminRequestControllers.add(controller);
  const onCallerAbort = () => controller.abort();
  if (callerSignal?.aborted) controller.abort();
  else callerSignal?.addEventListener('abort', onCallerAbort, { once: true });
  let timedOut = false;
  let answered = false;
  const timeoutId = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const response = await fetch(url, {
      credentials: 'same-origin',
      ...requestOptions,
      method,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(!['GET', 'HEAD'].includes(method) ? { 'X-MXQR-Admin-CSRF': '1' } : {}),
        ...optionHeaders,
      },
    });
    const text = await readAdminResponseText(response, maxResponseBytes);
    answered = true;
    let body: unknown = {};
    if (text) {
      try {
        body = JSON.parse(text);
      } catch {
        throw adminRequestError('ADMIN_RESPONSE_INVALID', 'The server returned invalid JSON.');
      }
    }
    if (!isAdminApiPayload(body)) {
      throw adminRequestError('ADMIN_RESPONSE_INVALID', 'The server returned invalid JSON.');
    }
    if (sessionBound && requestEpoch !== adminSessionEpoch) {
      throw adminRequestError('ADMIN_REQUEST_CANCELLED', 'Request cancelled.');
    }
    if (!response.ok) {
      if (response.status === 401 && url !== '/api/admin/login') {
        showLogin(
          isAnnouncementDraftUnsaved() || isStatusNoteDraftUnsaved() || proRoomLabelDrafts.size > 0
            ? 'Admin session expired. Your unsaved text is kept.'
            : 'Admin session expired.',
        );
      }
      const error: AdminRequestFailure = Object.assign(
        new Error(body.error || `Request failed: ${response.status}`),
        { code: 'ADMIN_REQUEST_FAILED' },
      );
      error.status = response.status;
      error.payload = body;
      throw error;
    }
    return body;
  } catch (error) {
    if (isAdminRequestFailure(error) && Number.isInteger(error.status)) throw error;
    if (
      controller.signal.aborted ||
      (error instanceof DOMException && error.name === 'AbortError')
    ) {
      if (timedOut) {
        throw adminRequestError(
          isMutation ? 'ADMIN_MUTATION_OUTCOME_UNKNOWN' : 'ADMIN_REQUEST_TIMEOUT',
          isMutation
            ? 'Request timed out. The change may have completed; refresh before retrying.'
            : 'Request timed out. Refresh and try again.',
          error,
        );
      }
      throw adminRequestError('ADMIN_REQUEST_CANCELLED', 'Request cancelled.', error);
    }
    if (answered || isAdminRequestFailure(error)) throw error;
    // The browser says only that no answer arrived. A sign-in in front of this
    // page that ended looks the same as a lost connection.
    throw adminRequestError(
      isMutation ? 'ADMIN_MUTATION_OUTCOME_UNKNOWN' : 'ADMIN_SERVER_UNREACHABLE',
      isMutation
        ? 'No answer from the server. The change may have completed; refresh before retrying.'
        : 'The server could not be reached. Check the connection, or reload the page to sign in again.',
      error,
    );
  } finally {
    window.clearTimeout(timeoutId);
    callerSignal?.removeEventListener('abort', onCallerAbort);
    adminRequestControllers.delete(controller);
  }
}

function showLogin(
  message = '',
  {
    invalidateSession = true,
    discardDrafts = false,
  }: { readonly invalidateSession?: boolean; readonly discardDrafts?: boolean } = {},
): void {
  if (invalidateSession) invalidateAdminSession();
  closeProRoomDestroyDialog({ restoreFocus: false });
  closeProRoomLegacyOwnerDetachDialog({ restoreFocus: false });
  closeProRoomTransferDialog({ restoreFocus: false });
  clearProRoomClaimState();
  clearAllProRoomApiSecrets();
  expandedProRooms.clear();
  proRoomApiCache.clear();
  proRoomApiRequestGenerations.clear();
  proRoomActionResults.clear();
  if (discardDrafts) {
    proRoomLabelDrafts.clear();
    proRoomApiKeyDrafts.clear();
  }
  proRoomsLoaded = false;
  proRoomsSnapshot = [];
  if (proRoomSearchEl) proRoomSearchEl.value = '';
  proGrantCampaignListState = 'loading';
  proGrantCampaignState = null;
  proGrantCampaigns = [];
  selectedProGrantCampaignSlug = null;
  proGrantCampaignDraft = null;
  verifiedProGrantPool = null;
  pendingProGrantVoucherExport = null;
  if (discardDrafts && proGrantCampaignFormEl) {
    proGrantCampaignFormEvent = null;
    proGrantCampaignFormEl.hidden = true;
  }
  renderProGrantCampaignState(null);
  articlesLoaded = false;
  translationsRequested = false;
  translationsLoaded = false;
  translationNextCursor = null;
  translationRows = [];
  translationListFilter = '';
  translationListLength = 0;
  translationListEl?.replaceChildren();
  const translationCopy = document.querySelector<HTMLTextAreaElement>(
    '[data-translation-export-json]',
  );
  if (translationCopy) translationCopy.value = '';
  document.querySelector<HTMLElement>('[data-translation-export-copy]')?.setAttribute('hidden', '');
  announcementLoaded = false;
  adminTabUpdatedAt.clear();
  adminSectionsFailed = false;
  // A draft outlives a session that ended by itself. It keeps its baseline and
  // write fence, so it still conflicts if another session changed the notice.
  if (discardDrafts || !isAnnouncementDraftUnsaved()) {
    currentAnnouncementRevision = null;
    announcementDraftBaseline = null;
    announcementPersistedExpiresAt = null;
    announcementPersistedExpiresValue = '';
    pendingAnnouncementMutation = null;
  }
  setAnnouncementMutationBusy(false);
  resetStatusNote(!discardDrafts && isStatusNoteDraftUnsaved());
  serviceStatusLoaded = false;
  currentServiceStatus = null;
  serviceStatusRequestId = null;
  serviceHistoryListEl?.replaceChildren();
  if (serviceHistoryStatusEl) {
    serviceHistoryStatusEl.textContent = '';
    delete serviceHistoryStatusEl.dataset.state;
  }
  if (serviceHistoryRefreshBtn) serviceHistoryRefreshBtn.disabled = false;
  setAnnouncementActiveIndicator(false);
  renderServiceStatusUnavailable('');
  root?.classList.add('is-login');
  root?.classList.remove('is-dashboard');
  if (loginPanel) loginPanel.hidden = false;
  if (dashboard) dashboard.hidden = true;
  setStatus(message);
}

function showDashboard(): void {
  root?.classList.remove('is-login');
  root?.classList.add('is-dashboard');
  if (loginPanel) loginPanel.hidden = true;
  if (dashboard) dashboard.hidden = false;
}

function normalizeServiceStatusPayload(payload: AdminApiPayload): ServiceStatusState {
  const value = payload?.serviceStatus;
  const revision = Number(value?.revision);
  if (
    !value ||
    typeof value !== 'object' ||
    typeof value.enabled !== 'boolean' ||
    !Number.isSafeInteger(revision) ||
    revision < 0
  ) {
    throw adminRequestError(
      'ADMIN_SERVICE_STATUS_INVALID',
      'The server returned an invalid service status.',
    );
  }
  const normalizeTimestamp = (timestamp: AdminTimestamp): string | null => {
    if (typeof timestamp !== 'string' || !timestamp) return null;
    return Number.isNaN(new Date(timestamp).getTime()) ? null : timestamp;
  };
  // Server times on both sides, so this computer's clock does not matter.
  const settlesAt = normalizeTimestamp(value.settlesAt);
  const settlesInMs =
    settlesAt && payload.generatedAt
      ? new Date(settlesAt).getTime() - new Date(payload.generatedAt).getTime()
      : 0;
  return {
    enabled: value.enabled,
    revision,
    updatedAt: normalizeTimestamp(value.updatedAt),
    activatedAt: normalizeTimestamp(value.activatedAt),
    settledAtTick: settlesInMs > 0 ? performance.now() + settlesInMs : 0,
  };
}

function clearServiceStatusSettleTimer(): void {
  if (serviceStatusSettleTimer !== null) {
    window.clearTimeout(serviceStatusSettleTimer);
    serviceStatusSettleTimer = null;
  }
}

function isServiceStatusSettling(
  status: ServiceStatusState | null = currentServiceStatus,
): boolean {
  return status !== null && status.settledAtTick > performance.now();
}

function serviceStatusStateName(status: ServiceStatusState | null = currentServiceStatus): string {
  if (!status) return 'unknown';
  if (isServiceStatusSettling(status)) return status.enabled ? 'activating' : 'resuming';
  return status.enabled ? 'maintenance' : 'operational';
}

function scheduleServiceStatusSettlement(status: ServiceStatusState): void {
  clearServiceStatusSettleTimer();
  if (!isServiceStatusSettling(status)) return;
  const checkSettlement = () => {
    const remainingMs = status.settledAtTick - performance.now();
    if (remainingMs > 0) {
      serviceStatusSettleTimer = window.setTimeout(
        checkSettlement,
        Math.min(remainingMs + 50, 2_147_000_000),
      );
      return;
    }
    serviceStatusSettleTimer = null;
    if (currentServiceStatus?.revision !== status.revision) return;
    renderServiceStatus(currentServiceStatus);
    if (currentServiceStatus.enabled) {
      if (updatedAtEl) {
        const statusTime = currentServiceStatus.activatedAt || currentServiceStatus.updatedAt;
        setAdminLine(
          updatedAtEl,
          `Maintenance active${statusTime ? ` since ${formatAdminDateTime(statusTime)}` : ''}`,
        );
      }
    } else if (!dashboard?.hidden) {
      refreshAllDashboardData().catch((error) => {
        showAdminLineError(updatedAtEl, error, 'Analytics refresh failed.');
      });
    }
  };
  checkSettlement();
}

function renderServiceStatusUnavailable(message = 'Service status unavailable.'): void {
  clearServiceStatusSettleTimer();
  closeServiceStatusConfirmation();
  serviceStatusLoaded = false;
  currentServiceStatus = null;
  const state = 'unknown';
  for (const element of [serviceStatusTrigger, serviceStatusDot, serviceStatusPanel]) {
    if (element) element.dataset.state = state;
  }
  if (serviceStatusLabel) serviceStatusLabel.textContent = 'Maintenance';
  if (serviceStatusTrigger)
    serviceStatusTrigger.setAttribute('aria-label', 'Maintenance, service status unavailable');
  if (serviceStatusStateEl) serviceStatusStateEl.textContent = 'Status unavailable';
  if (serviceStatusDescriptionEl) {
    serviceStatusDescriptionEl.textContent =
      'The current service state could not be verified. Refresh before making a change.';
  }
  if (serviceStatusUpdatedAtEl) serviceStatusUpdatedAtEl.textContent = '';
  if (serviceStatusErrorEl) {
    serviceStatusErrorEl.textContent = message;
    serviceStatusErrorEl.hidden = !message;
  }
  if (serviceStatusConfirmBtn) serviceStatusConfirmBtn.disabled = true;
  if (serviceStatusChangeBtn) serviceStatusChangeBtn.disabled = true;
  restoreServiceStatusConfirmationFocus();
}

function renderServiceStatus(status: ServiceStatusState): void {
  if (serviceStatusConfirmationRevision !== status.revision) closeServiceStatusConfirmation();
  currentServiceStatus = status;
  serviceStatusLoaded = true;
  serviceStatusRequestId = null;
  const state = serviceStatusStateName(status);
  const settling = isServiceStatusSettling(status);
  for (const element of [serviceStatusTrigger, serviceStatusDot, serviceStatusPanel]) {
    if (element) element.dataset.state = state;
  }
  if (serviceStatusLabel) serviceStatusLabel.textContent = 'Maintenance';
  if (serviceStatusTrigger) {
    serviceStatusTrigger.setAttribute(
      'aria-label',
      state === 'activating'
        ? 'Maintenance, activating maintenance mode'
        : state === 'resuming'
          ? 'Maintenance, resuming service'
          : status.enabled
            ? 'Maintenance, maintenance active'
            : 'Maintenance, service operational',
    );
  }
  if (serviceStatusStateEl) {
    serviceStatusStateEl.textContent =
      state === 'activating'
        ? 'Activating maintenance...'
        : state === 'resuming'
          ? 'Resuming service...'
          : status.enabled
            ? 'Maintenance active'
            : 'Operational';
  }
  if (serviceStatusDescriptionEl) {
    serviceStatusDescriptionEl.textContent =
      state === 'activating'
        ? 'Maintenance mode is being applied across services.'
        : state === 'resuming'
          ? 'Service is resuming. Some requests may remain unavailable briefly.'
          : status.enabled
            ? 'Maintenance mode is enabled. New public traffic is restricted.'
            : 'MUSIXQUARE is available.';
  }
  const statusTime = status.enabled ? status.activatedAt || status.updatedAt : status.updatedAt;
  if (serviceStatusUpdatedAtEl) {
    serviceStatusUpdatedAtEl.textContent = settling
      ? `${status.enabled ? 'Maintenance refresh' : 'Service resume'} in progress`
      : statusTime
        ? `${status.enabled ? 'Active since' : 'Last changed'} ${formatAdminDateTime(statusTime)}`
        : '';
  }
  if (serviceStatusErrorEl) {
    serviceStatusErrorEl.textContent = '';
    serviceStatusErrorEl.hidden = true;
  }
  if (serviceStatusConfirmBtn) {
    serviceStatusConfirmBtn.textContent = status.enabled ? 'Resume service' : 'Enter maintenance';
    serviceStatusConfirmBtn.dataset.action = status.enabled ? 'end' : 'enter';
    serviceStatusConfirmBtn.disabled =
      serviceStatusBusy || settling || serviceStatusConfirmationRevision !== status.revision;
  }
  if (serviceStatusChangeBtn) {
    serviceStatusChangeBtn.textContent = status.enabled
      ? 'End maintenance mode'
      : 'Enter maintenance mode';
    serviceStatusChangeBtn.dataset.action = status.enabled ? 'end' : 'enter';
    serviceStatusChangeBtn.disabled = serviceStatusBusy || settling;
  }
  if (status.enabled || settling) showMetricsMaintenanceNotice();
  scheduleServiceStatusSettlement(status);
  restoreServiceStatusConfirmationFocus();
}

function setServiceStatusBusy(busy: boolean, targetEnabled: boolean | null = null): void {
  serviceStatusBusy = busy;
  if (serviceStatusPanel) {
    if (busy) serviceStatusPanel.setAttribute('aria-busy', 'true');
    else serviceStatusPanel.removeAttribute('aria-busy');
  }
  if (serviceStatusChangeBtn) {
    serviceStatusChangeBtn.disabled =
      busy || !serviceStatusLoaded || isServiceStatusSettling(currentServiceStatus);
  }
  for (const button of serviceStatusCancelBtns) button.disabled = busy;
  if (serviceStatusConfirmBtn) {
    serviceStatusConfirmBtn.disabled =
      busy ||
      !serviceStatusLoaded ||
      isServiceStatusSettling(currentServiceStatus) ||
      serviceStatusConfirmationRevision !== currentServiceStatus?.revision;
    if (busy) {
      serviceStatusConfirmBtn.textContent = targetEnabled ? 'Entering...' : 'Ending...';
    } else if (currentServiceStatus) {
      serviceStatusConfirmBtn.textContent = currentServiceStatus.enabled
        ? 'Resume service'
        : 'Enter maintenance';
    }
  }
  if (!busy) restoreServiceStatusConfirmationFocus();
}

function closeServiceStatusConfirmation({ restoreFocus = true } = {}): void {
  if (!restoreFocus) serviceStatusRestoreConfirmationFocus = false;
  else if (serviceStatusConfirmation?.contains(document.activeElement)) {
    serviceStatusRestoreConfirmationFocus = true;
  }
  serviceStatusConfirmationRevision = null;
  if (serviceStatusConfirmation) serviceStatusConfirmation.hidden = true;
  if (serviceStatusConfirmBtn) serviceStatusConfirmBtn.disabled = true;
  serviceStatusChangeBtn?.setAttribute('aria-expanded', 'false');
}

function restoreServiceStatusConfirmationFocus(): void {
  if (!serviceStatusRestoreConfirmationFocus || serviceStatusBusy) return;
  serviceStatusRestoreConfirmationFocus = false;
  if (
    dashboard?.hidden ||
    document.querySelector<HTMLElement>('[data-admin-view="maintenance"]')?.hidden !== false ||
    (document.activeElement !== null &&
      document.activeElement !== document.body &&
      !serviceStatusConfirmation?.contains(document.activeElement))
  ) {
    return;
  }
  // While the new state settles, the change action is disabled; keep keyboard
  // focus on the selected Maintenance tab instead of the now-hidden action.
  const target = !serviceStatusConfirmation?.hidden
    ? serviceStatusConfirmBtn
    : serviceStatusChangeBtn?.disabled
      ? serviceStatusTrigger
      : serviceStatusChangeBtn;
  target?.focus();
}

function openServiceStatusConfirmation(): void {
  if (
    !serviceStatusConfirmation ||
    !serviceStatusLoaded ||
    !currentServiceStatus ||
    serviceStatusBusy ||
    isServiceStatusSettling(currentServiceStatus)
  ) {
    return;
  }
  serviceStatusConfirmationRevision = currentServiceStatus.revision;
  if (serviceStatusConfirmationCopy) {
    serviceStatusConfirmationCopy.textContent = currentServiceStatus.enabled
      ? 'Resume service?'
      : 'Enter maintenance mode?';
  }
  serviceStatusConfirmation.hidden = false;
  serviceStatusChangeBtn?.setAttribute('aria-expanded', 'true');
  if (serviceStatusConfirmBtn) serviceStatusConfirmBtn.disabled = false;
  serviceStatusCancelBtns[0]?.focus();
}

async function loadServiceStatus(
  options: { readonly updateTimestamp?: boolean; readonly reconcileMutation?: boolean } = {},
): Promise<ServiceStatusState> {
  // A refresh started during a mutation must not replace its pending state.
  if (serviceStatusBusy && currentServiceStatus && !options.reconcileMutation) {
    return currentServiceStatus;
  }
  const load = beginLatestAdminLoad('service-status');
  if (!serviceStatusLoaded && serviceStatusLabel) serviceStatusLabel.textContent = 'Maintenance';
  try {
    const payload = await fetchJson('/api/admin/service-status', {
      signal: load.controller.signal,
    });
    throwIfAdminLoadStale(load);
    const status = normalizeServiceStatusPayload(payload);
    renderServiceStatus(status);
    const state = serviceStatusStateName(status);
    if (state === 'operational') {
      recordAdminTabUpdate('maintenance', payload.generatedAt, options.updateTimestamp !== false);
    } else if (options.updateTimestamp !== false) {
      const statusTime = status.activatedAt || status.updatedAt;
      setAdminLine(
        updatedAtEl,
        state === 'activating'
          ? 'Activating maintenance - background refresh in progress'
          : state === 'resuming'
            ? 'Resuming service - background refresh in progress'
            : `Maintenance active${statusTime ? ` since ${formatAdminDateTime(statusTime)}` : ''}`,
      );
    }
    return status;
  } catch (error) {
    if (isLatestAdminLoad(load)) {
      renderServiceStatusUnavailable(adminErrorMessage(error, 'Service status refresh failed.'));
    }
    throw error;
  } finally {
    finishLatestAdminLoad(load);
  }
}

interface ServiceHistoryEntry {
  readonly enabled: boolean;
  readonly revision: number;
  readonly updatedAt: string;
}

function isServiceHistoryEntry(value: unknown): value is ServiceHistoryEntry {
  if (!value || typeof value !== 'object') return false;
  const entry = value as Partial<ServiceHistoryEntry>;
  return (
    typeof entry.enabled === 'boolean' &&
    typeof entry.revision === 'number' &&
    Number.isSafeInteger(entry.revision) &&
    entry.revision > 0 &&
    typeof entry.updatedAt === 'string' &&
    Number.isFinite(Date.parse(entry.updatedAt))
  );
}

async function loadServiceStatusHistory(): Promise<void> {
  if (!serviceHistoryListEl) return;
  const load = beginLatestAdminLoad('service-history');
  if (serviceHistoryRefreshBtn) serviceHistoryRefreshBtn.disabled = true;
  if (serviceHistoryStatusEl) {
    serviceHistoryStatusEl.textContent = 'Loading history…';
    serviceHistoryStatusEl.dataset.state = 'loading';
  }
  try {
    const payload = await fetchJson('/api/admin/service-status/history', {
      signal: load.controller.signal,
    });
    throwIfAdminLoadStale(load);
    const history: unknown = payload.history;
    if (
      !Array.isArray(history) ||
      history.length > 64 ||
      !history.every(isServiceHistoryEntry) ||
      typeof payload.truncated !== 'boolean'
    ) {
      throw new Error('Invalid maintenance history response.');
    }
    const rows = history.map((entry: ServiceHistoryEntry) => {
      const item = document.createElement('li');
      item.className = 'service-history-item';
      const event = document.createElement('strong');
      event.className = 'service-history-event';
      event.textContent = entry.enabled ? 'Entered maintenance' : 'Service resumed';
      const badge = document.createElement('span');
      badge.className = 'service-history-badge';
      badge.dataset.enabled = String(entry.enabled);
      badge.setAttribute('aria-hidden', 'true');
      const time = document.createElement('time');
      time.className = 'service-history-time';
      time.dateTime = entry.updatedAt;
      time.textContent = formatAdminDateTime(entry.updatedAt);
      item.append(badge, event, time);
      return item;
    });
    serviceHistoryListEl.replaceChildren(...rows);
    if (serviceHistoryStatusEl) {
      serviceHistoryStatusEl.dataset.state = rows.length ? 'ready' : 'empty';
      serviceHistoryStatusEl.textContent = rows.length
        ? `${payload.truncated ? 'Latest ' : ''}${rows.length} recorded ${rows.length === 1 ? 'change' : 'changes'}`
        : 'No maintenance changes recorded.';
    }
  } catch (error) {
    if (isLatestAdminLoad(load) && serviceHistoryStatusEl) {
      serviceHistoryStatusEl.dataset.state = 'error';
      serviceHistoryStatusEl.textContent = adminErrorMessage(error, 'History could not be loaded.');
    }
  } finally {
    if (isLatestAdminLoad(load) && serviceHistoryRefreshBtn)
      serviceHistoryRefreshBtn.disabled = false;
    finishLatestAdminLoad(load);
  }
}

// ── App build floor (forced update) ──────────────────────────────────────────
// Read-only facts plus a lower-only switch. Raises go through the GitHub
// release workflow; the server refuses a raise from this dashboard anyway.

interface AppBuildFloorAdminState {
  readonly minAppBuild: number;
  readonly effectiveMinAppBuild: number;
  readonly revision: number;
  readonly updatedAt: number | null;
  readonly liveAppBuild: number | null;
  readonly reportedLiveAppBuild: number | null;
  readonly reportedAt: number | null;
  readonly state: 'valid' | 'invalid';
  readonly generatedAt: number;
}

interface AppBuildFloorLowerRequest {
  readonly minAppBuild: number;
  readonly expectedRevision: number;
  readonly requestId: string;
}

interface AppBuildFloorHistoryRow {
  readonly minAppBuild: number;
  readonly revision: number;
  readonly updatedAt: string;
  readonly reason: string | null;
}

function isWholeNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isNullableWholeNumber(value: unknown): value is number | null {
  return value === null || isWholeNumber(value);
}

function normalizeAppBuildFloor(value: unknown): AppBuildFloorAdminState {
  const floor = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const {
    minAppBuild,
    effectiveMinAppBuild,
    revision,
    updatedAt,
    liveAppBuild,
    reportedLiveAppBuild,
    reportedAt,
    state,
    generatedAt,
  } = floor;
  if (
    !isWholeNumber(minAppBuild) ||
    !isWholeNumber(effectiveMinAppBuild) ||
    !isWholeNumber(revision) ||
    !isNullableWholeNumber(updatedAt) ||
    !isNullableWholeNumber(liveAppBuild) ||
    !isNullableWholeNumber(reportedLiveAppBuild) ||
    !isNullableWholeNumber(reportedAt) ||
    (state !== 'valid' && state !== 'invalid') ||
    !isWholeNumber(generatedAt)
  ) {
    throw adminRequestError('ADMIN_RESPONSE_INVALID', 'Invalid App build floor response.');
  }
  return {
    minAppBuild,
    effectiveMinAppBuild,
    revision,
    updatedAt,
    liveAppBuild,
    reportedLiveAppBuild,
    reportedAt,
    state,
    generatedAt,
  };
}

function isAppBuildFloorHistoryRow(value: unknown): value is AppBuildFloorHistoryRow {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<AppBuildFloorHistoryRow>;
  return (
    isWholeNumber(row.minAppBuild) &&
    isWholeNumber(row.revision) &&
    row.revision > 0 &&
    typeof row.updatedAt === 'string' &&
    Number.isFinite(Date.parse(row.updatedAt)) &&
    (row.reason === null || typeof row.reason === 'string')
  );
}

function appBuildFloorLabel(minAppBuild: number): string {
  return minAppBuild > 0 ? `Minimum build ${minAppBuild}` : 'Off';
}

function appBuildFloorReportAge(floor: AppBuildFloorAdminState): string {
  if (floor.reportedAt === null) return '';
  // Server times on both sides, so the browser clock does not matter.
  const seconds = Math.max(0, Math.round((floor.generatedAt - floor.reportedAt) / 1_000));
  if (seconds < 120) return `${seconds} s ago`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 120) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  return hours < 48 ? `${hours} h ago` : formatAdminDateTime(floor.reportedAt);
}

function setAppBuildFloorError(message: string): void {
  if (!appBuildFloorErrorEl) return;
  appBuildFloorErrorEl.textContent = message;
  appBuildFloorErrorEl.hidden = !message;
}

function requestedAppBuildFloor(): number | null {
  const raw = appBuildFloorInput?.value.trim() ?? '';
  if (!/^(?:0|[1-9]\d{0,9})$/u.test(raw)) return null;
  return Number(raw);
}

function updateAppBuildFloorLowerAvailability(): void {
  if (!appBuildFloorLowerBtn) return;
  const target = requestedAppBuildFloor();
  appBuildFloorLowerBtn.disabled =
    appBuildFloorBusy ||
    !currentAppBuildFloor ||
    target === null ||
    target >= currentAppBuildFloor.minAppBuild;
}

function renderAppBuildFloor(floor: AppBuildFloorAdminState): void {
  currentAppBuildFloor = floor;
  if (appBuildFloorPanel) appBuildFloorPanel.dataset.state = floor.minAppBuild > 0 ? 'on' : 'off';
  if (appBuildFloorStateEl)
    appBuildFloorStateEl.textContent = appBuildFloorLabel(floor.minAppBuild);
  if (appBuildFloorFactsEl) {
    const age = appBuildFloorReportAge(floor);
    const facts: (readonly [string, string])[] = [
      ['Stored floor', String(floor.minAppBuild)],
      ['Enforced floor', String(floor.effectiveMinAppBuild)],
      ['Revision', String(floor.revision)],
      ['Updated', floor.updatedAt === null ? 'Never' : formatAdminDateTime(floor.updatedAt)],
      ['This App build', floor.liveAppBuild === null ? 'Unreadable' : String(floor.liveAppBuild)],
      [
        'Reported App build',
        floor.reportedLiveAppBuild === null
          ? 'No report'
          : `${floor.reportedLiveAppBuild}${age ? ` (${age})` : ''}`,
      ],
    ];
    if (floor.state === 'invalid') facts.push(['Stored record', 'Unreadable, enforced as off']);
    appBuildFloorFactsEl.replaceChildren(
      ...facts.flatMap(([label, value]) => {
        const term = document.createElement('dt');
        term.textContent = label;
        const detail = document.createElement('dd');
        detail.textContent = value;
        return [term, detail];
      }),
    );
  }
  updateAppBuildFloorLowerAvailability();
}

function renderAppBuildFloorHistory(history: unknown, truncated: unknown): void {
  if (!appBuildFloorHistoryListEl) return;
  if (!Array.isArray(history) || !history.every(isAppBuildFloorHistoryRow)) {
    appBuildFloorHistoryListEl.replaceChildren();
    if (appBuildFloorHistoryStatusEl) {
      appBuildFloorHistoryStatusEl.dataset.state = 'error';
      appBuildFloorHistoryStatusEl.textContent = 'History is temporarily unavailable.';
    }
    return;
  }
  const rows = history.map((entry) => {
    const item = document.createElement('li');
    item.className = 'service-history-item';
    const badge = document.createElement('span');
    badge.className = 'service-history-badge';
    badge.dataset.enabled = String(entry.minAppBuild > 0);
    badge.setAttribute('aria-hidden', 'true');
    const event = document.createElement('strong');
    event.className = 'service-history-event';
    event.textContent = `${appBuildFloorLabel(entry.minAppBuild)}${entry.reason ? `: ${entry.reason}` : ''}`;
    const time = document.createElement('time');
    time.className = 'service-history-time';
    time.dateTime = entry.updatedAt;
    time.textContent = formatAdminDateTime(entry.updatedAt);
    item.append(badge, event, time);
    return item;
  });
  appBuildFloorHistoryListEl.replaceChildren(...rows);
  if (appBuildFloorHistoryStatusEl) {
    appBuildFloorHistoryStatusEl.dataset.state = rows.length ? 'ready' : 'empty';
    appBuildFloorHistoryStatusEl.textContent = rows.length
      ? `${truncated === true ? 'Latest ' : ''}${rows.length} recorded ${rows.length === 1 ? 'change' : 'changes'}`
      : 'No floor changes recorded.';
  }
}

async function loadAppBuildFloor(): Promise<void> {
  if (!appBuildFloorPanel) return;
  const load = beginLatestAdminLoad('app-build-floor');
  if (appBuildFloorRefreshBtn) appBuildFloorRefreshBtn.disabled = true;
  try {
    const payload = await fetchJson('/api/admin/app-build-floor', {
      signal: load.controller.signal,
    });
    throwIfAdminLoadStale(load);
    renderAppBuildFloor(normalizeAppBuildFloor(payload.appBuildFloor));
    renderAppBuildFloorHistory(payload.floorHistory, payload.floorHistoryTruncated);
    setAppBuildFloorError('');
  } catch (error) {
    if (isLatestAdminLoad(load)) {
      if (!currentAppBuildFloor) appBuildFloorPanel.dataset.state = 'unknown';
      setAppBuildFloorError(adminErrorMessage(error, 'App build floor refresh failed.'));
    }
  } finally {
    if (isLatestAdminLoad(load) && appBuildFloorRefreshBtn)
      appBuildFloorRefreshBtn.disabled = false;
    finishLatestAdminLoad(load);
  }
}

function confirmAppBuildFloorLower(current: number, target: number): boolean {
  const question =
    target > 0
      ? `Lower the minimum App build from ${current} to ${target}?`
      : `Turn off the minimum App build (now ${current})?`;
  return window.confirm(
    `${question}\n\nOlder App builds can enter rooms again, and some may not work there, above all in PRO rooms. This dashboard cannot raise it again; that takes the GitHub workflow.`,
  );
}

async function lowerAppBuildFloor(): Promise<void> {
  const current = currentAppBuildFloor;
  const target = requestedAppBuildFloor();
  if (!current || appBuildFloorBusy || target === null || target >= current.minAppBuild) return;
  if (!confirmAppBuildFloorLower(current.minAppBuild, target)) return;
  const sessionEpoch = adminSessionEpoch;
  const request =
    pendingAppBuildFloorLower?.minAppBuild === target &&
    pendingAppBuildFloorLower.expectedRevision === current.revision
      ? pendingAppBuildFloorLower
      : {
          minAppBuild: target,
          expectedRevision: current.revision,
          requestId: createAdminRequestId(),
        };
  pendingAppBuildFloorLower = request;
  appBuildFloorBusy = true;
  updateAppBuildFloorLowerAvailability();
  setAppBuildFloorError('');
  adminLatestLoads.get('app-build-floor')?.abort();
  try {
    const payload = await fetchJson('/api/admin/app-build-floor', {
      method: 'POST',
      body: JSON.stringify(request),
    });
    pendingAppBuildFloorLower = null;
    renderAppBuildFloor(normalizeAppBuildFloor(payload.appBuildFloor));
    if (appBuildFloorInput) appBuildFloorInput.value = '';
  } catch (error) {
    if (sessionEpoch !== adminSessionEpoch) return;
    const answered = isAdminRequestFailure(error) ? error.payload?.appBuildFloor : undefined;
    if (answered !== undefined) {
      // A definitive refusal: the next attempt is a new request.
      pendingAppBuildFloorLower = null;
      try {
        renderAppBuildFloor(normalizeAppBuildFloor(answered));
      } catch {
        // A malformed refusal must not replace the last verified floor.
      }
    }
    setAppBuildFloorError(adminErrorMessage(error, 'The floor was not lowered.'));
    return;
  } finally {
    appBuildFloorBusy = false;
    updateAppBuildFloorLowerAvailability();
    // The refresh that this lower cut off left its button disabled. Only a
    // refresh that is still running keeps it so.
    if (
      appBuildFloorRefreshBtn &&
      adminLatestLoads.get('app-build-floor')?.signal.aborted !== false
    ) {
      appBuildFloorRefreshBtn.disabled = false;
    }
  }
  loadAppBuildFloor().catch(() => {});
}

function abortNonStatusDashboardLoads(): void {
  // The refresh that started them must not report the lists as read.
  for (const key of ['dashboard', 'metrics']) adminLatestLoads.get(key)?.abort();
  // Refresh does not read these lists again until the maintenance ends.
  const lists: ReadonlyArray<readonly [string, HTMLElement | null]> = [
    ['pro-rooms', proRoomListStatusEl],
    ['articles', articleStatusEl],
    ['announcement', announcementStatusEl],
    ['translations', translationStatusEl],
  ];
  for (const [key, line] of lists) {
    const load = adminLatestLoads.get(key);
    if (!load) continue;
    load.abort();
    setAdminLine(line, 'Not refreshed: maintenance started.');
    if (key === 'translations' && line) line.dataset.state = 'ready';
  }
}

async function saveServiceStatus(): Promise<ServiceStatusState | undefined> {
  if (
    !currentServiceStatus ||
    !serviceStatusLoaded ||
    serviceStatusBusy ||
    isServiceStatusSettling(currentServiceStatus) ||
    serviceStatusConfirmationRevision !== currentServiceStatus.revision
  ) {
    return;
  }
  const sessionEpoch = adminSessionEpoch;
  const previous = currentServiceStatus;
  const targetEnabled = !previous.enabled;
  const requestId = serviceStatusRequestId || createAdminRequestId();
  serviceStatusRequestId = requestId;
  let next: ServiceStatusState;
  adminLatestLoads.get('service-status')?.abort();
  // Chromium blurs a focused button as soon as it is disabled. Capture focus
  // before locking the controls so completion can restore it if it stayed here.
  serviceStatusRestoreConfirmationFocus =
    serviceStatusConfirmation?.contains(document.activeElement) === true;
  setServiceStatusBusy(true, targetEnabled);
  if (serviceStatusErrorEl) {
    serviceStatusErrorEl.textContent = '';
    serviceStatusErrorEl.hidden = true;
  }
  try {
    const payload = await fetchJson('/api/admin/service-status', {
      method: 'POST',
      body: JSON.stringify({
        enabled: targetEnabled,
        expectedRevision: previous.revision,
        requestId,
      }),
    });
    next = normalizeServiceStatusPayload(payload);
    if (next.enabled !== targetEnabled) {
      throw adminRequestError(
        'ADMIN_SERVICE_STATUS_MISMATCH',
        'The service returned an unexpected state. Refresh before retrying.',
      );
    }
    renderServiceStatus(next);
    if (targetEnabled) {
      abortNonStatusDashboardLoads();
    }
    if (updatedAtEl) {
      const state = serviceStatusStateName(next);
      const statusTime = next.activatedAt || next.updatedAt;
      setAdminLine(
        updatedAtEl,
        state === 'activating'
          ? 'Activating maintenance - background refresh in progress'
          : state === 'resuming'
            ? 'Resuming service - background refresh in progress'
            : next.enabled
              ? `Maintenance active${statusTime ? ` since ${formatAdminDateTime(statusTime)}` : ''}`
              : `Updated ${formatAdminDateTime(next.updatedAt || Date.now())}`,
      );
    }
    setServiceStatusBusy(false);
    closeServiceStatusConfirmation();
    loadServiceStatusHistory().catch(() => {});
  } catch (error) {
    if (sessionEpoch !== adminSessionEpoch) return;
    const responsePayload = isAdminRequestFailure(error) ? error.payload : undefined;
    if (responsePayload?.serviceStatus) {
      try {
        renderServiceStatus(normalizeServiceStatusPayload(responsePayload));
      } catch {
        // A malformed conflict payload must not replace the last verified state.
      }
    }
    if (
      (isAdminRequestFailure(error) && error.code === 'ADMIN_MUTATION_OUTCOME_UNKNOWN') ||
      (error instanceof Error && error.message === 'SERVICE_STATUS_CONFLICT')
    ) {
      try {
        await loadServiceStatus({ updateTimestamp: false, reconcileMutation: true });
      } catch {
        // Keep the original mutation error as the actionable message.
      }
    } else {
      serviceStatusRequestId = null;
    }
    if (sessionEpoch !== adminSessionEpoch) return;
    if (serviceStatusErrorEl) {
      serviceStatusErrorEl.textContent = adminErrorMessage(
        error,
        'The service state could not be changed.',
      );
      serviceStatusErrorEl.hidden = false;
    }
    throw error;
  } finally {
    if (sessionEpoch === adminSessionEpoch) setServiceStatusBusy(false);
  }
  // The mutation has released its controls. A follow-up refresh must not own
  // the busy state or error display of a subsequent maintenance change.
  if (!targetEnabled && !isServiceStatusSettling(next)) await refreshAllDashboardData();
  return next;
}

function formatDelta(value: unknown): string {
  if (value === null) return 'New, none in previous 24h';
  if (typeof value !== 'number' || !Number.isFinite(value)) return '';
  if (value === 0) return 'same as previous 24h';
  return `${value > 0 ? '+' : ''}${value}% vs previous 24h`;
}

function formatArticleDate(value: AdminTimestamp): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(date);
}

function formatAdminDateTime(value: AdminTimestamp): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).format(date);
}

// For a time that is stored by the hour: "Dec 25, 2026, 12:00–13:00".
function formatAdminHour(value: AdminTimestamp): string {
  if (!value) return '';
  const start = new Date(value);
  if (Number.isNaN(start.getTime())) return '';
  const time = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } as const;
  const from = new Intl.DateTimeFormat('en-US', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    ...time,
  }).format(start);
  const end = new Date(start.getTime() + 3_600_000);
  return `${from}–${new Intl.DateTimeFormat('en-US', time).format(end)}`;
}

function toDatetimeLocalValue(value: AdminTimestamp): string {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (part: number): string => String(part).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function parseAnnouncementExpiresValue(value: unknown): string | null {
  const text = String(value || '').trim();
  if (!text) return null;
  const invalid = () => new Error('Use YYYY-MM-DD HH:MM for Expires.');
  const match = text.match(
    /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T](\d{1,2})(?::(\d{1,2}))?(?::(\d{2})(?:\.(\d{1,3}))?)?(Z|[+-]\d{2}:\d{2})?)?$/,
  );
  if (!match) throw invalid();
  const [, year, month, day, hour = '23', minute = '59', second = '0', fraction = '', zone] = match;
  if (zone && match[5] === undefined) throw invalid();
  const y = Number(year);
  const mo = Number(month);
  const d = Number(day);
  const h = Number(hour);
  const mi = Number(minute);
  const s = Number(second);
  const ms = Number(fraction.padEnd(3, '0'));
  // Check the entered wall-clock components before applying an offset: Date's
  // ISO parser otherwise normalizes February 30 and similar impossible dates.
  const wall = new Date(0);
  wall.setUTCFullYear(y, mo - 1, d);
  wall.setUTCHours(h, mi, s, ms);
  if (
    wall.getUTCFullYear() !== y ||
    wall.getUTCMonth() !== mo - 1 ||
    wall.getUTCDate() !== d ||
    wall.getUTCHours() !== h ||
    wall.getUTCMinutes() !== mi ||
    wall.getUTCSeconds() !== s
  )
    throw invalid();
  if (zone) {
    const offsetHours = zone === 'Z' ? 0 : Number(zone.slice(1, 3));
    const offsetMinutes = zone === 'Z' ? 0 : Number(zone.slice(4, 6));
    if (offsetHours > 23 || offsetMinutes > 59) throw invalid();
    const offset = (offsetHours * 60 + offsetMinutes) * (zone.startsWith('-') ? -1 : 1);
    return new Date(wall.getTime() - offset * 60_000).toISOString();
  }
  const local = new Date(0);
  local.setFullYear(y, mo - 1, d);
  local.setHours(h, mi, s, ms);
  if (
    local.getFullYear() !== y ||
    local.getMonth() !== mo - 1 ||
    local.getDate() !== d ||
    local.getHours() !== h ||
    local.getMinutes() !== mi ||
    local.getSeconds() !== s
  )
    throw invalid();
  return local.toISOString();
}

const MAINTENANCE_UNAVAILABLE_MESSAGE =
  'Not available during maintenance. See the Maintenance tab.';

function adminErrorMessage(error: unknown, fallback: string): string {
  const message = error instanceof Error ? error.message : '';
  if (message === 'EXPIRES_AT_IN_PAST') return 'Expires must be in the future.';
  if (message === 'INVALID_EXPIRES_AT') return 'Use YYYY-MM-DD HH:MM for Expires.';
  if (message === 'SERVICE_STATUS_CONFLICT') {
    return 'Service status changed in another session. The latest state has been loaded.';
  }
  if (
    message === 'APP_BUILD_FLOOR_REVISION_CONFLICT' ||
    message === 'APP_BUILD_FLOOR_REQUEST_SUPERSEDED'
  ) {
    return 'The floor changed in another session. The latest floor has been loaded.';
  }
  if (message === 'APP_BUILD_FLOOR_LOWER_ONLY') {
    return 'This dashboard can only lower the floor. Raise it with the release workflow.';
  }
  if (message === 'APP_BUILD_FLOOR_UNAVAILABLE') {
    return 'The App build floor is temporarily unavailable.';
  }
  if (message === 'SERVICE_CONTROL_HISTORY_UNAVAILABLE') {
    return 'History is temporarily unavailable. Try again.';
  }
  if (message === 'SERVICE_CONTROL_UNAVAILABLE') {
    return 'Service status is temporarily unavailable.';
  }
  if (message === 'SERVICE_MAINTENANCE') return MAINTENANCE_UNAVAILABLE_MESSAGE;
  if (message === 'SERVICE_MAINTENANCE_STATUS_UNAVAILABLE') {
    return 'Service status is temporarily unavailable.';
  }
  if (message === 'INVALID_PASSWORD') return 'Invalid password.';
  if (message === 'INVALID_PRO_ROOM') return 'Use a six-digit room number beginning with 0.';
  if (message === 'PRO_ROOM_NOT_FOUND') return 'This PRO room is not registered.';
  if (message === 'PRO_ROOM_ACTIVATION_UNAVAILABLE') return 'This room is already active.';
  if (message === 'PRO_ROOM_ADMIN_NOT_CONFIGURED')
    return 'PRO room administration is not configured.';
  if (message === 'PRO_ROOM_ADMIN_UNAVAILABLE') return 'The PRO room service is unavailable.';
  if (message === 'PRO_ROOM_ADMIN_INVALID_RESPONSE') {
    return 'The PRO room service gave an unexpected answer. Refresh to check the room before trying again.';
  }
  if (message === 'PRO_ROOM_REGISTRY_UNAVAILABLE') {
    return 'The PRO room list is temporarily unavailable. Refresh to check the room before trying again.';
  }
  if (
    message === 'PRO_ROOM_REGISTRATION_CONFLICT' ||
    message === 'PRO_ROOM_STATE_CONFLICT' ||
    message === 'PRO_ROOM_LABEL_CONFLICT'
  ) {
    return 'This room changed at the same time. Refresh to check it before trying again.';
  }
  if (message === 'PRO_ROOM_DECOMMISSION_IN_PROGRESS') {
    return 'This room is still being deleted. Register its number again after that is done.';
  }
  if (message === 'PRO_GRANT_UNAVAILABLE') return 'PRO events are temporarily unavailable.';
  if (message === 'PRO_GRANT_ALLOCATION_RESERVED') {
    return 'This room is reserved for a PRO event. The person who redeems its code becomes the owner.';
  }
  if (message === 'PRO_GRANT_ROOM_UNAVAILABLE') {
    return 'A room of this event is in use or not registered. Check the room codes in step 1 again.';
  }
  if (message === 'PRO_GRANT_BATCH_UNAVAILABLE') {
    return 'The server could not confirm the codes. Retry with the same code file; retrying is safe.';
  }
  if (message === 'CAMPAIGN_CONFLICT') {
    return 'Another event with different details already uses this URL slug. Refresh to see it.';
  }
  if (message === 'CAMPAIGN_NOT_FOUND') {
    return 'This event was not found. Refresh to see the current events.';
  }
  if (message === 'CAMPAIGN_NOT_MUTABLE') {
    return 'This event has ended, so no codes can be added to it.';
  }
  if (message === 'CAMPAIGN_STATUS_TRANSITION_INVALID' || message === 'CAMPAIGN_STATUS_RACE') {
    return 'The event has already changed or ended. Refresh to see its current state.';
  }
  if (message === 'CAMPAIGN_VOUCHERS_REQUIRED') {
    return 'This event has no codes yet. Apply its code file before starting it.';
  }
  if (message === 'PRO_ROOM_AUDIT_UNAVAILABLE') {
    return 'The action was withheld because the audit log is unavailable.';
  }
  if (message === 'PRO_ROOM_LEGACY_OWNER_DETACH_INTENT_MISMATCH') {
    return 'This repair was started with a different retained room. Retry with the exact same retained room number.';
  }
  if (message === 'PRO_ROOM_OWNER_DETACH_AUDIT_PENDING') {
    return 'The owner repair is awaiting its completion audit. Keep this page open and retry the exact same repair; retrying is safe.';
  }
  if (message === 'ADMIN_ANNOUNCEMENT_CONFLICT') {
    return 'The announcement changed in another session. The latest state has been loaded.';
  }
  if (message === 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE') {
    return 'The announcement control is temporarily unavailable. If this followed a save, keep the page open and retry the same save; retrying is safe.';
  }
  if (message === 'STATUS_NOTE_CONFLICT') {
    return 'The status page note changed in another session. The latest note has been loaded.';
  }
  if (message === 'STATUS_NOTE_CONTROL_UNAVAILABLE') {
    return 'The status page note is temporarily unavailable. If this followed Publish or Remove, keep the page open and retry the same change; retrying is safe.';
  }
  if (message === 'STATUS_NOTE_INVALID') {
    return 'Use plain text without control or text-direction characters.';
  }
  if (message === 'STATUS_NOTE_TOO_LONG') return 'Keep the note to 280 characters or fewer.';
  if (message === 'PRO_ROOM_PROVISIONING_INCOMPLETE') {
    return 'Provisioning is incomplete. Retry from the room list.';
  }
  if (message === 'PRO_ROOM_REGISTRY_CAPACITY_REACHED') {
    return 'The PRO room registry has reached its current capacity.';
  }
  if (message === 'PRO_ROOM_GENERATION_MISMATCH') {
    return 'This room number now refers to a different room. Refresh before making changes.';
  }
  if (message === 'PRO_ROOM_GENERATION_CUTOVER_NOT_READY') {
    return 'Room-number reuse is temporarily unavailable until the generation safety rollout is verified.';
  }
  if (message === 'OWNER_TRANSFER_TARGET_UNAVAILABLE') {
    return 'That account is missing, disabled, incomplete, or being deleted.';
  }
  if (message === 'ACCOUNT_PRO_ROOM_LIMIT_REACHED') {
    return 'That account already has a PRO room. An account can own only one, so choose another account.';
  }
  if (message === 'ACCOUNT_STORE_UNAVAILABLE') {
    return 'Accounts are temporarily unavailable. Try again.';
  }
  if (message === 'PRO_ROOM_OWNER_TRANSFER_RECONCILIATION_REQUIRED') {
    return 'A transfer is already pending. The recipient must retry the same link, or wait for it to expire before issuing another.';
  }
  if (message === 'PRO_ROOM_OWNER_TRANSFER_UNAVAILABLE') {
    return 'Ownership transfer is unavailable in this room state.';
  }
  if (message === 'PRO_ROOM_OWNER_RECOVERY_UNAVAILABLE') {
    return 'Recovery requires the same linked owner account. Use ownership transfer to assign a different or previously unlinked account.';
  }
  if (
    message === 'PRO_ROOM_OWNERSHIP_RECOVERY_REQUIRED' ||
    message === 'ROOM_OWNER_TRANSFER_REQUIRED'
  ) {
    return 'This room requires ownership recovery and cannot be resumed manually.';
  }
  if (message === 'DEVELOPER_API_ADMIN_NOT_CONFIGURED') {
    return 'Developer API key management is not configured.';
  }
  if (message === 'DEVELOPER_API_ADMIN_UNAVAILABLE') {
    return 'API key management is temporarily unavailable. Try again.';
  }
  if (message === 'DEVELOPER_API_AUTHORITY_CHANGED') {
    return 'The room changed while the key was being issued. Refresh and try again.';
  }
  if (message === 'DEVELOPER_API_ACTIVE_KEY_LIMIT') {
    return 'This room already has three active API keys. Revoke one before issuing another.';
  }
  if (message === 'DEVELOPER_API_AUTHORITY_FENCED') {
    return 'API key issuance is blocked while room ownership is being recovered.';
  }
  if (message === 'DEVELOPER_API_KEY_NOT_FOUND') return 'This API key is no longer active.';
  if (message === 'DEVELOPER_API_IDEMPOTENCY_CONFLICT') {
    return 'This issuance request was already used with different settings. Try again.';
  }
  if (message === 'DEVELOPER_API_AUDIT_UNAVAILABLE') {
    return 'The action was withheld because the API audit log is unavailable.';
  }
  if (message === 'ROOM_NOT_ACTIVE') return 'Only an active room can be suspended.';
  if (message === 'ROOM_NOT_SUSPENDED') return 'Only a suspended room can be resumed.';
  if (message === 'PRO_ROOM_SUSPENDED') {
    return 'This room is suspended. Resume it before issuing an API key or a link.';
  }
  if (message === 'PRO_ROOM_NOT_READY') return 'Finish provisioning this room first.';
  if (message === 'PRO_ROOM_DELETE_CONFIRMATION_MISMATCH') {
    return 'Enter the room number exactly as shown to confirm deletion.';
  }
  if (message === 'PRO_ROOM_PERMANENTLY_DECOMMISSIONED') {
    return 'This room has already been permanently deleted.';
  }
  if (message === 'PRO_ROOM_DECOMMISSION_NOT_CONFIGURED') {
    return 'Permanent deletion is not fully configured.';
  }
  if (message === 'REVISION_CONFLICT') {
    return 'This suggestion changed in another session. Check it again before you review it.';
  }
  if (message === 'SOURCE_CHANGED') {
    return 'The source text changed, so this suggestion cannot be approved.';
  }
  if (message === 'SUGGESTION_CLOSED') return 'The contributor withdrew this suggestion.';
  if (message === 'STALE_APPROVED_SUGGESTIONS') {
    return 'The source text of an approved suggestion changed. Reject that suggestion, then export again.';
  }
  if (message === 'TRANSLATIONS_UNAVAILABLE') {
    return 'Translation suggestions are temporarily unavailable.';
  }
  // A code without a sentence of its own follows the one written for the action.
  if (/^[A-Z][A-Z0-9_]+$/.test(message)) return `${fallback} (${message})`;
  return message || fallback;
}

function setAdminLine(line: HTMLElement | null, text: string, isError = false): void {
  if (!line) return;
  line.textContent = text;
  line.classList.toggle('is-error', isError);
}

// Settles a list reload after a finished change, which its failure must not
// make look unfinished. A reload that a newer one replaced did not fail.
async function didAdminReloadFail(reload: Promise<unknown>): Promise<boolean> {
  try {
    await reload;
    return false;
  } catch (error) {
    return !(isAdminRequestFailure(error) && error.code === 'ADMIN_REQUEST_CANCELLED');
  }
}

// A load that a newer request replaced did not fail, and the line is about the
// newer one by then.
function showAdminLineError(line: HTMLElement | null, error: unknown, fallback: string): void {
  if (isAdminRequestFailure(error) && error.code === 'ADMIN_REQUEST_CANCELLED') return;
  setAdminLine(line, adminErrorMessage(error, fallback), true);
}

function formatAnnouncementAction(action: unknown): string {
  if (action === 'published') return 'Published';
  if (action === 'disabled') return 'Disabled';
  if (action === 'cleared') return 'Cleared';
  return 'Updated';
}

function announcementTitle(tab: string): string {
  if (tab === 'maintenance') return 'Maintenance';
  if (tab === 'pro-rooms') return 'PRO Rooms';
  if (tab === 'articles') return 'Articles';
  if (tab === 'translations') return 'Translations';
  if (tab === 'announcements') return 'Announcements';
  return 'Analytics';
}

function showAdminTabTime(): void {
  const name = announcementTitle(activeAdminTab);
  const updatedAt = adminTabUpdatedAt.get(activeAdminTab);
  const time = updatedAt
    ? `${name} updated ${formatAdminDateTime(updatedAt)}`
    : `${name} not loaded yet`;
  shownAdminTabTime = adminSectionsFailed ? `${time}, some sections failed` : time;
  setAdminLine(updatedAtEl, shownAdminTabTime, adminSectionsFailed);
}

// The header also reports errors, maintenance and running refreshes. An error
// or a maintenance stays until the next refresh, and only a load that owns the
// line (`show`) replaces the others.
function recordAdminTabUpdate(tab: string, updatedAt: AdminTimestamp, show: boolean): void {
  adminTabUpdatedAt.set(tab, updatedAt || Date.now());
  if (updatedAtEl?.textContent !== shownAdminTabTime) {
    if (!show || updatedAtEl?.classList.contains('is-error')) return;
    if (currentServiceStatus && serviceStatusStateName() !== 'operational') return;
  }
  showAdminTabTime();
}

function normalizeProRoomCode(value: unknown): string | null {
  const digits = String(value || '')
    .replace(/\D/g, '')
    .slice(0, 6);
  return /^0\d{5}$/.test(digits) ? digits : null;
}

function normalizeProRoomGeneration(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;
}

function proRoomIncarnationKey(roomCode: unknown, roomGeneration: unknown): string | null {
  const normalizedRoomCode = normalizeProRoomCode(roomCode);
  const normalizedGeneration = normalizeProRoomGeneration(roomGeneration);
  if (!normalizedRoomCode || normalizedGeneration === null) return null;
  return `${normalizedRoomCode}:${normalizedGeneration}`;
}

function isProRoomGenerationMismatchError(error: unknown): boolean {
  return error instanceof Error && error.message === 'PRO_ROOM_GENERATION_MISMATCH';
}

function setProRoomStatus(message: string, isError = false): void {
  if (!proRoomStatusEl) return;
  proRoomStatusEl.textContent = message || '';
  proRoomStatusEl.classList.toggle('is-error', isError);
}

function showProRoomActionResult(item: HTMLElement | null, roomCode: string): void {
  const line = item?.querySelector<HTMLElement>('[data-pro-room-action-status]');
  if (!item || !line) return;
  const result = proRoomActionResults.get(roomCode);
  const applies =
    result !== undefined &&
    (result.roomGeneration === null ||
      String(result.roomGeneration) === item.dataset.proRoomGeneration);
  line.textContent = applies ? result.message : '';
  line.classList.toggle('is-error', applies && result.isError);
}

function setProRoomActionResult(
  roomCode: string,
  roomGeneration: number | null,
  message: string,
  isError = false,
): void {
  // A request that outlived its session must not leave text for the next one.
  if (dashboard?.hidden) return;
  if (message) proRoomActionResults.set(roomCode, { roomGeneration, message, isError });
  else proRoomActionResults.delete(roomCode);
  showProRoomActionResult(
    document.querySelector<HTMLElement>(`[data-pro-room-item="${roomCode}"]`),
    roomCode,
  );
}

/** Issuing a link leaves the room as it was, so there is nothing to check before another try. */
function proRoomLinkErrorMessage(error: unknown, fallback: string): string {
  return isAdminRequestFailure(error) && error.message === 'PRO_ROOM_REGISTRY_UNAVAILABLE'
    ? 'The PRO room records could not be read. Try again in a moment.'
    : adminErrorMessage(error, fallback);
}

function setProRoomActionFailure(
  roomCode: string,
  roomGeneration: number | null,
  error: unknown,
  fallback: string,
  describe = adminErrorMessage,
): void {
  // Only the end of the session cancels the request of a button.
  if (isAdminRequestFailure(error) && error.code === 'ADMIN_REQUEST_CANCELLED') return;
  setProRoomActionResult(
    roomCode,
    // The list shows the other room next, and the message is about that change.
    isProRoomGenerationMismatchError(error) ? null : roomGeneration,
    describe(error, fallback),
    true,
  );
}

function formatProRoomStatus(
  status: unknown,
  suspensionReason: string | null | undefined = null,
  ownerAccountLinked: boolean | null = null,
  ownerTransferPrepared = false,
): string {
  if (status === 'active') {
    if (ownerAccountLinked === false) return 'Ownership transfer required';
    if (ownerAccountLinked !== true) return 'Owner status unavailable';
    return 'Active';
  }
  if (status === 'suspended') {
    if (suspensionReason === 'owner_account_deleted') return 'Ownership transfer required';
    if (suspensionReason === 'ownership_transfer_pending') {
      return ownerTransferPrepared ? 'Transfer pending' : 'Ownership transfer required';
    }
    return 'Suspended';
  }
  if (status === 'decommissioning') return 'Deleting';
  if (status === 'decommissioned') return 'Permanently deleted';
  if (status === 'provisioning') return 'Provisioning incomplete';
  if (status === 'unactivated') return 'Awaiting activation';
  return 'Registered';
}

function dismissProRoomClaim(): void {
  visibleProRoomClaimIncarnation = null;
  if (!proRoomClaimEl) return;
  proRoomClaimEl.hidden = true;
  if (proRoomClaimUrlEl) proRoomClaimUrlEl.value = '';
  if (proRoomClaimExpiryEl) proRoomClaimExpiryEl.textContent = '';
  if (proRoomClaimTitleEl) proRoomClaimTitleEl.textContent = 'Owner activation link';
  if (proRoomClaimCopyBtn) proRoomClaimCopyBtn.textContent = 'Copy link';
}

function clearProRoomClaimState(): void {
  dismissProRoomClaim();
  issuedActivationLinks.clear();
  issuedOwnerRecoveryLinks.clear();
  issuedOwnerTransferLinks.clear();
}

function showProRoomClaim(
  payload: AdminApiPayload,
  kind: 'activation' | 'recovery' | 'transfer' = 'activation',
  expectedRoomGeneration: number | null = null,
): void {
  if (!proRoomClaimEl || !proRoomClaimUrlEl) return;
  const roomCode = normalizeProRoomCode(payload.roomCode);
  const roomGeneration = normalizeProRoomGeneration(payload.roomGeneration);
  const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
  const isRecovery = kind === 'recovery';
  const isTransfer = kind === 'transfer';
  const claimUrl = isTransfer
    ? payload.transferUrl
    : isRecovery
      ? payload.recoveryUrl
      : payload.activationUrl;
  if (
    !roomCode ||
    roomGeneration === null ||
    roomGeneration !== expectedRoomGeneration ||
    !incarnationKey ||
    typeof claimUrl !== 'string' ||
    !claimUrl
  ) {
    throw new Error(
      isTransfer
        ? 'INVALID_OWNER_TRANSFER_LINK'
        : isRecovery
          ? 'INVALID_OWNER_RECOVERY_LINK'
          : 'INVALID_ACTIVATION_LINK',
    );
  }
  if (isTransfer) issuedOwnerTransferLinks.add(incarnationKey);
  else if (isRecovery) issuedOwnerRecoveryLinks.add(incarnationKey);
  else issuedActivationLinks.add(incarnationKey);
  visibleProRoomClaimIncarnation = incarnationKey;
  if (proRoomClaimTitleEl) {
    proRoomClaimTitleEl.textContent = `${roomCode} owner ${
      isTransfer ? 'transfer' : isRecovery ? 'recovery' : 'activation'
    } link`;
  }
  if (proRoomClaimExpiryEl) {
    const expiry = formatAdminDateTime(payload.expiresAt);
    proRoomClaimExpiryEl.textContent = expiry ? `Expires ${expiry}` : 'Short-lived link';
  }
  proRoomClaimUrlEl.value = claimUrl;
  proRoomClaimUrlEl.setAttribute(
    'aria-label',
    isTransfer
      ? 'Owner transfer link'
      : isRecovery
        ? 'Owner recovery link'
        : 'Owner activation link',
  );
  proRoomClaimEl.hidden = false;
  proRoomClaimEl.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
}

const copiedLabelTimers = new WeakMap<HTMLButtonElement, number>();

function showCopied(button: HTMLButtonElement, label: string): void {
  window.clearTimeout(copiedLabelTimers.get(button));
  button.textContent = 'Copied';
  copiedLabelTimers.set(
    button,
    window.setTimeout(() => {
      button.textContent = label;
    }, 1600),
  );
}

async function copyProRoomClaim(): Promise<void> {
  const value = String(proRoomClaimUrlEl?.value || '');
  if (!value) return;
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    proRoomClaimUrlEl?.focus();
    proRoomClaimUrlEl?.select();
    if (!document.execCommand?.('copy')) throw new Error('COPY_FAILED');
  }
  if (proRoomClaimCopyBtn) showCopied(proRoomClaimCopyBtn, 'Copy link');
}

function proRoomRawStatus(room: ProRoomRecord | null | undefined): string {
  const registryStatus = String(room?.status || 'registered');
  const activationState = String(room?.activationState || '');
  if (registryStatus === 'decommissioned') return 'decommissioned';
  if (registryStatus === 'decommissioning') return 'decommissioning';
  if (registryStatus === 'provisioning') return 'provisioning';
  if (registryStatus === 'suspended') return 'suspended';
  if (activationState === 'active') return 'active';
  if (activationState === 'unactivated') return 'unactivated';
  return 'registered';
}

function clearProRoomApiSecret(roomCode: string, roomGeneration: unknown): void {
  const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
  if (!incarnationKey) return;
  proRoomApiSecrets.delete(incarnationKey);
  proRoomApiIssuanceOwners.delete(incarnationKey);
  const panel = document.querySelector(
    `[data-pro-room-api-panel="${roomCode}"][data-pro-room-generation="${roomGeneration}"]`,
  );
  panel?.querySelector('[data-pro-room-api-secret]')?.replaceChildren();
}

function clearAllProRoomApiSecrets(): void {
  proRoomApiSecrets.clear();
  proRoomApiIssuanceOwners.clear();
  for (const host of document.querySelectorAll('[data-pro-room-api-secret]')) {
    host.replaceChildren();
  }
}

function resetProRoomDestroyDialog(): void {
  if (!proRoomDestroyDialogElements) return;
  const { dialog, form, input, cancelButton, confirmButton, error } = proRoomDestroyDialogElements;
  const restoreFocus = proRoomDestroyTarget?.restoreFocus;
  proRoomDestroyTarget = null;
  form.reset();
  form.removeAttribute('aria-busy');
  input.disabled = false;
  cancelButton.disabled = false;
  confirmButton.disabled = true;
  confirmButton.textContent = 'Delete permanently';
  error.textContent = '';
  if (restoreFocus?.isConnected) restoreFocus.focus();
  dialog.removeAttribute('data-room-code');
}

function closeProRoomDestroyDialog({
  restoreFocus = true,
}: { readonly restoreFocus?: boolean } = {}): void {
  if (!proRoomDestroyDialogElements) return;
  const { dialog } = proRoomDestroyDialogElements;
  if (!restoreFocus && proRoomDestroyTarget) proRoomDestroyTarget.restoreFocus = null;
  if (!dialog.open && !dialog.hasAttribute('open')) {
    resetProRoomDestroyDialog();
    return;
  }
  if (typeof dialog.close === 'function') {
    try {
      dialog.close();
      return;
    } catch {
      // Fall through to the attribute fallback used by lightweight DOM implementations.
    }
  }
  dialog.removeAttribute('open');
  dialog.dispatchEvent(new Event('close'));
}

function setProRoomDestroyBusy(isBusy: boolean): void {
  if (!proRoomDestroyDialogElements) return;
  const { form, input, cancelButton, confirmButton } = proRoomDestroyDialogElements;
  if (isBusy) form.setAttribute('aria-busy', 'true');
  else form.removeAttribute('aria-busy');
  input.disabled = isBusy;
  cancelButton.disabled = isBusy;
  confirmButton.disabled =
    isBusy || String(input.value || '') !== String(proRoomDestroyTarget?.roomCode || '');
  confirmButton.textContent = isBusy ? 'Deleting...' : 'Delete permanently';
  if (proRoomDestroyTarget) proRoomDestroyTarget.busy = isBusy;
}

function updateProRoomDestroyConfirmation(): void {
  if (!proRoomDestroyDialogElements) return;
  const { input, confirmButton, error } = proRoomDestroyDialogElements;
  const digits = normalizeProRoomConfirmationInput(input);
  error.textContent = '';
  confirmButton.disabled =
    Boolean(proRoomDestroyTarget?.busy) || digits !== proRoomDestroyTarget?.roomCode;
}

function focusProRoomListAfterDestroy(): HTMLElement | null {
  const nextSummary = proRoomListEl?.querySelector<HTMLElement>('summary');
  if (nextSummary) return nextSummary;
  if (!proRoomListStatusEl) return null;
  proRoomListStatusEl.tabIndex = -1;
  return proRoomListStatusEl;
}

function clearDestroyedProRoomState(roomCode: string, roomGeneration: number): void {
  const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
  if (!incarnationKey) return;
  expandedProRooms.delete(roomCode);
  issuedActivationLinks.delete(incarnationKey);
  issuedOwnerRecoveryLinks.delete(incarnationKey);
  issuedOwnerTransferLinks.delete(incarnationKey);
  proRoomActionResults.delete(roomCode);
  proRoomApiCache.delete(incarnationKey);
  proRoomApiRequestGenerations.set(
    incarnationKey,
    (proRoomApiRequestGenerations.get(incarnationKey) || 0) + 1,
  );
  clearProRoomApiSecret(roomCode, roomGeneration);
  const claimRoomCode = normalizeProRoomCode(
    String(proRoomClaimTitleEl?.textContent || '').slice(0, 6),
  );
  if (claimRoomCode === roomCode) dismissProRoomClaim();
}

async function permanentlyDeleteProRoom(): Promise<void> {
  if (!proRoomDestroyDialogElements || !proRoomDestroyTarget) return;
  const { input, error } = proRoomDestroyDialogElements;
  const target = proRoomDestroyTarget;
  const roomCode = target.roomCode;
  const roomGeneration = target.roomGeneration;
  if (input.value !== roomCode || target.busy) return;

  setProRoomDestroyBusy(true);
  error.textContent = '';
  try {
    const result = await fetchJson(`/api/admin/pro-rooms/${roomCode}`, {
      method: 'DELETE',
      body: JSON.stringify({
        confirmRoomCode: roomCode,
        roomGeneration,
        requestId: target.requestId,
      }),
    });
    if (
      result?.roomCode !== roomCode ||
      normalizeProRoomGeneration(result?.roomGeneration) !== roomGeneration
    ) {
      throw new Error('PRO_ROOM_GENERATION_MISMATCH');
    }
    clearDestroyedProRoomState(roomCode, roomGeneration);
    document.querySelector(`[data-pro-room-item="${roomCode}"]`)?.remove();
    const deletionPending = result?.status === 'decommissioning';
    setProRoomStatus(
      deletionPending
        ? `${roomCode} is closed. Final storage cleanup is in progress.`
        : `${roomCode} permanently deleted.`,
    );
    try {
      await loadProRooms();
    } catch {
      proRoomsLoaded = false;
      setProRoomStatus(
        deletionPending
          ? `${roomCode} is closed. Refresh the room list to check storage cleanup.`
          : `${roomCode} permanently deleted. Refresh the room list to confirm the latest state.`,
      );
    }
    if (proRoomDestroyTarget) {
      proRoomDestroyTarget.restoreFocus = focusProRoomListAfterDestroy();
    }
    closeProRoomDestroyDialog();
  } catch (deleteError) {
    if (proRoomDestroyTarget !== target) return;
    error.textContent = adminErrorMessage(
      deleteError,
      'The room could not be permanently deleted.',
    );
    setProRoomDestroyBusy(false);
    input.focus();
  }
}

function ensureProRoomDestroyDialog(): ProRoomDestroyDialogElements {
  if (proRoomDestroyDialogElements) return proRoomDestroyDialogElements;

  const dialog = document.createElement('dialog');
  dialog.className = 'pro-room-destroy-dialog';
  dialog.dataset.proRoomDestroyDialog = '';
  dialog.setAttribute('aria-labelledby', 'pro-room-destroy-title');
  dialog.setAttribute('aria-describedby', 'pro-room-destroy-description');

  const form = document.createElement('form');
  form.className = 'pro-room-destroy-form';
  form.dataset.proRoomDestroyForm = '';

  const copy = document.createElement('div');
  copy.className = 'pro-room-destroy-copy';
  const eyebrow = document.createElement('span');
  eyebrow.className = 'pro-room-destroy-eyebrow';
  eyebrow.textContent = 'Permanent deletion';
  const title = document.createElement('h2');
  title.id = 'pro-room-destroy-title';
  title.dataset.proRoomDestroyTitle = '';
  const description = document.createElement('p');
  description.id = 'pro-room-destroy-description';
  description.textContent =
    'This room, its playlist, uploaded media, active sessions, owner access, and API keys will be permanently removed. Connected participants will be signed out. This deletion cannot be undone; after cleanup completes, an administrator may register the room number as a new room.';
  copy.append(eyebrow, title, description);

  const field = document.createElement('label');
  field.className = 'pro-room-destroy-field';
  const fieldLabel = document.createElement('span');
  fieldLabel.dataset.proRoomDestroyLabel = '';
  const input = document.createElement('input');
  input.type = 'text';
  input.inputMode = 'numeric';
  input.maxLength = 6;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.dataset.proRoomDestroyInput = '';
  input.setAttribute('aria-describedby', 'pro-room-destroy-description pro-room-destroy-error');
  field.append(fieldLabel, input);

  const error = document.createElement('p');
  error.id = 'pro-room-destroy-error';
  error.className = 'pro-room-destroy-error';
  error.dataset.proRoomDestroyError = '';
  error.setAttribute('role', 'alert');
  error.setAttribute('aria-live', 'assertive');

  const actions = document.createElement('div');
  actions.className = 'pro-room-destroy-actions';
  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.className = 'is-secondary';
  cancelButton.textContent = 'Cancel';
  cancelButton.dataset.proRoomDestroyCancel = '';
  const confirmButton = document.createElement('button');
  confirmButton.type = 'submit';
  confirmButton.className = 'is-danger';
  confirmButton.textContent = 'Delete permanently';
  confirmButton.disabled = true;
  confirmButton.dataset.proRoomDestroyConfirm = '';
  actions.append(cancelButton, confirmButton);

  form.append(copy, field, error, actions);
  dialog.append(form);
  document.body.append(dialog);
  proRoomDestroyDialogElements = {
    dialog,
    form,
    title,
    fieldLabel,
    input,
    error,
    cancelButton,
    confirmButton,
  };

  input.addEventListener('input', updateProRoomDestroyConfirmation);
  cancelButton.addEventListener('click', () => closeProRoomDestroyDialog());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    permanentlyDeleteProRoom().catch(() => {});
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!proRoomDestroyTarget?.busy) closeProRoomDestroyDialog();
  });
  dialog.addEventListener('close', resetProRoomDestroyDialog);
  return proRoomDestroyDialogElements;
}

function openProRoomDestroyDialog(
  roomCode: string,
  roomGeneration: number,
  trigger: HTMLElement | null,
): void {
  if (normalizeProRoomGeneration(roomGeneration) === null) {
    setProRoomStatus('Room generation is unavailable. Refresh before making changes.', true);
    return;
  }
  const elements = ensureProRoomDestroyDialog();
  const { dialog, form, title, fieldLabel, input, error, cancelButton, confirmButton } = elements;
  proRoomDestroyTarget = {
    roomCode,
    roomGeneration,
    restoreFocus: trigger,
    busy: false,
    requestId: createAdminRequestId(),
  };
  form.reset();
  form.removeAttribute('aria-busy');
  title.textContent = `Permanently delete PRO room ${roomCode}?`;
  fieldLabel.textContent = `Enter ${roomCode} to confirm`;
  input.disabled = false;
  cancelButton.disabled = false;
  confirmButton.disabled = true;
  confirmButton.textContent = 'Delete permanently';
  error.textContent = '';
  dialog.dataset.roomCode = roomCode;
  if (typeof dialog.showModal === 'function') {
    try {
      dialog.showModal();
    } catch {
      dialog.setAttribute('open', '');
    }
  } else {
    dialog.setAttribute('open', '');
  }
  input.focus();
}

function resetProRoomLegacyOwnerDetachDialog(): void {
  if (!proRoomLegacyOwnerDetachDialogElements) return;
  const { dialog, form, retainedInput, targetInput, cancelButton, confirmButton, error } =
    proRoomLegacyOwnerDetachDialogElements;
  const restoreFocus = proRoomLegacyOwnerDetachTarget?.restoreFocus;
  proRoomLegacyOwnerDetachTarget = null;
  form.reset();
  form.removeAttribute('aria-busy');
  retainedInput.disabled = false;
  targetInput.disabled = false;
  cancelButton.disabled = false;
  confirmButton.disabled = true;
  confirmButton.textContent = 'Detach legacy owner';
  error.textContent = '';
  dialog.removeAttribute('data-room-code');
  if (restoreFocus?.isConnected) restoreFocus.focus();
}

function closeProRoomLegacyOwnerDetachDialog({
  restoreFocus = true,
}: { readonly restoreFocus?: boolean } = {}): void {
  if (!proRoomLegacyOwnerDetachDialogElements) return;
  const { dialog } = proRoomLegacyOwnerDetachDialogElements;
  if (!restoreFocus && proRoomLegacyOwnerDetachTarget) {
    proRoomLegacyOwnerDetachTarget.restoreFocus = null;
  }
  if (!dialog.open && !dialog.hasAttribute('open')) {
    resetProRoomLegacyOwnerDetachDialog();
    return;
  }
  if (typeof dialog.close === 'function') {
    try {
      dialog.close();
      return;
    } catch {
      // Lightweight DOM implementations use the attribute fallback.
    }
  }
  dialog.removeAttribute('open');
  dialog.dispatchEvent(new Event('close'));
}

function normalizeProRoomConfirmationInput(input: HTMLInputElement): string {
  const keepDigits = (text: string) => text.replace(/\D/g, '').slice(0, 6);
  const digits = keepDigits(String(input?.value || ''));
  if (input && input.value !== digits) {
    // The caret stays where the person was editing instead of going to the end.
    const caret = keepDigits(input.value.slice(0, input.selectionStart ?? undefined)).length;
    input.value = digits;
    if (document.activeElement === input) input.setSelectionRange(caret, caret);
  }
  return digits;
}

function syncProRoomLegacyOwnerDetachDialog(): void {
  if (!proRoomLegacyOwnerDetachDialogElements) return;
  const { retainedInput, targetInput, error, confirmButton } =
    proRoomLegacyOwnerDetachDialogElements;
  const retainedRoomCode = normalizeProRoomConfirmationInput(retainedInput);
  const targetRoomCode = normalizeProRoomConfirmationInput(targetInput);
  const expectedTarget = proRoomLegacyOwnerDetachTarget?.roomCode || '';
  error.textContent = '';
  confirmButton.disabled =
    Boolean(proRoomLegacyOwnerDetachTarget?.busy) ||
    !/^0\d{5}$/.test(retainedRoomCode) ||
    retainedRoomCode === expectedTarget ||
    targetRoomCode !== expectedTarget;
}

function setProRoomLegacyOwnerDetachBusy(isBusy: boolean): void {
  if (!proRoomLegacyOwnerDetachDialogElements) return;
  const { form, retainedInput, targetInput, cancelButton, confirmButton } =
    proRoomLegacyOwnerDetachDialogElements;
  if (isBusy) form.setAttribute('aria-busy', 'true');
  else form.removeAttribute('aria-busy');
  retainedInput.disabled = isBusy;
  targetInput.disabled = isBusy;
  cancelButton.disabled = isBusy;
  confirmButton.textContent = isBusy ? 'Detaching...' : 'Detach legacy owner';
  if (proRoomLegacyOwnerDetachTarget) proRoomLegacyOwnerDetachTarget.busy = isBusy;
  syncProRoomLegacyOwnerDetachDialog();
}

async function detachProRoomLegacyOwner(): Promise<void> {
  if (!proRoomLegacyOwnerDetachDialogElements || !proRoomLegacyOwnerDetachTarget) return;
  const { retainedInput, targetInput, error } = proRoomLegacyOwnerDetachDialogElements;
  const target = proRoomLegacyOwnerDetachTarget;
  const retainedRoomCode = normalizeProRoomConfirmationInput(retainedInput);
  const confirmedTargetRoomCode = normalizeProRoomConfirmationInput(targetInput);
  if (
    target.busy ||
    !/^0\d{5}$/.test(retainedRoomCode) ||
    retainedRoomCode === target.roomCode ||
    confirmedTargetRoomCode !== target.roomCode
  ) {
    return;
  }

  setProRoomLegacyOwnerDetachBusy(true);
  error.textContent = '';
  try {
    const payload = await fetchJson(`/api/admin/pro-rooms/${target.roomCode}/legacy-owner-detach`, {
      method: 'POST',
      body: JSON.stringify({
        roomGeneration: target.roomGeneration,
        retainRoomCode: retainedRoomCode,
        confirmRoomCode: target.roomCode,
      }),
    });
    const containsSensitiveOwnerRemovalField = [
      'previousOwnerAccountId',
      'accountId',
      'removalId',
    ].some((key) => Object.prototype.hasOwnProperty.call(payload || {}, key));
    if (
      containsSensitiveOwnerRemovalField ||
      payload?.ok !== true ||
      payload?.roomCode !== target.roomCode ||
      normalizeProRoomGeneration(payload?.roomGeneration) !== target.roomGeneration ||
      payload?.status !== 'suspended' ||
      payload?.suspensionReason !== 'ownership_transfer_pending' ||
      payload?.ownerAccountLinked !== false ||
      payload?.retainedRoomCode !== retainedRoomCode
    ) {
      throw new Error('PRO_ROOM_ADMIN_INVALID_RESPONSE');
    }

    const incarnationKey = proRoomIncarnationKey(target.roomCode, target.roomGeneration);
    if (incarnationKey) {
      issuedOwnerRecoveryLinks.delete(incarnationKey);
      issuedOwnerTransferLinks.delete(incarnationKey);
      proRoomApiCache.delete(incarnationKey);
      clearProRoomApiSecret(target.roomCode, target.roomGeneration);
      if (visibleProRoomClaimIncarnation === incarnationKey) dismissProRoomClaim();
    }
    setProRoomActionResult(
      target.roomCode,
      target.roomGeneration,
      `${target.roomCode} owner authority detached. The room is suspended pending ownership transfer; ${retainedRoomCode} was verified as the retained room when this repair began.`,
    );
    try {
      await loadProRooms();
    } catch {
      proRoomsLoaded = false;
      setProRoomActionResult(
        target.roomCode,
        target.roomGeneration,
        `${target.roomCode} owner authority detached. Refresh the room list before issuing a transfer link.`,
      );
    }
    target.restoreFocus = document.querySelector(
      `[data-pro-room-item="${target.roomCode}"] > summary`,
    );
    closeProRoomLegacyOwnerDetachDialog();
  } catch (detachError) {
    if (proRoomLegacyOwnerDetachTarget !== target) return;
    const safeRetryRequired =
      (detachError instanceof Error &&
        detachError.message === 'PRO_ROOM_OWNER_DETACH_RECONCILIATION_REQUIRED') ||
      (detachError instanceof Error &&
        detachError.message === 'PRO_ROOM_OWNER_DETACH_AUDIT_PENDING') ||
      (isAdminRequestFailure(detachError) && detachError.code === 'ADMIN_MUTATION_OUTCOME_UNKNOWN');
    setProRoomLegacyOwnerDetachBusy(false);
    error.textContent = safeRetryRequired
      ? 'The repair may be incomplete or its result is unknown. Keep this page open and retry the same repair; retrying is safe. Do not refresh.'
      : adminErrorMessage(detachError, 'The legacy owner could not be detached.');
    retainedInput.focus();
  }
}

function ensureProRoomLegacyOwnerDetachDialog(): ProRoomLegacyOwnerDetachDialogElements {
  if (proRoomLegacyOwnerDetachDialogElements) return proRoomLegacyOwnerDetachDialogElements;

  const dialog = document.createElement('dialog');
  dialog.className = 'pro-room-owner-detach-dialog';
  dialog.dataset.proRoomOwnerDetachDialog = '';
  dialog.setAttribute('aria-labelledby', 'pro-room-owner-detach-title');
  dialog.setAttribute('aria-describedby', 'pro-room-owner-detach-description');

  const form = document.createElement('form');
  form.className = 'pro-room-owner-detach-form';
  const copy = document.createElement('div');
  copy.className = 'pro-room-owner-detach-copy';
  const eyebrow = document.createElement('span');
  eyebrow.className = 'pro-room-owner-detach-eyebrow';
  eyebrow.textContent = 'Legacy owner repair';
  const title = document.createElement('h2');
  title.id = 'pro-room-owner-detach-title';
  const description = document.createElement('p');
  description.id = 'pro-room-owner-detach-description';
  description.textContent =
    'Use only when a legacy beta account is linked to two PRO rooms. This revokes the target room owner, sessions, PIN, delegated admins, credentials, and API keys, then suspends the room until ownership transfer. The room number, playlist, uploads, and settings stay intact. This does not transfer or delete the room.';
  copy.append(eyebrow, title, description);

  const retainedField = document.createElement('label');
  retainedField.className = 'pro-room-owner-detach-field';
  const retainedLabel = document.createElement('span');
  retainedLabel.textContent = 'Retained room code (same owner)';
  const retainedInput = document.createElement('input');
  retainedInput.type = 'text';
  retainedInput.inputMode = 'numeric';
  retainedInput.maxLength = 6;
  retainedInput.autocomplete = 'off';
  retainedInput.spellcheck = false;
  retainedInput.placeholder = '000001';
  retainedInput.dataset.proRoomOwnerDetachRetained = '';
  retainedInput.setAttribute(
    'aria-describedby',
    'pro-room-owner-detach-description pro-room-owner-detach-note pro-room-owner-detach-error',
  );
  retainedField.append(retainedLabel, retainedInput);

  const targetField = document.createElement('label');
  targetField.className = 'pro-room-owner-detach-field';
  const targetLabel = document.createElement('span');
  targetLabel.dataset.proRoomOwnerDetachTargetLabel = '';
  const targetInput = document.createElement('input');
  targetInput.type = 'text';
  targetInput.inputMode = 'numeric';
  targetInput.maxLength = 6;
  targetInput.autocomplete = 'off';
  targetInput.spellcheck = false;
  targetInput.dataset.proRoomOwnerDetachTarget = '';
  targetInput.setAttribute(
    'aria-describedby',
    'pro-room-owner-detach-description pro-room-owner-detach-note pro-room-owner-detach-error',
  );
  targetField.append(targetLabel, targetInput);

  const note = document.createElement('p');
  note.id = 'pro-room-owner-detach-note';
  note.className = 'pro-room-owner-detach-note';
  note.textContent =
    'The server will verify that both rooms have the same canonical owner. Use ownership transfer after this repair to assign the target room to a different account.';
  const error = document.createElement('p');
  error.id = 'pro-room-owner-detach-error';
  error.className = 'pro-room-owner-detach-error';
  error.dataset.proRoomOwnerDetachError = '';
  error.setAttribute('role', 'alert');
  error.setAttribute('aria-live', 'assertive');

  const actions = document.createElement('div');
  actions.className = 'pro-room-owner-detach-actions';
  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.className = 'is-secondary';
  cancelButton.textContent = 'Cancel';
  cancelButton.dataset.proRoomOwnerDetachCancel = '';
  const confirmButton = document.createElement('button');
  confirmButton.type = 'submit';
  confirmButton.className = 'is-danger';
  confirmButton.textContent = 'Detach legacy owner';
  confirmButton.disabled = true;
  confirmButton.dataset.proRoomOwnerDetachConfirm = '';
  actions.append(cancelButton, confirmButton);

  form.append(copy, retainedField, targetField, note, error, actions);
  dialog.append(form);
  document.body.append(dialog);
  proRoomLegacyOwnerDetachDialogElements = {
    dialog,
    form,
    title,
    targetLabel,
    retainedInput,
    targetInput,
    error,
    cancelButton,
    confirmButton,
  };
  retainedInput.addEventListener('input', syncProRoomLegacyOwnerDetachDialog);
  targetInput.addEventListener('input', syncProRoomLegacyOwnerDetachDialog);
  cancelButton.addEventListener('click', () => closeProRoomLegacyOwnerDetachDialog());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    detachProRoomLegacyOwner().catch(() => {});
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!proRoomLegacyOwnerDetachTarget?.busy) closeProRoomLegacyOwnerDetachDialog();
  });
  dialog.addEventListener('close', resetProRoomLegacyOwnerDetachDialog);
  return proRoomLegacyOwnerDetachDialogElements;
}

function openProRoomLegacyOwnerDetachDialog(
  roomCode: string,
  roomGeneration: number,
  trigger: HTMLElement | null,
): void {
  if (normalizeProRoomGeneration(roomGeneration) === null) {
    setProRoomStatus('Room generation is unavailable. Refresh before making changes.', true);
    return;
  }
  const elements = ensureProRoomLegacyOwnerDetachDialog();
  const {
    dialog,
    form,
    title,
    targetLabel,
    retainedInput,
    targetInput,
    error,
    cancelButton,
    confirmButton,
  } = elements;
  proRoomLegacyOwnerDetachTarget = {
    roomCode,
    roomGeneration,
    restoreFocus: trigger,
    busy: false,
  };
  form.reset();
  form.removeAttribute('aria-busy');
  title.textContent = `Detach legacy owner from PRO room ${roomCode}?`;
  targetLabel.textContent = `Enter ${roomCode} to confirm the target room`;
  retainedInput.disabled = false;
  targetInput.disabled = false;
  error.textContent = '';
  cancelButton.disabled = false;
  confirmButton.disabled = true;
  confirmButton.textContent = 'Detach legacy owner';
  dialog.dataset.roomCode = roomCode;
  if (typeof dialog.showModal === 'function') {
    try {
      dialog.showModal();
    } catch {
      dialog.setAttribute('open', '');
    }
  } else {
    dialog.setAttribute('open', '');
  }
  retainedInput.focus();
}

function resetProRoomTransferDialog(): void {
  if (!proRoomTransferDialogElements) return;
  const { form, input, error, issueButton } = proRoomTransferDialogElements;
  const restoreFocus = proRoomTransferTarget?.restoreFocus;
  proRoomTransferTarget = null;
  form.reset();
  form.removeAttribute('aria-busy');
  input.disabled = false;
  error.textContent = '';
  issueButton.disabled = false;
  issueButton.textContent = 'Issue transfer link';
  restoreFocus?.focus?.({ preventScroll: true });
}

function closeProRoomTransferDialog({
  restoreFocus = true,
}: { readonly restoreFocus?: boolean } = {}): void {
  if (!proRoomTransferDialogElements) return;
  const { dialog } = proRoomTransferDialogElements;
  if (!restoreFocus && proRoomTransferTarget) proRoomTransferTarget.restoreFocus = null;
  if (!dialog.open && !dialog.hasAttribute('open')) {
    resetProRoomTransferDialog();
    return;
  }
  if (typeof dialog.close === 'function') {
    try {
      dialog.close();
      return;
    } catch {
      // Lightweight DOM implementations use the attribute fallback.
    }
  }
  dialog.removeAttribute('open');
  dialog.dispatchEvent(new Event('close'));
}

function syncProRoomTransferDialog(): void {
  if (!proRoomTransferDialogElements) return;
  const { input, error, issueButton } = proRoomTransferDialogElements;
  const value = String(input.value || '').trim();
  error.textContent = '';
  const validAccountId = /^acct_[A-Za-z0-9_-]{22}$/.test(value);
  const validNickname =
    value.length >= 1 && value.length <= 128 && Array.from(value.normalize('NFC')).length <= 20;
  issueButton.disabled = Boolean(proRoomTransferTarget?.busy) || !(validAccountId || validNickname);
}

async function issueProRoomOwnerTransfer(): Promise<void> {
  if (!proRoomTransferDialogElements || !proRoomTransferTarget) return;
  const { input, error, cancelButton, issueButton, form } = proRoomTransferDialogElements;
  const target = proRoomTransferTarget;
  const targetAccount = String(input.value || '').trim();
  const validAccountId = /^acct_[A-Za-z0-9_-]{22}$/.test(targetAccount);
  const validNickname =
    targetAccount.length >= 1 &&
    targetAccount.length <= 128 &&
    Array.from(targetAccount.normalize('NFC')).length <= 20;
  if (target.busy || !(validAccountId || validNickname)) return;

  target.busy = true;
  form.setAttribute('aria-busy', 'true');
  input.disabled = true;
  cancelButton.disabled = true;
  issueButton.disabled = true;
  issueButton.textContent = 'Issuing...';
  error.textContent = '';
  try {
    const payload = await fetchJson(
      `/api/admin/pro-rooms/${target.roomCode}/owner-transfer-claim`,
      {
        method: 'POST',
        body: JSON.stringify({
          roomGeneration: target.roomGeneration,
          targetAccount,
        }),
      },
    );
    if (
      payload?.roomCode !== target.roomCode ||
      normalizeProRoomGeneration(payload?.roomGeneration) !== target.roomGeneration ||
      !/^acct_[A-Za-z0-9_-]{22}$/.test(payload?.targetAccountId || '') ||
      (validAccountId && payload.targetAccountId !== targetAccount) ||
      typeof payload?.targetNickname !== 'string' ||
      !payload.targetNickname.trim()
    ) {
      throw new Error('PRO_ROOM_GENERATION_MISMATCH');
    }
    closeProRoomTransferDialog({ restoreFocus: false });
    showProRoomClaim(payload, 'transfer', target.roomGeneration);
    setProRoomActionResult(
      target.roomCode,
      target.roomGeneration,
      `${target.roomCode} transfer link issued${
        typeof payload.targetNickname === 'string' && payload.targetNickname
          ? ` for ${payload.targetNickname}`
          : ''
      }.`,
    );
    proRoomClaimUrlEl?.focus({ preventScroll: true });
  } catch (issueError) {
    if (proRoomTransferTarget !== target) return;
    target.busy = false;
    form.removeAttribute('aria-busy');
    input.disabled = false;
    cancelButton.disabled = false;
    issueButton.textContent = 'Issue transfer link';
    syncProRoomTransferDialog();
    error.textContent = proRoomLinkErrorMessage(
      issueError,
      'The owner transfer link could not be issued.',
    );
    input.focus();
  }
}

function ensureProRoomTransferDialog(): ProRoomTransferDialogElements {
  if (proRoomTransferDialogElements) return proRoomTransferDialogElements;
  const dialog = document.createElement('dialog');
  dialog.className = 'pro-room-transfer-dialog';
  dialog.setAttribute('aria-labelledby', 'pro-room-transfer-title');
  dialog.setAttribute('aria-describedby', 'pro-room-transfer-description');

  const form = document.createElement('form');
  form.className = 'pro-room-transfer-form';
  const eyebrow = document.createElement('span');
  eyebrow.className = 'pro-room-transfer-eyebrow';
  eyebrow.textContent = 'Ownership transfer';
  const title = document.createElement('h2');
  title.id = 'pro-room-transfer-title';
  const description = document.createElement('p');
  description.id = 'pro-room-transfer-description';
  description.textContent =
    'Bind a one-time link to one active, fully configured MUSIXQUARE account. When redeemed, the old owner is signed out and every existing Developer API key is revoked.';

  const field = document.createElement('label');
  field.className = 'pro-room-transfer-field';
  const fieldLabel = document.createElement('span');
  fieldLabel.textContent = 'Target nickname or account ID';
  const input = document.createElement('input');
  input.type = 'text';
  input.maxLength = 128;
  input.autocomplete = 'off';
  input.spellcheck = false;
  input.placeholder = 'Nickname or acct_…';
  input.setAttribute('aria-describedby', 'pro-room-transfer-description pro-room-transfer-error');
  field.append(fieldLabel, input);

  const note = document.createElement('p');
  note.className = 'pro-room-transfer-note';
  note.textContent =
    'Enter the exact unique nickname or immutable account ID. The recipient must sign in to the verified account before opening the link. No account search or suggestions are exposed, and the full link is shown only once.';
  const error = document.createElement('p');
  error.id = 'pro-room-transfer-error';
  error.className = 'pro-room-transfer-error';
  error.setAttribute('role', 'alert');
  error.setAttribute('aria-live', 'assertive');

  const actions = document.createElement('div');
  actions.className = 'pro-room-transfer-actions';
  const cancelButton = document.createElement('button');
  cancelButton.type = 'button';
  cancelButton.className = 'is-secondary';
  cancelButton.textContent = 'Cancel';
  const issueButton = document.createElement('button');
  issueButton.type = 'submit';
  issueButton.textContent = 'Issue transfer link';
  issueButton.disabled = true;
  actions.append(cancelButton, issueButton);
  form.append(eyebrow, title, description, field, note, error, actions);
  dialog.append(form);
  document.body.append(dialog);
  proRoomTransferDialogElements = {
    dialog,
    form,
    title,
    input,
    error,
    cancelButton,
    issueButton,
  };
  input.addEventListener('input', syncProRoomTransferDialog);
  cancelButton.addEventListener('click', () => closeProRoomTransferDialog());
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    issueProRoomOwnerTransfer().catch(() => {});
  });
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    if (!proRoomTransferTarget?.busy) closeProRoomTransferDialog();
  });
  dialog.addEventListener('close', resetProRoomTransferDialog);
  return proRoomTransferDialogElements;
}

function openProRoomTransferDialog(
  roomCode: string,
  roomGeneration: number,
  trigger: HTMLElement | null,
): void {
  if (normalizeProRoomGeneration(roomGeneration) === null) {
    setProRoomStatus('Room generation is unavailable. Refresh before making changes.', true);
    return;
  }
  const elements = ensureProRoomTransferDialog();
  const { dialog, form, title, input, error, cancelButton, issueButton } = elements;
  proRoomTransferTarget = {
    roomCode,
    roomGeneration,
    restoreFocus: trigger,
    busy: false,
  };
  form.reset();
  form.removeAttribute('aria-busy');
  title.textContent = `Transfer PRO room ${roomCode}`;
  input.disabled = false;
  error.textContent = '';
  cancelButton.disabled = false;
  issueButton.disabled = true;
  const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
  issueButton.textContent =
    incarnationKey && issuedOwnerTransferLinks.has(incarnationKey)
      ? 'Issue another link'
      : 'Issue transfer link';
  if (typeof dialog.showModal === 'function') {
    try {
      dialog.showModal();
    } catch {
      dialog.setAttribute('open', '');
    }
  } else {
    dialog.setAttribute('open', '');
  }
  input.focus();
}

async function copySensitiveValue(
  value: string,
  input: HTMLInputElement,
  button: HTMLButtonElement,
): Promise<void> {
  try {
    await navigator.clipboard.writeText(value);
  } catch {
    input?.focus();
    input?.select();
    if (!document.execCommand?.('copy')) throw new Error('COPY_FAILED');
  }
  showCopied(button, 'Copy key');
}

function renderProRoomApiSecret(roomCode: string, roomGeneration: number | null): HTMLElement {
  const host = document.createElement('div');
  host.className = 'pro-room-api-secret';
  host.dataset.proRoomApiSecret = roomCode;
  host.setAttribute('aria-live', 'polite');
  const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
  const issued = incarnationKey ? proRoomApiSecrets.get(incarnationKey) : null;
  if (!issued?.apiKey) return host;

  const copy = document.createElement('div');
  copy.className = 'pro-room-api-secret-copy';
  const title = document.createElement('strong');
  title.textContent = 'API key issued';
  const warning = document.createElement('span');
  warning.textContent = 'Copy it now. The full key cannot be shown again.';
  copy.append(title, warning);

  const row = document.createElement('div');
  row.className = 'pro-room-api-secret-row';
  const input = document.createElement('input');
  input.type = 'text';
  input.readOnly = true;
  input.autocomplete = 'off';
  input.value = issued.apiKey;
  input.setAttribute('aria-label', `${roomCode} Developer API key`);
  const copyButton = document.createElement('button');
  copyButton.type = 'button';
  copyButton.textContent = 'Copy key';
  copyButton.addEventListener('click', () => {
    copySensitiveValue(issued.apiKey, input, copyButton).catch(() => {
      input.focus();
      input.select();
    });
  });
  const dismiss = document.createElement('button');
  dismiss.type = 'button';
  dismiss.className = 'is-secondary';
  dismiss.textContent = 'Dismiss';
  dismiss.addEventListener('click', () => clearProRoomApiSecret(roomCode, roomGeneration));
  row.append(input, copyButton, dismiss);
  host.append(copy, row);
  return host;
}

function renderProRoomApiKey(
  roomCode: string,
  roomGeneration: number | null,
  roomStatus: string,
  panel: HTMLElement,
  key: DeveloperApiKey,
  refresh: ProRoomApiRefresh,
): HTMLElement {
  const item = document.createElement('article');
  item.className = 'pro-room-api-key';
  const identity = document.createElement('div');
  identity.className = 'pro-room-api-key-identity';
  const label = document.createElement('strong');
  label.textContent = String(key?.label || 'Unnamed integration');
  const id = document.createElement('code');
  id.textContent = String(key?.keyId || '');
  identity.append(label, id);

  const metadata = document.createElement('div');
  metadata.className = 'pro-room-api-key-meta';
  const state = document.createElement('span');
  const keyStatus =
    typeof key.status === 'string' && ['active', 'expired', 'revoked'].includes(key.status)
      ? key.status
      : 'revoked';
  state.className = `pro-room-api-key-state is-${keyStatus}`;
  state.textContent = keyStatus.charAt(0).toUpperCase() + keyStatus.slice(1);
  const expiry = document.createElement('small');
  const expiresAt = formatAdminDateTime(key?.expiresAt);
  expiry.textContent = isDeveloperApiNoExpiryKey(key)
    ? 'No expiry'
    : expiresAt
      ? `Expires ${expiresAt}`
      : 'Expiry unavailable';
  const lastUsed = document.createElement('small');
  const lastUsedAt = formatAdminHour(key?.lastUsedAt ?? key?.lastUsedHour);
  lastUsed.textContent = lastUsedAt ? `Last used ${lastUsedAt}` : 'Not used yet';
  metadata.append(state, expiry, lastUsed);

  const scopes = document.createElement('div');
  scopes.className = 'pro-room-api-key-scopes';
  for (const scope of Array.isArray(key?.scopes) ? key.scopes : []) {
    const chip = document.createElement('span');
    chip.textContent = developerApiScopeLabels[scope] || scope;
    scopes.append(chip);
  }

  const actions = document.createElement('div');
  actions.className = 'pro-room-api-key-actions';
  if (keyStatus === 'active' && key?.keyId && roomGeneration !== null) {
    const revoke = document.createElement('button');
    revoke.type = 'button';
    revoke.textContent = 'Revoke';
    revoke.setAttribute('aria-label', `Revoke ${label.textContent}`);
    addAsyncAdminEventListener(revoke, 'click', async () => {
      if (!window.confirm(`Revoke “${label.textContent}”? This cannot be undone.`)) return;
      revoke.disabled = true;
      revoke.textContent = 'Revoking...';
      try {
        const revoked = await fetchJson(`/api/admin/pro-rooms/${roomCode}/api-keys/${key.keyId}`, {
          method: 'DELETE',
          body: JSON.stringify({ roomGeneration }),
        });
        if (
          revoked?.roomCode !== roomCode ||
          normalizeProRoomGeneration(revoked?.roomGeneration) !== roomGeneration
        ) {
          throw new Error('PRO_ROOM_GENERATION_MISMATCH');
        }
        const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
        if (incarnationKey && proRoomApiSecrets.get(incarnationKey)?.keyId === key.keyId) {
          clearProRoomApiSecret(roomCode, roomGeneration);
        }
        await refresh('API key revoked.');
      } catch (error) {
        revoke.disabled = false;
        revoke.textContent = 'Revoke';
        if (isProRoomGenerationMismatchError(error)) {
          const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
          if (incarnationKey) proRoomApiCache.delete(incarnationKey);
          clearProRoomApiSecret(roomCode, roomGeneration);
          renderProRoomApiPanel(roomCode, null, roomStatus, panel, {
            keys: [],
            maxActiveKeys: 3,
          });
          // The reload replaces the panel; the line of the room stays.
          setProRoomActionFailure(roomCode, roomGeneration, error, 'API key revocation failed.');
          loadProRooms({ updateTimestamp: false }).catch(() => {});
          return;
        }
        await refresh(adminErrorMessage(error, 'API key revocation failed.'), true, false);
      }
    });
    actions.append(revoke);
  }
  item.append(identity, metadata, scopes, actions);
  return item;
}

function renderProRoomApiShell(roomCode: string, panel: HTMLElement): void {
  panel.replaceChildren();
  panel.classList.add('is-loading');
  panel.setAttribute('aria-busy', 'true');

  const head = document.createElement('div');
  head.className = 'pro-room-api-head';
  const heading = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = 'Developer API';
  const description = document.createElement('span');
  description.textContent = 'Issue room-bound credentials for servers, bots, and integrations.';
  heading.append(title, description);
  const count = document.createElement('span');
  count.className = 'pro-room-api-skeleton-line is-count';
  count.setAttribute('aria-hidden', 'true');
  head.append(heading, count);

  const form = document.createElement('div');
  form.className = 'pro-room-api-form is-loading';
  form.setAttribute('aria-hidden', 'true');
  for (const labelText of ['Integration name', 'Access', 'Expires']) {
    const field = document.createElement('div');
    field.className = 'pro-room-api-field';
    const label = document.createElement('span');
    label.textContent = labelText;
    const control = document.createElement('span');
    control.className = 'pro-room-api-skeleton-control';
    field.append(label, control);
    form.append(field);
  }
  const issue = document.createElement('span');
  issue.className = 'pro-room-api-skeleton-button';
  form.append(issue);

  const status = document.createElement('p');
  status.className = 'pro-room-api-status';
  status.dataset.proRoomApiStatus = roomCode;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.textContent = 'Loading API keys...';

  const list = document.createElement('div');
  list.className = 'pro-room-api-key-list';
  list.setAttribute('aria-hidden', 'true');
  const key = document.createElement('div');
  key.className = 'pro-room-api-key is-loading';
  for (const className of ['is-identity', 'is-metadata', 'is-scopes', 'is-action']) {
    const placeholder = document.createElement('span');
    placeholder.className = `pro-room-api-skeleton-line ${className}`;
    key.append(placeholder);
  }
  list.append(key);

  panel.append(head, form, status, list);
}

// A hover title does not show on a phone, so the reason stands below the button.
function renderButtonReason(
  button: HTMLButtonElement,
  id: string,
  text: string,
): HTMLParagraphElement {
  const reason = document.createElement('p');
  reason.className = 'admin-button-reason';
  reason.id = id;
  reason.textContent = text;
  button.setAttribute('aria-describedby', id);
  return reason;
}

function renderProRoomApiPanel(
  roomCode: string,
  roomGeneration: number | null,
  roomStatus: string,
  panel: HTMLElement,
  payload: AdminApiPayload,
  message = '',
  isError = false,
): void {
  const validRoomGeneration = normalizeProRoomGeneration(roomGeneration) !== null;
  const keys = Array.isArray(payload?.keys) ? payload.keys : [];
  const activeCount = keys.filter((key) => key?.status === 'active').length;
  const maxActiveKeys =
    typeof payload.maxActiveKeys === 'number' && Number.isSafeInteger(payload.maxActiveKeys)
      ? payload.maxActiveKeys
      : 3;
  panel.replaceChildren();
  panel.classList.remove('is-loading');
  panel.removeAttribute('aria-busy');

  const head = document.createElement('div');
  head.className = 'pro-room-api-head';
  const heading = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent = 'Developer API';
  const description = document.createElement('span');
  description.textContent = 'Issue room-bound credentials for servers, bots, and integrations.';
  heading.append(title, description);
  const count = document.createElement('span');
  count.textContent = `${activeCount} active · ${maxActiveKeys} max`;
  head.append(heading, count);

  const status = document.createElement('p');
  status.className = `pro-room-api-status${isError ? ' is-error' : ''}`;
  status.dataset.proRoomApiStatus = roomCode;
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');
  status.textContent = message;

  const form = document.createElement('form');
  form.className = 'pro-room-api-form';
  form.dataset.proRoomApiForm = roomCode;
  const labelField = document.createElement('label');
  labelField.className = 'pro-room-api-field';
  const labelTitle = document.createElement('span');
  labelTitle.textContent = 'Integration name';
  const labelInput = document.createElement('input');
  labelInput.name = 'label';
  labelInput.maxLength = 64;
  labelInput.placeholder = 'Cafe controller';
  labelInput.autocomplete = 'off';
  labelInput.required = true;
  labelField.append(labelTitle, labelInput);

  const accessField = document.createElement('label');
  accessField.className = 'pro-room-api-field';
  const accessTitle = document.createElement('span');
  accessTitle.textContent = 'Access';
  const accessSelect = document.createElement('select');
  accessSelect.name = 'preset';
  const accessOptions: readonly (readonly [string, string])[] = [
    ['read', 'Read only'],
    ['playlist', 'Playback, playlist & upload'],
    ['full', 'Full control'],
  ];
  for (const [value, text] of accessOptions) {
    const option = document.createElement('option');
    option.value = value;
    option.textContent = text;
    if (value === 'read') option.selected = true;
    accessSelect.append(option);
  }
  accessField.append(accessTitle, accessSelect);

  const expiryField = document.createElement('label');
  expiryField.className = 'pro-room-api-field';
  const expiryTitle = document.createElement('span');
  expiryTitle.textContent = 'Expires';
  const expirySelect = document.createElement('select');
  expirySelect.name = 'days';
  for (const days of [30, 90, 180, 365]) {
    const option = document.createElement('option');
    option.value = String(days);
    option.textContent = `${days} days`;
    if (days === 90) option.selected = true;
    expirySelect.append(option);
  }
  if (roomCode === DEVELOPER_API_SMOKE_ROOM_CODE) {
    const option = document.createElement('option');
    option.value = String(DEVELOPER_API_KEY_NO_EXPIRY_DAYS);
    option.textContent = 'No expiry';
    expirySelect.append(option);
  }
  expiryField.append(expiryTitle, expirySelect);

  const issue = document.createElement('button');
  issue.type = 'submit';
  issue.textContent = 'Issue API key';
  issue.disabled = !validRoomGeneration || activeCount >= maxActiveKeys || roomStatus !== 'active';
  const issueReason = !validRoomGeneration
    ? 'Refresh the room list before issuing a key.'
    : roomStatus !== 'active'
      ? 'Activate or resume this room before issuing a key.'
      : activeCount >= maxActiveKeys
        ? `${activeCount} of ${maxActiveKeys} keys are active. Revoke one to issue another.`
        : '';
  form.append(labelField, accessField, expiryField, issue);
  const draftKey = validRoomGeneration ? proRoomIncarnationKey(roomCode, roomGeneration) : null;
  const draft = draftKey ? proRoomApiKeyDrafts.get(draftKey) : undefined;
  if (draft) {
    labelInput.value = draft.label;
    accessSelect.value = draft.preset;
    expirySelect.value = draft.days;
  }
  form.addEventListener('input', () => {
    if (!draftKey) return;
    proRoomApiKeyDrafts.set(draftKey, {
      label: labelInput.value,
      preset: accessSelect.value,
      days: expirySelect.value,
    });
  });
  addAsyncAdminEventListener(form, 'submit', async (event) => {
    event.preventDefault();
    if (!validRoomGeneration || issue.disabled) return;
    const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
    if (!incarnationKey) return;
    const sessionEpoch = adminSessionEpoch;
    const issuanceOwner = Symbol();
    proRoomApiIssuanceOwners.set(incarnationKey, issuanceOwner);
    const ownsIssuance = () =>
      adminSessionEpoch === sessionEpoch &&
      proRoomApiIssuanceOwners.get(incarnationKey) === issuanceOwner &&
      panel.isConnected &&
      panel.closest<HTMLDetailsElement>('[data-pro-room-item]')?.open === true;
    const preset = developerApiPresets[accessSelect.value] || developerApiPresets.read || [];
    const requestBody = JSON.stringify({
      roomGeneration,
      label: labelInput.value.trim(),
      days: Number(expirySelect.value),
      scopes: preset,
      requestId: createAdminRequestId(),
    });
    issue.disabled = true;
    issue.textContent = 'Issuing...';
    try {
      let issued: AdminApiPayload | undefined;
      for (let attempt = 0; attempt < 2; attempt += 1) {
        if (!ownsIssuance()) return;
        try {
          issued = await fetchJson(`/api/admin/pro-rooms/${roomCode}/api-keys`, {
            method: 'POST',
            body: requestBody,
          });
          break;
        } catch (error) {
          if (!ownsIssuance()) return;
          if (isAdminRequestFailure(error) && error.code === 'ADMIN_REQUEST_CANCELLED') return;
          if ((isAdminRequestFailure(error) && error.status) || attempt === 1) throw error;
        }
      }
      if (!ownsIssuance()) return;
      if (typeof issued?.apiKey !== 'string' || !issued.apiKey.startsWith('mxqr_live_')) {
        throw new Error('INVALID_DEVELOPER_API_KEY_RESPONSE');
      }
      if (
        issued?.roomCode !== roomCode ||
        normalizeProRoomGeneration(issued?.roomGeneration) !== roomGeneration
      ) {
        throw new Error('PRO_ROOM_GENERATION_MISMATCH');
      }
      proRoomApiSecrets.set(incarnationKey, {
        apiKey: issued.apiKey,
        keyId: typeof issued?.key?.keyId === 'string' ? issued.key.keyId : '',
      });
      form.reset();
      proRoomApiKeyDrafts.delete(incarnationKey);
      await loadProRoomApiKeys(
        roomCode,
        roomGeneration,
        roomStatus,
        panel,
        'API key issued. Copy it now.',
      );
      if (!ownsIssuance()) return;
      panel
        .querySelector<HTMLElement>(`[aria-label="${roomCode} Developer API key"]`)
        ?.focus({ preventScroll: true });
    } catch (error) {
      if (!ownsIssuance()) return;
      if (isProRoomGenerationMismatchError(error)) {
        const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
        if (incarnationKey) proRoomApiCache.delete(incarnationKey);
        clearProRoomApiSecret(roomCode, roomGeneration);
        renderProRoomApiPanel(roomCode, null, roomStatus, panel, {
          keys: [],
          maxActiveKeys: 3,
        });
        // The reload replaces the panel; the line of the room stays.
        setProRoomActionFailure(roomCode, roomGeneration, error, 'API key issuance failed.');
        loadProRooms({ updateTimestamp: false }).catch(() => {});
        return;
      }
      await loadProRoomApiKeys(
        roomCode,
        roomGeneration,
        roomStatus,
        panel,
        adminErrorMessage(error, 'API key issuance failed.'),
        true,
      );
    }
  });

  const list = document.createElement('div');
  list.className = 'pro-room-api-key-list';
  const refresh: ProRoomApiRefresh = async (
    nextMessage = '',
    nextIsError = false,
    reload = true,
  ) => {
    if (reload) {
      await loadProRoomApiKeys(
        roomCode,
        roomGeneration,
        roomStatus,
        panel,
        nextMessage,
        nextIsError,
      );
      return;
    }
    renderProRoomApiPanel(
      roomCode,
      roomGeneration,
      roomStatus,
      panel,
      payload,
      nextMessage,
      nextIsError,
    );
  };
  const rows = keys.map((key) =>
    renderProRoomApiKey(roomCode, roomGeneration, roomStatus, panel, key, refresh),
  );
  if (rows.length) list.append(...rows);
  else {
    const empty = document.createElement('p');
    empty.className = 'pro-room-api-empty';
    empty.textContent = 'No API keys issued for this room.';
    list.append(empty);
  }

  panel.append(head, renderProRoomApiSecret(roomCode, roomGeneration), form);
  if (issueReason) {
    panel.append(renderButtonReason(issue, `pro-room-${roomCode}-key-reason`, issueReason));
  }
  panel.append(status, list);
}

async function loadProRoomApiKeys(
  roomCode: string,
  roomGeneration: number | null,
  roomStatus: string,
  panel: HTMLElement,
  message = '',
  isError = false,
): Promise<void> {
  if (!panel?.isConnected) return;
  const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
  if (!incarnationKey) {
    renderProRoomApiPanel(
      roomCode,
      roomGeneration,
      roomStatus,
      panel,
      { keys: [], maxActiveKeys: 3 },
      'Room generation is unavailable. Refresh before making changes.',
      true,
    );
    return;
  }
  const requestGeneration = (proRoomApiRequestGenerations.get(incarnationKey) || 0) + 1;
  proRoomApiRequestGenerations.set(incarnationKey, requestGeneration);
  if (!message) {
    const status = panel.querySelector('[data-pro-room-api-status]');
    if (status) status.textContent = 'Loading API keys...';
  }
  try {
    const payload = await fetchJson(`/api/admin/pro-rooms/${roomCode}/api-keys`);
    if (proRoomApiRequestGenerations.get(incarnationKey) !== requestGeneration) return;
    if (normalizeProRoomGeneration(payload?.roomGeneration) !== roomGeneration) {
      throw new Error('PRO_ROOM_GENERATION_MISMATCH');
    }
    proRoomApiCache.set(incarnationKey, payload);
    if (panel.isConnected) {
      renderProRoomApiPanel(roomCode, roomGeneration, roomStatus, panel, payload, message, isError);
    }
  } catch (error) {
    if (proRoomApiRequestGenerations.get(incarnationKey) !== requestGeneration) return;
    const generationMismatch = isProRoomGenerationMismatchError(error);
    if (generationMismatch) {
      proRoomApiCache.delete(incarnationKey);
      clearProRoomApiSecret(roomCode, roomGeneration);
    }
    const cached = generationMismatch
      ? { keys: [], maxActiveKeys: 3 }
      : proRoomApiCache.get(incarnationKey) || { keys: [], maxActiveKeys: 3 };
    if (panel.isConnected) {
      renderProRoomApiPanel(
        roomCode,
        generationMismatch ? null : roomGeneration,
        roomStatus,
        panel,
        cached,
        adminErrorMessage(error, 'API keys could not be loaded.'),
        true,
      );
    }
    if (generationMismatch) loadProRooms({ updateTimestamp: false }).catch(() => {});
  }
}

function renderProRoomLabelEditor(
  room: ProRoomRecord,
  roomCode: string,
  roomGeneration: number,
): HTMLElement {
  const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration) ?? '';
  const form = document.createElement('form');
  form.className = 'pro-room-label-form';
  form.dataset.proRoomLabelForm = roomCode;

  const field = document.createElement('label');
  field.className = 'pro-room-label-field';
  const title = document.createElement('span');
  title.textContent = 'Room label';
  const input = document.createElement('input');
  input.name = 'label';
  input.value = proRoomLabelDrafts.get(incarnationKey) ?? String(room?.label || '');
  input.maxLength = 64;
  input.autocomplete = 'off';
  input.required = true;
  input.setAttribute('aria-label', `${roomCode} room label`);
  field.append(title, input);

  const save = document.createElement('button');
  save.type = 'submit';
  save.textContent = 'Save label';
  save.disabled = true;

  const status = document.createElement('p');
  status.className = 'pro-room-label-status';
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const syncSaveState = () => {
    const nextLabel = input.value.trim();
    save.disabled =
      !nextLabel || nextLabel.length > 64 || nextLabel === String(room?.label || '').trim();
  };
  syncSaveState();
  input.addEventListener('input', () => {
    if (input.value === String(room?.label || '')) proRoomLabelDrafts.delete(incarnationKey);
    else proRoomLabelDrafts.set(incarnationKey, input.value);
    syncSaveState();
  });
  addAsyncAdminEventListener(form, 'submit', async (event) => {
    event.preventDefault();
    const nextLabel = input.value.trim();
    if (!nextLabel || nextLabel.length > 64 || save.disabled) return;
    input.disabled = true;
    save.disabled = true;
    save.textContent = 'Saving...';
    status.textContent = '';
    status.classList.remove('is-error');
    try {
      const payload = await fetchJson(`/api/admin/pro-rooms/${roomCode}/label`, {
        method: 'POST',
        body: JSON.stringify({ roomGeneration, label: nextLabel }),
      });
      if (
        payload?.roomCode !== roomCode ||
        normalizeProRoomGeneration(payload?.roomGeneration) !== roomGeneration ||
        typeof payload?.label !== 'string' ||
        !payload.label.trim()
      ) {
        throw new Error('PRO_ROOM_GENERATION_MISMATCH');
      }
      room.label = payload.label.trim();
      input.value = room.label;
      proRoomLabelDrafts.delete(incarnationKey);
      const summaryLabel = form
        .closest('[data-pro-room-item]')
        ?.querySelector('[data-pro-room-label-value]');
      if (summaryLabel) summaryLabel.textContent = room.label;
      status.textContent =
        payload.changed === false ? 'Label is already up to date.' : 'Label saved.';
    } catch (error) {
      status.textContent = adminErrorMessage(error, 'Room label could not be saved.');
      status.classList.add('is-error');
      if (isProRoomGenerationMismatchError(error)) {
        // The reload replaces this form; the line of the room stays.
        setProRoomActionFailure(roomCode, roomGeneration, error, 'Room label could not be saved.');
        loadProRooms({ updateTimestamp: false }).catch(() => {});
      }
    } finally {
      input.disabled = false;
      save.textContent = 'Save label';
      syncSaveState();
    }
  });

  form.append(field, save, status);
  return form;
}

function renderProRoomActions(
  room: ProRoomRecord,
  roomCode: string,
  roomGeneration: number | null,
  rawStatus: string,
): HTMLElement {
  const section = document.createElement('section');
  section.className = 'pro-room-controls';
  const heading = document.createElement('strong');
  heading.textContent = 'Room controls';
  const actions = document.createElement('div');
  actions.className = 'pro-room-actions';
  const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
  const suspensionReason =
    typeof room?.suspensionReason === 'string' ? room.suspensionReason : null;
  const ownerAccountLinked =
    rawStatus === 'active' && typeof room?.ownerAccountLinked === 'boolean'
      ? room.ownerAccountLinked
      : null;
  const ownerTransferPrepared = room?.ownerTransferPrepared === true;
  if (!incarnationKey || roomGeneration === null) {
    const message = document.createElement('p');
    message.className = 'pro-room-terminal-copy';
    message.textContent =
      'Room generation is unavailable. Refresh before making administrative changes.';
    section.append(heading, message);
    return section;
  }

  if (rawStatus === 'decommissioning' || rawStatus === 'decommissioned') {
    const message = document.createElement('p');
    message.className = 'pro-room-terminal-copy';
    message.textContent =
      rawStatus === 'decommissioning'
        ? 'The room is closed while the final storage sweep completes.'
        : 'This room is permanently deleted. An administrator may register the room number as a new room.';
    section.append(heading, message);
    return section;
  }

  const labelEditor =
    rawStatus === 'provisioning' ? null : renderProRoomLabelEditor(room, roomCode, roomGeneration);

  if (rawStatus !== 'provisioning' && rawStatus !== 'suspended') {
    const open = document.createElement('a');
    open.href = `/${roomCode}`;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.textContent = 'Open room';
    actions.append(open);
  }

  const activation = document.createElement('button');
  activation.type = 'button';
  let activationReason = '';
  if (rawStatus === 'provisioning') {
    activation.textContent = 'Retry provisioning';
    addAsyncAdminEventListener(activation, 'click', async () => {
      activation.disabled = true;
      activation.textContent = 'Retrying...';
      setProRoomActionResult(roomCode, roomGeneration, '');
      try {
        await fetchJson('/api/admin/pro-rooms', {
          method: 'POST',
          body: JSON.stringify({ roomCode, label: room.label || undefined }),
        });
        await reloadProRoomsAfterChange(`${roomCode} provisioned.`, (message) =>
          setProRoomActionResult(roomCode, roomGeneration, message),
        );
      } catch (error) {
        setProRoomActionFailure(roomCode, roomGeneration, error, 'Provisioning retry failed.');
      } finally {
        activation.disabled = false;
        activation.textContent = 'Retry provisioning';
      }
    });
  } else if (rawStatus === 'active' && ownerAccountLinked === true) {
    activation.textContent = issuedOwnerRecoveryLinks.has(incarnationKey)
      ? 'Issue another owner recovery link'
      : 'Issue owner recovery link';
    activationReason =
      'Recovery works only for the same account already linked as owner. To assign a different or previously unlinked account, use ownership transfer.';
    addAsyncAdminEventListener(activation, 'click', async () => {
      activation.disabled = true;
      activation.textContent = 'Issuing...';
      setProRoomActionResult(roomCode, roomGeneration, '');
      try {
        const payload = await fetchJson(`/api/admin/pro-rooms/${roomCode}/owner-recovery-claim`, {
          method: 'POST',
          body: JSON.stringify({ roomGeneration }),
        });
        showProRoomClaim(payload, 'recovery', roomGeneration);
        activation.textContent = 'Issue another owner recovery link';
        activation.disabled = false;
      } catch (error) {
        activation.disabled = false;
        activation.textContent = 'Issue owner recovery link';
        setProRoomActionFailure(
          roomCode,
          roomGeneration,
          error,
          'Owner recovery link failed.',
          proRoomLinkErrorMessage,
        );
        loadProRooms({ updateTimestamp: false }).catch(() => {});
      }
    });
  } else if (
    (rawStatus === 'active' && ownerAccountLinked === false) ||
    (rawStatus === 'suspended' &&
      (suspensionReason === 'owner_account_deleted' ||
        (suspensionReason === 'ownership_transfer_pending' && !ownerTransferPrepared)))
  ) {
    activation.textContent = issuedOwnerTransferLinks.has(incarnationKey)
      ? 'Issue another owner transfer link'
      : 'Assign a new owner';
    activation.title =
      'Ownership transfer required. Bind a one-time ownership transfer link to one active MUSIXQUARE account.';
    activation.addEventListener('click', () =>
      openProRoomTransferDialog(roomCode, roomGeneration, activation),
    );
  } else if (rawStatus === 'active') {
    activation.textContent = 'Owner status unavailable';
    activationReason = 'Refresh the room list before issuing an owner-authority link.';
    activation.disabled = true;
  } else if (
    rawStatus === 'suspended' &&
    suspensionReason === 'ownership_transfer_pending' &&
    ownerTransferPrepared
  ) {
    activation.textContent = 'Replace expired transfer link';
    activation.title =
      'If the current transfer is still valid, the service will preserve it. Once it expires, this issues a replacement bound to the account you choose.';
    activation.addEventListener('click', () =>
      openProRoomTransferDialog(roomCode, roomGeneration, activation),
    );
  } else if (rawStatus === 'suspended') {
    // Only an activated room can be suspended, so it needs no activation link.
    activation.hidden = true;
  } else {
    activation.textContent = issuedActivationLinks.has(incarnationKey)
      ? 'Reissue activation link'
      : 'Issue activation link';
    addAsyncAdminEventListener(activation, 'click', async () => {
      activation.disabled = true;
      activation.textContent = 'Issuing...';
      setProRoomActionResult(roomCode, roomGeneration, '');
      try {
        const payload = await fetchJson(`/api/admin/pro-rooms/${roomCode}/activation-claim`, {
          method: 'POST',
          body: JSON.stringify({ roomGeneration }),
        });
        showProRoomClaim(payload, 'activation', roomGeneration);
        activation.textContent = 'Reissue activation link';
        activation.disabled = false;
      } catch (error) {
        activation.disabled = false;
        activation.textContent = 'Issue activation link';
        setProRoomActionFailure(
          roomCode,
          roomGeneration,
          error,
          'Activation link failed.',
          proRoomLinkErrorMessage,
        );
        loadProRooms({ updateTimestamp: false }).catch(() => {});
      }
    });
  }
  actions.append(activation);

  if (rawStatus === 'active' && ownerAccountLinked === true) {
    const transfer = document.createElement('button');
    transfer.type = 'button';
    transfer.className = 'is-secondary';
    transfer.textContent = issuedOwnerTransferLinks.has(incarnationKey)
      ? 'Issue another transfer link'
      : 'Transfer ownership';
    transfer.title =
      'Bind a one-time link to the exact recipient account. Redemption signs out the old owner and revokes API keys.';
    transfer.addEventListener('click', () =>
      openProRoomTransferDialog(roomCode, roomGeneration, transfer),
    );
    actions.append(transfer);
  }

  if (
    rawStatus === 'active' ||
    (rawStatus === 'suspended' && suspensionReason === 'operator_suspended')
  ) {
    const targetStatus = rawStatus === 'active' ? 'suspended' : 'active';
    const stateButton = document.createElement('button');
    stateButton.type = 'button';
    stateButton.className = rawStatus === 'active' ? 'is-danger' : 'is-secondary';
    stateButton.textContent = rawStatus === 'active' ? 'Suspend room' : 'Resume room';
    addAsyncAdminEventListener(stateButton, 'click', async () => {
      if (
        targetStatus === 'suspended' &&
        !window.confirm(`Suspend room ${roomCode}? Connected participants will be signed out.`)
      ) {
        return;
      }
      stateButton.disabled = true;
      stateButton.textContent = targetStatus === 'suspended' ? 'Suspending...' : 'Resuming...';
      setProRoomActionResult(roomCode, roomGeneration, '');
      try {
        const result = await fetchJson(`/api/admin/pro-rooms/${roomCode}/state`, {
          method: 'POST',
          body: JSON.stringify({ roomGeneration, status: targetStatus }),
        });
        if (
          result?.roomCode !== roomCode ||
          normalizeProRoomGeneration(result?.roomGeneration) !== roomGeneration ||
          result?.status !== targetStatus
        ) {
          throw new Error('PRO_ROOM_GENERATION_MISMATCH');
        }
        await reloadProRoomsAfterChange(
          targetStatus === 'suspended' ? `${roomCode} suspended.` : `${roomCode} resumed.`,
          (message) => setProRoomActionResult(roomCode, roomGeneration, message),
        );
      } catch (error) {
        setProRoomActionFailure(roomCode, roomGeneration, error, 'Room status update failed.');
      } finally {
        stateButton.disabled = false;
        stateButton.textContent = rawStatus === 'active' ? 'Suspend room' : 'Resume room';
      }
    });
    actions.append(stateButton);
  }

  section.append(heading);
  if (labelEditor) section.append(labelEditor);
  section.append(actions);
  if (activationReason) {
    section.append(
      renderButtonReason(activation, `pro-room-${roomCode}-link-reason`, activationReason),
    );
  }
  return section;
}

function renderProRoomDangerZone(
  roomCode: string,
  roomGeneration: number,
  rawStatus: string,
): HTMLElement {
  const section = document.createElement('section');
  section.className = 'pro-room-danger-zone';
  const copy = document.createElement('div');
  const heading = document.createElement('strong');
  heading.textContent = 'Danger zone';
  const description = document.createElement('p');
  description.textContent =
    rawStatus === 'decommissioning'
      ? 'Access is blocked. Uploaded media is being swept after old upload links expire.'
      : rawStatus === 'decommissioned'
        ? 'This room and its API access were permanently removed. The room number may be registered as a new room.'
        : 'Permanently remove this room, its uploaded media, access, and API keys.';
  copy.append(heading, description);
  if (rawStatus === 'decommissioning' || rawStatus === 'decommissioned') {
    section.append(copy);
    return section;
  }
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'is-danger';
  button.textContent = 'Delete room permanently';
  button.dataset.proRoomDestroy = roomCode;
  button.addEventListener('click', () =>
    openProRoomDestroyDialog(roomCode, roomGeneration, button),
  );
  section.append(copy, button);
  return section;
}

function renderProRoomLegacyOwnerRepair(
  room: ProRoomRecord,
  roomCode: string,
  roomGeneration: number,
  rawStatus: string,
): HTMLElement | DocumentFragment {
  const suspensionReason =
    typeof room?.suspensionReason === 'string' ? room.suspensionReason : null;
  const eligibleStatus =
    rawStatus === 'active' ||
    (rawStatus === 'suspended' && suspensionReason === 'operator_suspended');
  // The service refuses the repair unless the same owner has another room to keep.
  if (room?.ownerAccountLinked !== true || room.ownerHasAnotherRoom !== true || !eligibleStatus) {
    return document.createDocumentFragment();
  }

  const section = document.createElement('section');
  section.className = 'pro-room-owner-repair';
  const copy = document.createElement('div');
  const heading = document.createElement('strong');
  heading.textContent = 'Legacy owner repair';
  const description = document.createElement('p');
  description.textContent =
    'Only for a legacy beta account linked to two PRO rooms. Detach this room before assigning it to another account; room data is preserved. This is not transfer or deletion.';
  copy.append(heading, description);

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'is-danger';
  button.textContent = 'Detach legacy owner';
  button.dataset.proRoomOwnerDetach = roomCode;
  button.addEventListener('click', () =>
    openProRoomLegacyOwnerDetachDialog(roomCode, roomGeneration, button),
  );
  section.append(copy, button);
  return section;
}

function renderProRoomRow(room: ProRoomRecord): HTMLDetailsElement | null {
  const roomCode = normalizeProRoomCode(room?.roomCode);
  if (!roomCode) return null;
  const roomGeneration = normalizeProRoomGeneration(room?.roomGeneration);
  const incarnationKey = proRoomIncarnationKey(roomCode, roomGeneration);
  const rawStatus = proRoomRawStatus(room);
  const ownerAccountLinked =
    rawStatus === 'active' && typeof room?.ownerAccountLinked === 'boolean'
      ? room.ownerAccountLinked
      : null;
  const ownerTransferPrepared = room?.ownerTransferPrepared === true;
  const item = document.createElement('details');
  item.className = 'pro-room-item';
  item.dataset.proRoomItem = roomCode;
  if (roomGeneration !== null) item.dataset.proRoomGeneration = String(roomGeneration);
  item.open = expandedProRooms.has(roomCode);

  const summary = document.createElement('summary');
  summary.className = 'pro-room-summary';
  const identity = document.createElement('div');
  identity.className = 'pro-room-identity';
  const code = document.createElement('strong');
  code.textContent = roomCode;
  const label = document.createElement('span');
  label.dataset.proRoomLabelValue = roomCode;
  label.textContent = String(room.label || 'Unlabelled PRO room');
  identity.append(code, label);

  const details = document.createElement('div');
  details.className = 'pro-room-details';
  const status = document.createElement('span');
  const displayStatus =
    rawStatus === 'active' && ownerAccountLinked !== true
      ? ownerAccountLinked === false
        ? 'suspended'
        : 'provisioning'
      : rawStatus;
  status.className = `pro-room-state is-${displayStatus.replace(/[^a-z-]/g, '')}`;
  status.textContent = formatProRoomStatus(
    rawStatus,
    room?.suspensionReason,
    ownerAccountLinked,
    ownerTransferPrepared,
  );
  const created = document.createElement('small');
  const createdAt = formatAdminDateTime(room.createdAt);
  created.textContent = createdAt ? `Created ${createdAt}` : 'Creation time unavailable';
  details.append(status, created);
  const chevron = document.createElement('span');
  chevron.className = 'pro-room-chevron';
  chevron.setAttribute('aria-hidden', 'true');
  chevron.innerHTML =
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6.5 9 5.5 5.5L17.5 9"/></svg>';
  summary.append(identity, details, chevron);

  const expanded = document.createElement('div');
  expanded.className = 'pro-room-expanded';
  const controls = renderProRoomActions(room, roomCode, roomGeneration, rawStatus);
  const actionStatus = document.createElement('p');
  actionStatus.className = 'pro-room-status';
  actionStatus.dataset.proRoomActionStatus = '';
  actionStatus.setAttribute('role', 'status');
  actionStatus.setAttribute('aria-live', 'polite');
  controls.append(actionStatus);
  const apiPanel = document.createElement('section');
  apiPanel.className = 'pro-room-api-panel';
  apiPanel.dataset.proRoomApiPanel = roomCode;
  if (roomGeneration !== null) apiPanel.dataset.proRoomGeneration = String(roomGeneration);
  apiPanel.setAttribute('aria-label', `${roomCode} Developer API`);
  const isTerminal = rawStatus === 'decommissioning' || rawStatus === 'decommissioned';
  const cached = incarnationKey ? proRoomApiCache.get(incarnationKey) : null;
  if (!incarnationKey) {
    const unavailable = document.createElement('p');
    unavailable.className = 'pro-room-api-status is-error';
    unavailable.textContent =
      'Room generation is unavailable. Refresh before managing Developer API keys.';
    apiPanel.append(unavailable);
  } else if (isTerminal) {
    const unavailable = document.createElement('p');
    unavailable.className = 'pro-room-api-status';
    unavailable.textContent = 'Developer API access has been removed.';
    apiPanel.append(unavailable);
  } else if (cached) {
    renderProRoomApiPanel(roomCode, roomGeneration, rawStatus, apiPanel, cached);
  } else {
    renderProRoomApiShell(roomCode, apiPanel);
  }
  const dangerZone =
    incarnationKey && roomGeneration !== null
      ? renderProRoomDangerZone(roomCode, roomGeneration, rawStatus)
      : document.createDocumentFragment();
  const ownerRepair =
    incarnationKey && roomGeneration !== null
      ? renderProRoomLegacyOwnerRepair(room, roomCode, roomGeneration, rawStatus)
      : document.createDocumentFragment();
  expanded.append(controls, ownerRepair, apiPanel, dangerZone);
  item.append(summary, expanded);
  showProRoomActionResult(item, roomCode);
  // Also runs for a row that is created open, which is when its keys load.
  item.addEventListener('toggle', () => {
    if (item.open) {
      expandedProRooms.add(roomCode);
      if (!isTerminal && incarnationKey && roomGeneration !== null) {
        loadProRoomApiKeys(roomCode, roomGeneration, rawStatus, apiPanel).catch(() => {});
      }
    } else {
      expandedProRooms.delete(roomCode);
      proRoomActionResults.delete(roomCode);
      showProRoomActionResult(item, roomCode);
      if (incarnationKey) {
        proRoomApiRequestGenerations.set(
          incarnationKey,
          (proRoomApiRequestGenerations.get(incarnationKey) || 0) + 1,
        );
        clearProRoomApiSecret(roomCode, roomGeneration);
      }
    }
  });
  return item;
}

function renderProRooms(payload: AdminApiPayload): void {
  const allRooms = Array.isArray(payload?.rooms) ? payload.rooms : [];
  proRoomsSnapshot = allRooms;
  const query = String(proRoomSearchEl?.value || '')
    .trim()
    .toLocaleLowerCase('en-US');
  const rooms = query
    ? allRooms.filter((room) => {
        const roomCode = String(room?.roomCode || '').toLocaleLowerCase('en-US');
        const label = String(room?.label || '').toLocaleLowerCase('en-US');
        return roomCode.includes(query) || label.includes(query);
      })
    : allRooms;
  const currentIncarnations = new Set(
    allRooms
      .map((room) => proRoomIncarnationKey(room?.roomCode, room?.roomGeneration))
      .filter((incarnationKey): incarnationKey is string => incarnationKey !== null),
  );
  for (const collection of [
    issuedActivationLinks,
    issuedOwnerRecoveryLinks,
    issuedOwnerTransferLinks,
    proRoomApiCache,
    proRoomApiSecrets,
    proRoomApiIssuanceOwners,
    proRoomApiRequestGenerations,
    proRoomLabelDrafts,
    proRoomApiKeyDrafts,
  ]) {
    for (const incarnationKey of collection.keys()) {
      if (!currentIncarnations.has(incarnationKey)) collection.delete(incarnationKey);
    }
  }
  for (const [roomCode, result] of proRoomActionResults) {
    const room = allRooms.find((candidate) => candidate?.roomCode === roomCode);
    if (room && (result.roomGeneration ?? room.roomGeneration) === room.roomGeneration) continue;
    proRoomActionResults.delete(roomCode);
    // The room has no row any more, so its last error moves to the line above.
    if (!room && result.isError) setProRoomStatus(result.message, true);
  }
  if (visibleProRoomClaimIncarnation && !currentIncarnations.has(visibleProRoomClaimIncarnation)) {
    dismissProRoomClaim();
  }
  setAdminLine(
    proRoomListStatusEl,
    query
      ? `${formatter.format(rooms.length)} of ${formatCount(allRooms.length, 'room')}`
      : formatCount(allRooms.length, 'room'),
  );
  if (!proRoomListEl) return;
  const rows = rooms.map(renderProRoomRow).filter((row): row is HTMLDetailsElement => row !== null);
  if (rows.length) {
    proRoomListEl.replaceChildren(...rows);
    return;
  }
  const empty = document.createElement('p');
  empty.className = 'pro-room-empty';
  empty.textContent = query
    ? `No rooms match “${String(proRoomSearchEl?.value || '').trim()}”.`
    : 'No PRO rooms registered yet.';
  proRoomListEl.replaceChildren(empty);
}

function setProGrantCampaignMessage(message: string, isError = false): void {
  proGrantCampaignLoadErrorShown = false;
  if (!proGrantCampaignStatusEl) return;
  proGrantCampaignStatusEl.textContent = message || '';
  proGrantCampaignStatusEl.classList.toggle('is-error', isError);
}

function reportProGrantCampaignLoadError(error: unknown): void {
  if (isAdminRequestFailure(error) && error.code === 'ADMIN_REQUEST_CANCELLED') return;
  setProGrantCampaignMessage(adminErrorMessage(error, 'PRO grant campaign refresh failed.'), true);
  proGrantCampaignLoadErrorShown = true;
}

async function reloadProGrantCampaignsAfterChange(done: string): Promise<void> {
  setProGrantCampaignMessage(done);
  if (!(await didAdminReloadFail(loadProGrantCampaignStatus()))) return;
  setProGrantCampaignMessage(
    `${done} The event list could not be refreshed; press Refresh to check it.`,
  );
  // The next load that works clears the message.
  proGrantCampaignLoadErrorShown = true;
}

// Starting an event before its start time only schedules it.
function isProGrantCampaignStartAhead(
  campaign: { readonly startsAt?: AdminTimestamp } | null | undefined,
): boolean {
  return (normalizeCampaignTimestamp(campaign?.startsAt) ?? 0) > Date.now();
}

// Events from an earlier answer stay in the list when a later load fails.
function areProGrantCampaignsKnown(): boolean {
  return proGrantCampaignListState === 'known' || proGrantCampaigns.length > 0;
}

function setProGrantCampaignFormError(message: string): void {
  if (!proGrantCampaignFormStatusEl) return;
  proGrantCampaignFormStatusEl.textContent = message;
  proGrantCampaignFormStatusEl.classList.toggle('is-error', Boolean(message));
  if (message) proGrantCampaignFormStatusEl.scrollIntoView?.({ block: 'nearest' });
}

function proGrantCampaignStatusCopy(status: string): string {
  const labels: Readonly<Record<string, string>> = {
    active: 'Active',
    paused: 'Paused',
    scheduled: 'Scheduled',
    ended: 'Ended',
    revoked: 'Unused codes revoked',
    draft: 'Draft',
    review: 'In review',
    'not-created': 'Not created',
    loading: 'Loading',
    unavailable: 'Unavailable',
  };
  return labels[status] || status || 'Unknown';
}

function proGrantCampaignPublicPath(slug: unknown): string {
  const normalized = String(slug || '')
    .trim()
    .toLowerCase();
  const numbered = /^([a-z0-9]+(?:-[a-z0-9]+)*)-(\d+)$/u.exec(normalized);
  if (numbered) {
    return `/events/${encodeURIComponent(numbered[1] ?? '')}/${numbered[2] ?? ''}/`;
  }
  return `/events/${encodeURIComponent(normalized)}/`;
}

function proGrantCampaignPublicUrl(slug: unknown): string {
  return new URL(proGrantCampaignPublicPath(slug), window.location.origin).href;
}

/** The rooms of an event in words: an imported code file may leave numbers out. */
function proGrantRoomRange(roomCodes: readonly string[]): string {
  const runs: [first: string, last: string][] = [];
  for (const code of roomCodes) {
    const run = runs.at(-1);
    if (run && Number(code) === Number(run[1]) + 1) run[1] = code;
    else runs.push([code, code]);
  }
  if (runs.length > 4) return `${roomCodes[0]}–${roomCodes.at(-1)} with gaps`;
  return runs.map(([first, last]) => (first === last ? first : `${first}–${last}`)).join(', ');
}

function proGrantPoolFingerprint(config: ProGrantConfig | null): string {
  return config ? `${config.campaign.slug}:${config.roomCodes.join(',')}` : '';
}

function normalizeProGrantCampaignEntries(
  payload: AdminApiPayload,
): NormalizedProGrantCampaignEntry[] | null {
  if (!Array.isArray(payload?.campaigns)) return null;
  return payload.campaigns
    .map((entry) => {
      const campaign = entry?.campaign || entry;
      if (!campaign || typeof campaign.slug !== 'string' || typeof campaign.title !== 'string') {
        return null;
      }
      return {
        ...(entry?.campaign ? entry : {}),
        campaign,
        counts: entry?.counts || entry?.voucherCounts || campaign.counts || {},
        ...(Array.isArray(entry?.roomCodes) ? { roomCodes: entry.roomCodes } : {}),
      };
    })
    .filter((entry): entry is NormalizedProGrantCampaignEntry => entry !== null);
}

function renderProGrantCampaignList(): void {
  if (!proGrantCampaignListEl) return;
  const draftSlug = proGrantCampaignDraft?.campaign?.slug;
  const entries = proGrantCampaigns.filter((entry) => (entry.campaign || entry).slug !== draftSlug);
  if (proGrantCampaignDraft) entries.unshift(proGrantCampaignDraft);
  if (entries.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'pro-grant-campaign-empty';
    empty.innerHTML = areProGrantCampaignsKnown()
      ? '<strong>No events yet.</strong><span>Select New event to get started.</span>'
      : proGrantCampaignListState === 'loading'
        ? '<strong>Loading events...</strong>'
        : '<strong>Events could not be loaded.</strong><span>Press Refresh to try again.</span>';
    proGrantCampaignListEl.replaceChildren(empty);
    return;
  }
  const rows = entries.map((entry) => {
    const campaign = entry.campaign || entry;
    const counts = normalizedProGrantCounts(entry);
    const state = entry.isDraft ? 'review' : campaign.status || 'not-created';
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'pro-grant-campaign-item';
    button.dataset.proGrantCampaignSelect = campaign.slug;
    button.setAttribute('aria-pressed', String(campaign.slug === selectedProGrantCampaignSlug));
    button.disabled = proGrantCampaignBusy;
    const title = document.createElement('strong');
    title.textContent = proGrantCampaignDisplayTitle(campaign);
    const meta = document.createElement('span');
    meta.textContent = `${campaign.slug} · ${formatter.format(counts.redeemed)}/${formatter.format(counts.total)} redeemed`;
    const status = document.createElement('span');
    status.className = 'pro-grant-campaign-item-state';
    status.dataset.state = state;
    status.textContent = proGrantCampaignStatusCopy(state);
    button.append(title, meta, status);
    if (
      pendingProGrantVoucherExport?.campaign?.slug === campaign.slug &&
      !pendingProGrantVoucherExport?.applied
    ) {
      const pending = document.createElement('span');
      pending.className = 'pro-grant-campaign-pending';
      pending.textContent = 'Code file awaiting application';
      button.append(pending);
    }
    button.addEventListener('click', () => {
      const restoreFocus = document.activeElement === button;
      selectedProGrantCampaignSlug = campaign.slug || null;
      proGrantCampaignState = entry;
      renderProGrantCampaignState(entry);
      if (restoreFocus) {
        proGrantCampaignListEl
          ?.querySelector<HTMLElement>(`[data-pro-grant-campaign-select="${campaign.slug}"]`)
          ?.focus({ preventScroll: true });
      }
    });
    return button;
  });
  proGrantCampaignListEl.replaceChildren(...rows);
}

function setProGrantCampaignBusy(busy: boolean): void {
  const load = busy ? adminLatestLoads.get('pro-grants') : undefined;
  load?.abort();
  // Not every action loads the list again, so it must not stay on "Loading".
  if (load && proGrantCampaignListState === 'loading') proGrantCampaignListState = 'failed';
  proGrantCampaignBusy = busy;
  proGrantCampaignPanelEl?.toggleAttribute('aria-busy', busy);
  for (const button of [
    proGrantCampaignNewBtn,
    proGrantCampaignImportBtn,
    proGrantCampaignEditBtn,
    proGrantCampaignVerifyBtn,
    proGrantCampaignCreateBtn,
    proGrantCampaignApplyBtn,
    proGrantCampaignPauseBtn,
    proGrantCampaignEndBtn,
    proGrantCampaignRevokeBtn,
    proGrantCampaignDownloadBtn,
    proGrantCampaignCopyBtn,
  ]) {
    if (button) button.disabled = busy;
  }
  if (proGrantCampaignFormEl) {
    for (const control of proGrantCampaignFormEl.elements) {
      if ('disabled' in control && typeof control.disabled === 'boolean') control.disabled = busy;
    }
  }
  if (!busy) renderProGrantCampaignState(proGrantCampaignState);
}

function normalizedProGrantCounts(
  payload: ProGrantCampaignEntry | null | undefined,
): Required<ProGrantCounts> {
  const raw = payload?.counts || payload?.voucherCounts || {};
  const source = Array.isArray(raw)
    ? Object.fromEntries(
        raw
          .filter((entry) => typeof entry?.status === 'string')
          .map((entry) => [entry.status, Number(entry.count)]),
      )
    : raw;
  const count = (key: 'available' | 'redeemed' | 'revoked' | 'total'): number => {
    const value = Number(source[key] || 0);
    return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  };
  const available = count('available');
  const redeemed = count('redeemed');
  const revoked = count('revoked');
  const explicitTotal = count('total');
  return {
    total: explicitTotal || available + redeemed + revoked,
    available,
    redeemed,
    revoked,
  };
}

function renderProGrantCampaignState(payload: NormalizedProGrantCampaignEntry | null): void {
  if (!proGrantCampaignPanelEl) return;
  const entry = payload?.campaign || payload?.slug ? payload : selectedProGrantCampaign();
  const campaign = entry?.campaign || (entry?.slug ? entry : null);
  const config = campaign ? proGrantCampaignConfig(entry) : null;
  const campaignsKnown = areProGrantCampaignsKnown();
  const isLoading = proGrantCampaignListState === 'loading';
  const emptyState = campaignsKnown ? 'not-created' : isLoading ? 'loading' : 'unavailable';
  const state = entry?.isDraft ? 'review' : campaign?.status || emptyState;
  const counts = normalizedProGrantCounts(entry);
  const hasExactPendingBatch = Boolean(
    pendingProGrantVoucherExport &&
    campaign?.slug &&
    pendingProGrantVoucherExport.campaign?.slug === campaign.slug,
  );
  const pendingApplied = hasExactPendingBatch && pendingProGrantVoucherExport?.applied === true;
  const hasUnappliedBatch = Boolean(
    pendingProGrantVoucherExport && pendingProGrantVoucherExport.applied !== true,
  );
  const poolVerified = Boolean(
    verifiedProGrantPool?.fingerprint &&
    verifiedProGrantPool.fingerprint === proGrantPoolFingerprint(config),
  );
  proGrantCampaignPanelEl.dataset.proGrantCampaign = campaign?.slug || '';
  proGrantCampaignDetailEl?.toggleAttribute('data-empty', !campaign);
  if (proGrantCampaignTitleEl) {
    proGrantCampaignTitleEl.textContent =
      proGrantCampaignDisplayTitle(campaign) || 'Select an event';
  }
  if (proGrantCampaignMetaEl) {
    if (!campaign) {
      proGrantCampaignMetaEl.textContent = campaignsKnown
        ? 'Select an event from the list or create a new one.'
        : 'Select an event from the list.';
    } else {
      const rooms = config?.roomCodes || [];
      const roomRange =
        rooms.length > 0
          ? `${proGrantRoomRange(rooms)} · ${formatCount(rooms.length, 'room')}`
          : 'Room range unavailable';
      const starts = normalizeCampaignTimestamp(campaign.startsAt);
      const ends = normalizeCampaignTimestamp(campaign.endsAt);
      proGrantCampaignMetaEl.textContent = `${campaign.slug} · ${roomRange} · ${config?.campaign.perAccountLimit ?? 1} per account · ${
        starts ? formatAdminDateTime(starts) : 'Start time unset'
      }${ends ? `–${formatAdminDateTime(ends)}` : '–Manual end'}`;
    }
  }
  if (proGrantCampaignStateEl) {
    proGrantCampaignStateEl.textContent = proGrantCampaignStatusCopy(state);
    proGrantCampaignStateEl.dataset.state = state;
  }
  if (proGrantCampaignEventLinkEl) {
    proGrantCampaignEventLinkEl.hidden = !campaign;
    const link = proGrantCampaignEventLinkEl.querySelector('a');
    if (link && campaign) {
      link.href = proGrantCampaignPublicUrl(campaign.slug);
      link.textContent = proGrantCampaignPublicPath(campaign.slug);
    }
  }
  if (proGrantCampaignCountsEl) {
    proGrantCampaignCountsEl.textContent = campaign
      ? `${formatter.format(counts.total)} issued · ${formatter.format(counts.available)} available · ${formatter.format(counts.redeemed)} redeemed · ${formatter.format(counts.revoked)} revoked`
      : campaignsKnown
        ? 'Create a new event or select one from the list.'
        : isLoading
          ? 'Loading event status.'
          : 'Event status could not be loaded.';
  }
  const issuanceClosed =
    !campaign ||
    ['ended', 'revoked'].includes(state) ||
    (!entry?.isDraft && counts.total > 0 && !hasExactPendingBatch);
  if (proGrantCampaignCreateBtn) {
    proGrantCampaignCreateBtn.disabled =
      proGrantCampaignBusy ||
      !campaign ||
      issuanceClosed ||
      !poolVerified ||
      Boolean(pendingProGrantVoucherExport && !hasExactPendingBatch);
    proGrantCampaignCreateBtn.textContent = hasExactPendingBatch
      ? '2. Download the same code file again'
      : '2. Create code file';
  }
  if (proGrantCampaignApplyBtn) {
    proGrantCampaignApplyBtn.disabled =
      proGrantCampaignBusy || !hasExactPendingBatch || pendingApplied;
    proGrantCampaignApplyBtn.textContent = !pendingApplied
      ? '3. Start event'
      : isProGrantCampaignStartAhead(campaign)
        ? '3. Event scheduled'
        : '3. Event started';
  }
  if (proGrantCampaignVerifyBtn) {
    proGrantCampaignVerifyBtn.disabled = proGrantCampaignBusy || !campaign || issuanceClosed;
  }
  if (proGrantCampaignPauseBtn) {
    const canRecoverIssuedDraft = state === 'draft' && counts.total > 0;
    proGrantCampaignPauseBtn.disabled =
      proGrantCampaignBusy ||
      !campaign ||
      (!canRecoverIssuedDraft && !['active', 'paused', 'scheduled'].includes(state));
    proGrantCampaignPauseBtn.textContent = canRecoverIssuedDraft
      ? 'Start event'
      : state === 'paused'
        ? 'Resume'
        : 'Pause';
  }
  if (proGrantCampaignEndBtn) {
    proGrantCampaignEndBtn.disabled =
      proGrantCampaignBusy ||
      !campaign ||
      !['draft', 'active', 'paused', 'scheduled'].includes(state);
  }
  if (proGrantCampaignRevokeBtn) {
    proGrantCampaignRevokeBtn.disabled =
      proGrantCampaignBusy || !campaign || counts.available < 1 || state === 'revoked';
  }
  if (proGrantCampaignExportEl) proGrantCampaignExportEl.hidden = !hasExactPendingBatch;
  if (proGrantCampaignDownloadBtn) proGrantCampaignDownloadBtn.disabled = proGrantCampaignBusy;
  if (proGrantCampaignCopyBtn) proGrantCampaignCopyBtn.disabled = proGrantCampaignBusy;
  // Both stay on while a code file waits, and say so when pressed.
  if (proGrantCampaignNewBtn) {
    proGrantCampaignNewBtn.disabled = proGrantCampaignBusy || !campaignsKnown;
  }
  if (proGrantCampaignImportBtn) proGrantCampaignImportBtn.disabled = proGrantCampaignBusy;
  if (proGrantCampaignEditBtn) {
    // A code file fixes the address, times, and rooms of its event.
    proGrantCampaignEditBtn.hidden =
      !entry ||
      entry !== proGrantCampaignDraft ||
      hasUnappliedBatch ||
      proGrantCampaigns.some((saved) => (saved.campaign || saved).slug === campaign?.slug);
    proGrantCampaignEditBtn.disabled = proGrantCampaignBusy;
  }
  renderProGrantCampaignList();
}

async function loadProGrantCampaignStatus(): Promise<NormalizedProGrantCampaignEntry | null> {
  if (!proGrantCampaignPanelEl) return null;
  const load = beginLatestAdminLoad('pro-grants');
  if (proGrantCampaignListState === 'failed') {
    proGrantCampaignListState = 'loading';
    renderProGrantCampaignState(proGrantCampaignState);
  }
  try {
    let entries: NormalizedProGrantCampaignEntry[] | null = null;
    let usedLegacyStatusRoute = false;
    try {
      const listPayload = await fetchJson('/api/admin/pro-grants/campaigns', {
        signal: load.controller.signal,
      });
      throwIfAdminLoadStale(load);
      entries = normalizeProGrantCampaignEntries(listPayload);
    } catch (error) {
      if (!isAdminRequestFailure(error) || ![404, 405].includes(error.status ?? 0)) throw error;
    }
    if (entries === null) {
      usedLegacyStatusRoute = true;
      try {
        const legacy = await fetchJson(
          `/api/admin/pro-grants/campaigns/${PRO_GRANT_ASAMO_SLUG}/status`,
          { signal: load.controller.signal },
        );
        throwIfAdminLoadStale(load);
        entries = legacy?.campaign ? normalizeProGrantCampaignEntries({ campaigns: [legacy] }) : [];
        if (entries === null) entries = [];
      } catch (error) {
        if (isAdminRequestFailure(error) && error.status === 404) entries = [];
        else throw error;
      }
    }
    if (usedLegacyStatusRoute && entries.length === 0) {
      entries = [
        {
          campaign: {
            slug: PRO_GRANT_ASAMO_SLUG,
            title: PRO_GRANT_ASAMO_TITLE,
            status: 'not-created',
            startsAt: null,
            endsAt: null,
            perAccountLimit: 1,
          },
          counts: {},
          roomCodes: PRO_GRANT_ASAMO_ROOM_CODES,
          roomLabelPrefix: 'ASAMO 0',
          isDraft: true,
        },
      ];
    }
    throwIfAdminLoadStale(load);
    proGrantCampaigns = entries;
    if (
      !selectedProGrantCampaignSlug ||
      !proGrantCampaigns.some(
        (entry) => (entry.campaign || entry).slug === selectedProGrantCampaignSlug,
      )
    ) {
      selectedProGrantCampaignSlug =
        proGrantCampaignDraft?.campaign?.slug ||
        (proGrantCampaigns[0]?.campaign || proGrantCampaigns[0])?.slug ||
        null;
    }
    proGrantCampaignState = selectedProGrantCampaign();
    proGrantCampaignListState = 'known';
    if (proGrantCampaignLoadErrorShown) setProGrantCampaignMessage('');
    renderProGrantCampaignState(proGrantCampaignState);
    return proGrantCampaignState;
  } catch (error) {
    if (isLatestAdminLoad(load)) {
      proGrantCampaignListState = 'failed';
      renderProGrantCampaignState(proGrantCampaignState);
    }
    throw error;
  } finally {
    finishLatestAdminLoad(load);
  }
}

function campaignMutationBody(config: ProGrantConfig, dryRun: boolean) {
  return {
    slug: config.campaign.slug,
    title: config.campaign.title,
    startsAt: config.campaign.startsAt,
    endsAt: config.campaign.endsAt,
    perAccountLimit: config.campaign.perAccountLimit,
    dryRun,
  };
}

function findProGrantCampaignOverlap(config: ProGrantConfig | null) {
  if (!config) return null;
  const requested = new Set(config.roomCodes);
  for (const entry of proGrantCampaigns) {
    const campaign = entry.campaign || entry;
    if (campaign.slug === config.campaign.slug) continue;
    const overlap = proGrantCampaignRoomCodes(entry).find((roomCode) => requested.has(roomCode));
    if (overlap) return { roomCode: overlap, campaign };
  }
  return null;
}

function describeUnavailableProGrantRooms(inventory: ProGrantInventory): string {
  const first = inventory.unavailable[0];
  if (!first) throw new Error('PRO room inventory is invalid.');
  return `${formatCount(inventory.unavailable.length, 'room')} ${inventory.unavailable.length === 1 ? 'is' : 'are'} unavailable. ${first.roomCode} state: ${first.status}/${first.activationState}.`;
}

async function verifyProGrantCampaignPool(): Promise<void> {
  if (proGrantCampaignBusy) return;
  const config = proGrantCampaignConfig();
  if (!config || config.roomCodes.length === 0) {
    setProGrantCampaignMessage(
      'This event does not have a valid contiguous room-code range.',
      true,
    );
    return;
  }
  setProGrantCampaignBusy(true);
  setProGrantCampaignMessage(
    `Checking ${proGrantRoomRange(config.roomCodes)} without making changes...`,
  );
  try {
    await loadProGrantCampaignStatus();
    const overlap = findProGrantCampaignOverlap(config);
    if (overlap) {
      throw new Error(
        `Room ${overlap.roomCode} overlaps with “${proGrantCampaignDisplayTitle(overlap.campaign)}”.`,
      );
    }
    await fetchJson('/api/admin/pro-grants/campaigns', {
      method: 'POST',
      body: JSON.stringify(campaignMutationBody(config, true)),
    });
    const inventory = await loadProGrantRoomInventory(config.roomCodes);
    if (inventory.unavailable.length > 0) {
      verifiedProGrantPool = null;
      setProGrantCampaignMessage(describeUnavailableProGrantRooms(inventory), true);
      return;
    }
    verifiedProGrantPool = {
      fingerprint: proGrantPoolFingerprint(config),
      inventory,
      verifiedAt: Date.now(),
    };
    setProGrantCampaignMessage(
      inventory.needsProvisioning.length > 0
        ? `${formatCount(inventory.needsProvisioning.length, 'room')} will be provisioned during the apply step. Save the code file first.`
        : config.roomCodes.length === 1
          ? 'The room is prepared and inactive.'
          : `All ${formatter.format(config.roomCodes.length)} rooms are prepared and inactive.`,
    );
  } catch (error) {
    verifiedProGrantPool = null;
    setProGrantCampaignMessage(
      adminErrorMessage(error, 'The event room codes could not be verified.'),
      true,
    );
    throw error;
  } finally {
    setProGrantCampaignBusy(false);
  }
}

function assertSecretFreeProGrantConfirmation(
  payload: AdminApiPayload,
  batch: ProGrantVoucherBatch,
  inventory: ProGrantInventory,
): AdminApiPayload {
  if (/"(?:code|codeDigest|code_digest)"\s*:/iu.test(JSON.stringify(payload))) {
    throw new Error('PRO_GRANT_SECRET_ECHO_REJECTED');
  }
  const mappings = payload?.mappings;
  if (
    payload?.requestId !== batch.requestId ||
    payload?.campaign?.slug !== batch.campaign.slug ||
    payload?.count !== batch.vouchers.length ||
    !Array.isArray(mappings) ||
    mappings.length !== batch.vouchers.length
  ) {
    throw new Error('PRO_GRANT_BATCH_CONFIRMATION_MISMATCH');
  }
  const expectedRooms = new Set(batch.vouchers.map((voucher) => voucher.roomCode));
  const expectedGenerations = new Map<string, number>();
  for (const room of [...(inventory?.ready || []), ...(inventory?.unavailable || [])]) {
    if (
      expectedRooms.has(room?.roomCode) &&
      Number.isSafeInteger(room?.roomGeneration) &&
      room.roomGeneration >= 0
    ) {
      expectedGenerations.set(room.roomCode, room.roomGeneration);
    }
  }
  const voucherIds = new Set<string>();
  for (const mapping of mappings) {
    const expectedGeneration = expectedGenerations.get(mapping?.roomCode);
    if (
      typeof mapping?.voucherId !== 'string' ||
      !/^voucher_[A-Za-z0-9_-]{22}$/u.test(mapping.voucherId) ||
      voucherIds.has(mapping.voucherId) ||
      typeof mapping?.roomCode !== 'string' ||
      !expectedRooms.delete(mapping.roomCode) ||
      typeof mapping?.roomGeneration !== 'number' ||
      !Number.isSafeInteger(mapping.roomGeneration) ||
      mapping.roomGeneration < 0 ||
      (expectedGeneration !== undefined && mapping.roomGeneration !== expectedGeneration) ||
      typeof mapping?.status !== 'string' ||
      !['available', 'redeemed', 'revoked'].includes(mapping.status)
    ) {
      throw new Error('PRO_GRANT_BATCH_CONFIRMATION_MISMATCH');
    }
    voucherIds.add(mapping.voucherId);
  }
  if (expectedRooms.size !== 0) throw new Error('PRO_GRANT_BATCH_CONFIRMATION_MISMATCH');
  return payload;
}

async function applyPendingProGrantVoucherBatch(): Promise<void> {
  const batch = pendingProGrantVoucherExport;
  if (!batch || proGrantCampaignBusy) return;
  const config = {
    campaign: batch.campaign,
    roomCodes: batch.vouchers.map((voucher) => voucher.roomCode),
    roomLabelPrefix: batch.roomLabelPrefix || batch.campaign.title,
    isDraft: false,
  };
  setProGrantCampaignBusy(true);
  setProGrantCampaignMessage(
    'Rechecking the saved code file against the room range and starting the event...',
  );
  try {
    const overlap = findProGrantCampaignOverlap(config);
    if (overlap) {
      throw new Error(
        `Room ${overlap.roomCode} overlaps with “${proGrantCampaignDisplayTitle(overlap.campaign)}”.`,
      );
    }
    const provisioning = await provisionProGrantRoomPool(config);
    // Rooms in use allow only the replay of a batch the server already has. Its
    // event exists, so a missing one must not be created without codes.
    if (!provisioning.replayOnly) {
      await fetchJson('/api/admin/pro-grants/campaigns', {
        method: 'POST',
        body: JSON.stringify(campaignMutationBody(config, false)),
      });
    }
    const confirmation = await fetchJson(
      `/api/admin/pro-grants/campaigns/${encodeURIComponent(batch.campaign.slug)}/vouchers`,
      {
        method: 'POST',
        body: JSON.stringify({
          requestId: batch.requestId,
          dryRun: false,
          vouchers: batch.vouchers,
        }),
      },
    ).catch((error: unknown) => {
      const code = error instanceof Error ? error.message : '';
      if (
        provisioning.replayOnly &&
        ['CAMPAIGN_NOT_FOUND', 'PRO_GRANT_ROOM_UNAVAILABLE'].includes(code)
      ) {
        throw new Error(describeUnavailableProGrantRooms(provisioning.inventory), { cause: error });
      }
      throw error;
    });
    assertSecretFreeProGrantConfirmation(confirmation, batch, provisioning.inventory);
    if (provisioning.replayOnly && confirmation.replayed !== true) {
      throw new Error('Unavailable rooms may only be accepted for an exact existing batch replay.');
    }
    await fetchJson(
      `/api/admin/pro-grants/campaigns/${encodeURIComponent(batch.campaign.slug)}/status`,
      {
        method: 'POST',
        body: JSON.stringify({
          requestId: batch.requestId,
          status: 'active',
          dryRun: false,
        }),
      },
    );
    batch.applied = true;
    proGrantCampaignDraft = null;
    await reloadProGrantCampaignsAfterChange(
      confirmation.replayed
        ? 'The existing batch is an exact match. No new codes were created.'
        : `${formatCount(batch.vouchers.length, 'code')} ${batch.vouchers.length === 1 ? 'was' : 'were'} applied. Keep the downloaded file secure.`,
    );
  } catch (error) {
    setProGrantCampaignMessage(
      `${adminErrorMessage(error, 'The codes could not be applied.')} The same batch remains in memory, so you can check the status and retry.`,
      true,
    );
    throw error;
  } finally {
    setProGrantCampaignBusy(false);
  }
}

async function createAndDownloadProGrantVouchers(): Promise<void> {
  if (proGrantCampaignBusy) return;
  if (pendingProGrantVoucherExport) {
    if (pendingProGrantVoucherExport.campaign.slug !== selectedProGrantCampaignSlug) {
      setProGrantCampaignMessage(
        `An unapplied code file for “${proGrantCampaignDisplayTitle(pendingProGrantVoucherExport.campaign)}” is in memory. Apply that event first, or leave the page to discard it.`,
        true,
      );
      return;
    }
    downloadProGrantVoucherExport();
    setProGrantCampaignMessage(
      'Downloaded the same code file again. Check the file before starting the event.',
    );
    return;
  }
  const config = proGrantCampaignConfig();
  if (!config || verifiedProGrantPool?.fingerprint !== proGrantPoolFingerprint(config)) {
    setProGrantCampaignMessage('Verify the room codes in step 1 first.', true);
    return;
  }
  pendingProGrantVoucherExport = createProGrantVoucherExport(config);
  renderProGrantCampaignState(proGrantCampaignState);
  // This phase performs no remote mutation. The operator explicitly applies
  // only after confirming that the recoverable plaintext file was saved.
  downloadProGrantVoucherExport(pendingProGrantVoucherExport);
  setProGrantCampaignMessage(
    'The code file is ready. Confirm the download, then continue to step 3.',
  );
}

async function setProGrantCampaignOperationalStatus(
  status: 'active' | 'paused' | 'ended',
): Promise<void> {
  if (proGrantCampaignBusy || !['active', 'paused', 'ended'].includes(status)) return;
  const campaign = selectedProGrantCampaign()?.campaign || selectedProGrantCampaign();
  if (!campaign?.slug) return;
  if (status === 'ended') {
    const confirmed = window.confirm(
      `End “${proGrantCampaignDisplayTitle(campaign)}”?\n\nUnused codes will be preserved but can no longer be redeemed. An ended event cannot be restarted. Already granted PRO rooms remain active.`,
    );
    if (!confirmed) return;
  }
  const starting = campaign.status === 'draft';
  setProGrantCampaignBusy(true);
  setProGrantCampaignMessage(
    status === 'paused'
      ? 'Pausing the event...'
      : status === 'ended'
        ? 'Ending the event...'
        : starting
          ? 'Starting the event...'
          : 'Resuming the event...',
  );
  try {
    await fetchJson(`/api/admin/pro-grants/campaigns/${encodeURIComponent(campaign.slug)}/status`, {
      method: 'POST',
      body: JSON.stringify({ requestId: createProGrantBatchRequestId(), status, dryRun: false }),
    });
    await reloadProGrantCampaignsAfterChange(
      status === 'paused'
        ? 'The event is paused.'
        : status === 'ended'
          ? 'The event has ended. Unused codes are preserved.'
          : !starting
            ? 'The event has resumed.'
            : isProGrantCampaignStartAhead(campaign)
              ? 'The event is scheduled.'
              : 'The event has started.',
    );
  } finally {
    setProGrantCampaignBusy(false);
  }
}

async function revokeProGrantCampaign(): Promise<void> {
  if (proGrantCampaignBusy) return;
  const entry = selectedProGrantCampaign();
  const campaign = entry?.campaign || entry;
  if (!campaign?.slug) return;
  const available = normalizedProGrantCounts(entry).available;
  // Revoking also ends an event that is still open.
  const endsEvent = campaign.status !== 'ended';
  const confirmed = window.confirm(
    `Permanently revoke ${formatCount(available, 'unused code')} for “${proGrantCampaignDisplayTitle(campaign)}”?\n\nThis cannot be undone. ${endsEvent ? 'The event also ends, and an ended event cannot be restarted. ' : ''}Redeemed codes and granted PRO rooms are unchanged.`,
  );
  if (!confirmed) return;
  setProGrantCampaignBusy(true);
  setProGrantCampaignMessage('Permanently revoking unused codes...');
  try {
    await fetchJson(`/api/admin/pro-grants/campaigns/${encodeURIComponent(campaign.slug)}/revoke`, {
      method: 'POST',
      body: JSON.stringify({
        requestId: createProGrantBatchRequestId(),
        reason: 'operator_revoked',
      }),
    });
    await reloadProGrantCampaignsAfterChange(
      `Unused codes were revoked${endsEvent ? ' and the event has ended' : ''}. Already granted PRO rooms are unchanged.`,
    );
  } finally {
    setProGrantCampaignBusy(false);
  }
}

function formControlValue(form: HTMLFormElement, name: string): string {
  const control = form.elements.namedItem(name);
  return control && 'value' in control ? String(control.value) : '';
}

function focusFormControl(form: HTMLFormElement, selector: string): void {
  form.querySelector<HTMLElement>(selector)?.focus();
}

// Chromium ends the typing step of a field when a node is removed, and Ctrl+Z
// would then take back one letter at a time. Keep the preview's text node.
function setPreviewText(target: Element, value: string): void {
  const text = target.firstChild;
  if (text instanceof Text && !text.nextSibling) text.data = value;
  else target.textContent = value;
}

function updateProGrantCampaignFormPreview(): void {
  if (!proGrantCampaignFormEl) return;
  const slug = formControlValue(proGrantCampaignFormEl, 'slug').trim().toLowerCase();
  const slugPreview = proGrantCampaignFormEl.querySelector('[data-pro-grant-slug-preview]');
  if (slugPreview)
    setPreviewText(slugPreview, slug ? proGrantCampaignPublicPath(slug).slice(8, -1) : 'event');
  const rangePreview = proGrantCampaignFormEl.querySelector('[data-pro-grant-range-preview]');
  if (!rangePreview) return;
  const startCode = formControlValue(proGrantCampaignFormEl, 'roomStartCode');
  const roomCount = formControlValue(proGrantCampaignFormEl, 'roomCount');
  if (startCode.replace(/\D/gu, '').length < 6 || !roomCount) {
    setPreviewText(rangePreview, PRO_GRANT_RANGE_HINT);
    rangePreview.classList.remove('is-error');
    return;
  }
  try {
    const roomCodes = campaignRoomCodesFromRange(startCode, Number(roomCount));
    setPreviewText(
      rangePreview,
      `${roomCodes[0]}–${roomCodes.at(-1)} · ${formatCount(roomCodes.length, 'room')} · 1 per account`,
    );
    rangePreview.classList.remove('is-error');
  } catch (error) {
    setPreviewText(rangePreview, adminErrorMessage(error, 'Check the room range.'));
    rangePreview.classList.add('is-error');
  }
}

function waitingProGrantCodeFileMessage(batch: ProGrantVoucherBatch): string {
  return `A code file for “${proGrantCampaignDisplayTitle(batch.campaign)}” is waiting to be applied. Start that event first, or leave the page to discard it.`;
}

/** Shows the event of a code file that waits, because no other may start before it. */
function showWaitingProGrantCodeFile(): boolean {
  const batch = pendingProGrantVoucherExport;
  if (!batch || batch.applied === true) return false;
  selectedProGrantCampaignSlug = batch.campaign.slug;
  proGrantCampaignState = selectedProGrantCampaign();
  renderProGrantCampaignState(proGrantCampaignState);
  setProGrantCampaignMessage(waitingProGrantCodeFileMessage(batch), true);
  proGrantCampaignStatusEl?.scrollIntoView?.({ block: 'nearest' });
  return true;
}

function fillProGrantCampaignForm(
  form: HTMLFormElement,
  event: NormalizedProGrantCampaignEntry | 'new',
): void {
  form.reset();
  const values: Record<string, string> =
    event === 'new'
      ? { startsAt: formatCampaignLocalDateTime(Date.now()) }
      : {
          title: event.campaign.title,
          slug: event.campaign.slug,
          roomStartCode: event.campaign.roomStartCode ?? '',
          roomCount: String(event.campaign.roomCount ?? ''),
          startsAt: formatCampaignLocalDateTime(event.campaign.startsAt),
          endsAt: formatCampaignLocalDateTime(event.campaign.endsAt),
        };
  for (const [name, value] of Object.entries(values)) {
    const control = form.elements.namedItem(name);
    if (control && 'value' in control) control.value = value;
  }
}

function openProGrantCampaignForm(event: NormalizedProGrantCampaignEntry | 'new'): void {
  if (!proGrantCampaignFormEl || showWaitingProGrantCodeFile()) return;
  if (pendingProGrantVoucherExport?.applied === true) {
    pendingProGrantVoucherExport = null;
    renderProGrantCampaignState(proGrantCampaignState);
  }
  if (event !== 'new' && verifiedProGrantPool) {
    verifiedProGrantPool = null;
    renderProGrantCampaignState(proGrantCampaignState);
    setProGrantCampaignMessage(
      'Verify the room codes in step 1 again before you create the codes.',
    );
  }
  const formTitle = proGrantCampaignFormEl.querySelector('[data-pro-grant-form-title]');
  if (formTitle) formTitle.textContent = event === 'new' ? 'New event' : 'Edit event';
  if (proGrantCampaignFormEvent !== event) {
    fillProGrantCampaignForm(proGrantCampaignFormEl, event);
    proGrantCampaignFormEvent = event;
  }
  setProGrantCampaignFormError('');
  proGrantCampaignFormEl.hidden = false;
  updateProGrantCampaignFormPreview();
  focusFormControl(proGrantCampaignFormEl, 'input[name="title"]');
}

// The fields keep their values for the next opening.
function closeProGrantCampaignForm(): void {
  if (!proGrantCampaignFormEl) return;
  proGrantCampaignFormEl.hidden = true;
  setProGrantCampaignFormError('');
  const isEdit = proGrantCampaignFormEvent !== null && proGrantCampaignFormEvent !== 'new';
  const opener = isEdit && !proGrantCampaignEditBtn?.hidden ? proGrantCampaignEditBtn : null;
  (opener ?? proGrantCampaignNewBtn)?.focus();
}

function stageProGrantCampaignFromForm(): void {
  if (!proGrantCampaignFormEl) return;
  const form = new FormData(proGrantCampaignFormEl);
  const title = String(form.get('title') || '').trim();
  const slug = String(form.get('slug') || '')
    .trim()
    .toLowerCase();
  if (!title || title.length > 80) throw new Error('Check the event name.');
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug) || slug.length > 48) {
    throw new Error('The URL slug may contain lowercase letters, numbers, and hyphens only.');
  }
  if (pendingProGrantVoucherExport && pendingProGrantVoucherExport.applied !== true) {
    throw new Error(waitingProGrantCodeFileMessage(pendingProGrantVoucherExport));
  }
  if (proGrantCampaigns.some((entry) => (entry.campaign || entry).slug === slug)) {
    throw new Error('Another event already uses this URL slug.');
  }
  const roomCodes = campaignRoomCodesFromRange(
    form.get('roomStartCode'),
    Number(form.get('roomCount')),
  );
  const startsAt = parseCampaignLocalDateTime(form.get('startsAt'), { required: true });
  const endsAt = parseCampaignLocalDateTime(form.get('endsAt'));
  if (startsAt === null) throw new Error('Enter a start time.');
  if (endsAt !== null && endsAt <= startsAt) {
    throw new Error('The end time must be later than the start time.');
  }
  const firstRoomCode = roomCodes[0];
  if (!firstRoomCode) throw new Error('Check the room range.');
  const draft: NormalizedProGrantCampaignEntry = {
    campaign: {
      slug,
      title,
      status: 'not-created',
      startsAt,
      endsAt,
      perAccountLimit: 1,
      roomStartCode: firstRoomCode,
      roomCount: roomCodes.length,
    },
    counts: {},
    roomCodes,
    roomLabelPrefix: title,
    isDraft: true,
  };
  const overlap = findProGrantCampaignOverlap(proGrantCampaignConfig(draft));
  if (overlap) {
    throw new Error(
      `Room ${overlap.roomCode} overlaps with “${proGrantCampaignDisplayTitle(overlap.campaign)}”.`,
    );
  }
  proGrantCampaignDraft = draft;
  selectedProGrantCampaignSlug = slug;
  proGrantCampaignState = draft;
  verifiedProGrantPool = null;
  closeProGrantCampaignForm();
  proGrantCampaignFormEvent = null;
  renderProGrantCampaignState(draft);
  setProGrantCampaignMessage('Event details reviewed. Verify the room codes in step 1.');
}

const PRO_ROOM_LIST_STALE_NOTE =
  ' The room list could not be refreshed; press Refresh to check it.';

async function reloadProRoomsAfterChange(
  done: string,
  show: (message: string) => void,
): Promise<void> {
  show(done);
  if (!(await didAdminReloadFail(loadProRooms()))) return;
  proRoomsLoaded = false;
  show(`${done}${PRO_ROOM_LIST_STALE_NOTE}`);
}

function clearProRoomListStaleNotes(): void {
  const withoutNote = (message: string) => message.slice(0, -PRO_ROOM_LIST_STALE_NOTE.length);
  for (const [roomCode, result] of proRoomActionResults) {
    if (!result.message.endsWith(PRO_ROOM_LIST_STALE_NOTE)) continue;
    proRoomActionResults.set(roomCode, { ...result, message: withoutNote(result.message) });
  }
  const registration = proRoomStatusEl?.textContent || '';
  if (registration.endsWith(PRO_ROOM_LIST_STALE_NOTE)) setProRoomStatus(withoutNote(registration));
}

async function loadProRooms(
  options: { readonly updateTimestamp?: boolean } = {},
): Promise<AdminApiPayload> {
  const load = beginLatestAdminLoad('pro-rooms');
  setAdminLine(proRoomListStatusEl, 'Refreshing...');
  try {
    const payload = await fetchJson('/api/admin/pro-rooms', {
      signal: load.controller.signal,
    });
    throwIfAdminLoadStale(load);
    clearProRoomListStaleNotes();
    renderProRooms(payload);
    proRoomsLoaded = true;
    recordAdminTabUpdate('pro-rooms', payload.generatedAt, options.updateTimestamp !== false);
    return payload;
  } catch (error) {
    showAdminLineError(proRoomListStatusEl, error, 'PRO rooms refresh failed.');
    // The general sentence is about a change of one room.
    if (isAdminRequestFailure(error) && error.message === 'PRO_ROOM_REGISTRY_UNAVAILABLE') {
      setAdminLine(
        proRoomListStatusEl,
        'The PRO room list is temporarily unavailable. Refresh again in a moment.',
        true,
      );
    }
    throw error;
  } finally {
    finishLatestAdminLoad(load);
  }
}

function registeredProRoomMessage(
  roomCode: string,
  typedLabel: string,
  { room, alreadyRegistered }: AdminApiPayload,
): string {
  const label = room?.label || 'Unlabelled PRO room';
  const rename = 'To rename it, open it in the list below.';
  if (alreadyRegistered) {
    return `${roomCode} is already registered as “${label}”. Nothing was changed. ${rename}`;
  }
  // A room whose provisioning did not finish before keeps its first label.
  return room && typedLabel && label !== typedLabel
    ? `${roomCode} registered. It keeps its earlier label “${label}”. ${rename}`
    : `${roomCode} registered.`;
}

async function registerProRoom(): Promise<AdminApiPayload> {
  const roomCode = normalizeProRoomCode(proRoomCodeEl?.value);
  const label = String(proRoomLabelEl?.value || '').trim();
  if (!roomCode) throw new Error('Room number must be six digits beginning with 0.');
  if (label.length > 64) throw new Error('Label must be 64 characters or fewer.');

  if (proRoomRegisterBtn) proRoomRegisterBtn.disabled = true;
  setProRoomStatus('Registering...');
  try {
    const payload = await fetchJson('/api/admin/pro-rooms', {
      method: 'POST',
      body: JSON.stringify({ roomCode, ...(label ? { label } : {}) }),
    });
    // The number keeps its room and label, so the typed values stay for another try.
    if (!payload.alreadyRegistered) proRoomForm?.reset();
    await reloadProRoomsAfterChange(
      registeredProRoomMessage(roomCode, label, payload),
      setProRoomStatus,
    );
    return payload;
  } finally {
    if (proRoomRegisterBtn) proRoomRegisterBtn.disabled = false;
  }
}

const ADMIN_TAB_STORAGE_KEY = 'mxqr-admin-tab';

// The tab that was open before a reload or a new login.
function rememberedAdminTab(): string {
  let tab: string | null = null;
  try {
    tab = window.sessionStorage.getItem(ADMIN_TAB_STORAGE_KEY);
  } catch {
    // Storage can be unavailable in hardened browser profiles.
  }
  return tab && adminTabs.some((button) => button.dataset.adminTab === tab) ? tab : 'operations';
}

function rememberAdminTab(tab: string): void {
  try {
    window.sessionStorage.setItem(ADMIN_TAB_STORAGE_KEY, tab);
  } catch {
    // Storage can be unavailable in hardened browser profiles.
  }
}

function setActiveTab(tab: string): void {
  activeAdminTab = tab;
  if (tab !== 'maintenance') closeServiceStatusConfirmation({ restoreFocus: false });
  adminTabs.forEach((button) => {
    const active = button.dataset.adminTab === tab;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', active ? 'true' : 'false');
  });
  adminViews.forEach((view) => {
    const active = view.dataset.adminView === tab;
    view.hidden = !active;
    view.classList.toggle('is-active', active);
  });
  if (dashboardTitle) dashboardTitle.textContent = announcementTitle(tab);
  if (updatedAtEl?.textContent === shownAdminTabTime) showAdminTabTime();
}

// No metrics request is sent during maintenance. Metrics loaded before it stay.
function showMetricsMaintenanceNotice(): void {
  if (!accountMetricsEl || accountMetricsEl.childElementCount) return;
  const notice = document.createElement('p');
  notice.className = 'admin-metric-unavailable';
  notice.dataset.metricsMaintenance = '';
  notice.textContent = MAINTENANCE_UNAVAILABLE_MESSAGE;
  accountMetricsEl.replaceChildren(notice);
}

function metricsMaintenanceNotice(): Element | null {
  return accountMetricsEl?.querySelector('[data-metrics-maintenance]') ?? null;
}

function renderAccountMetrics(accounts: AdminAccountSummary | null | undefined): void {
  if (!accountMetricsEl) return;
  if (!accounts) {
    const unavailable = document.createElement('p');
    unavailable.className = 'admin-metric-unavailable';
    unavailable.textContent = 'Account metrics are temporarily unavailable.';
    accountMetricsEl.replaceChildren(unavailable);
    return;
  }
  const metrics: readonly (readonly [string, number, string])[] = [
    ['Active accounts', accounts.totalAccounts, 'Current active account records'],
    [
      'Nickname complete',
      accounts.nicknameCompleteAccounts,
      'Accounts that completed nickname setup',
    ],
    [
      `Inactive ${accounts.inactiveDays}+ days`,
      accounts.inactiveAccounts,
      'No sign-in or authenticated activity in the period',
    ],
  ];
  accountMetricsEl.replaceChildren(
    ...metrics.map(([label, value, description]) => {
      const item = document.createElement('article');
      item.className = 'account-metric';
      const labelEl = document.createElement('span');
      labelEl.textContent = label;
      const valueEl = document.createElement('strong');
      valueEl.textContent = formatter.format(value);
      const descriptionEl = document.createElement('small');
      descriptionEl.textContent = description;
      item.append(labelEl, valueEl, descriptionEl);
      return item;
    }),
  );
}

function appendSvgElement<K extends keyof SVGElementTagNameMap>(
  parent: SVGElement,
  name: K,
  attributes: Readonly<Record<string, string>>,
): SVGElementTagNameMap[K] {
  const element = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, value);
  parent.appendChild(element);
  return element;
}

function lifetimeLinePath(
  points: readonly AdminLifetimeMetricPoint[],
  value: (point: AdminLifetimeMetricPoint) => number,
  maxValue: number,
): string {
  const width = 1_000;
  const height = 220;
  const timestamps = points.map((point) => Date.parse(point.start));
  const minTime = Math.min(...timestamps);
  const maxTime = Math.max(...timestamps);
  const span = Math.max(1, maxTime - minTime);
  if (points.length === 1) {
    const y =
      height - (Math.max(0, value(points[0] as AdminLifetimeMetricPoint)) / maxValue) * height;
    return `M0 ${y.toFixed(2)} L${width} ${y.toFixed(2)}`;
  }
  return points
    .map((point, index) => {
      const timestamp = timestamps[index] ?? minTime;
      const x = ((timestamp - minTime) / span) * width;
      const y = height - (Math.max(0, value(point)) / maxValue) * height;
      return `${index === 0 ? 'M' : 'L'}${x.toFixed(2)} ${y.toFixed(2)}`;
    })
    .join(' ');
}

function lifetimeSinceText(startedAt: AdminTimestamp): string {
  const start = new Date(startedAt || Number.NaN);
  if (Number.isNaN(start.getTime())) return 'Measured from the first analytics event.';
  // The metrics count UTC days.
  const day = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: 'UTC' }).format(
    start,
  );
  return `Measured from the first analytics event on ${day}.`;
}

function renderLifetimeMetrics(lifetime: AdminLifetimeMetrics | null | undefined): void {
  if (lifetimeSinceEl) lifetimeSinceEl.textContent = lifetimeSinceText(lifetime?.startedAt ?? null);
  if (!lifetimeMetricsEl || !lifetimeChartEl) return;
  if (!lifetime || !Array.isArray(lifetime.points) || lifetime.points.length === 0) {
    lifetimeMetricsEl.replaceChildren();
    const unavailable = document.createElement('p');
    unavailable.className = 'admin-metric-unavailable';
    unavailable.textContent = 'Cumulative metrics are temporarily unavailable.';
    lifetimeChartEl.replaceChildren(unavailable);
    lifetimeChartEl.removeAttribute('role');
    lifetimeChartEl.removeAttribute('aria-label');
    return;
  }

  const totalRooms = Math.max(0, Number(lifetime.totals?.roomsOpened) || 0);
  const totalGuests = Math.max(0, Number(lifetime.totals?.guestJoins) || 0);
  const totals: readonly (readonly [string, number, string])[] = [
    ['Cumulative rooms opened', totalRooms, 'Fresh Standard rooms; PRO and reconnects excluded'],
    [
      'Cumulative guest joins',
      totalGuests,
      'Successful Standard-room guest connections; repeats included',
    ],
  ];
  lifetimeMetricsEl.replaceChildren(
    ...totals.map(([label, value, description]) => {
      const item = document.createElement('article');
      item.className = 'lifetime-metric';
      const labelEl = document.createElement('span');
      labelEl.textContent = label;
      const valueEl = document.createElement('strong');
      valueEl.textContent = formatter.format(value);
      const descriptionEl = document.createElement('small');
      descriptionEl.textContent = description;
      item.append(labelEl, valueEl, descriptionEl);
      return item;
    }),
  );

  const points = lifetime.points.filter(
    (point) =>
      Number.isFinite(Date.parse(point.start)) &&
      Number.isFinite(point.roomsOpened) &&
      Number.isFinite(point.guestJoins),
  );
  if (points.length === 0) {
    const unavailable = document.createElement('p');
    unavailable.className = 'admin-metric-unavailable';
    unavailable.textContent = 'Cumulative chart data is unavailable.';
    lifetimeChartEl.replaceChildren(unavailable);
    return;
  }
  const maxValue = Math.max(1, ...points.flatMap((point) => [point.roomsOpened, point.guestJoins]));
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.classList.add('lifetime-chart-svg');
  svg.setAttribute('viewBox', '0 0 1000 220');
  svg.setAttribute('preserveAspectRatio', 'none');
  svg.setAttribute('aria-hidden', 'true');
  for (const ratio of [0, 0.25, 0.5, 0.75, 1]) {
    appendSvgElement(svg, 'line', {
      class: 'lifetime-grid-line',
      x1: '0',
      x2: '1000',
      y1: String(220 * ratio),
      y2: String(220 * ratio),
    });
  }
  appendSvgElement(svg, 'path', {
    class: 'lifetime-line is-rooms',
    d: lifetimeLinePath(points, (point) => point.roomsOpened, maxValue),
  });
  appendSvgElement(svg, 'path', {
    class: 'lifetime-line is-guests',
    d: lifetimeLinePath(points, (point) => point.guestJoins, maxValue),
  });

  const axis = document.createElement('div');
  axis.className = 'lifetime-chart-axis';
  const sampleIndexes = [...new Set([0, Math.floor((points.length - 1) / 2), points.length - 1])];
  for (const index of sampleIndexes) {
    const label = document.createElement('span');
    label.textContent = dayLabel(points[index]?.start || '');
    axis.appendChild(label);
  }
  lifetimeChartEl.setAttribute('role', 'img');
  lifetimeChartEl.setAttribute(
    'aria-label',
    `Cumulative usage: ${formatCount(totalRooms, 'Standard room')} opened and ${formatCount(totalGuests, 'successful Standard-room guest join')}, repeat connections included.`,
  );
  lifetimeChartEl.replaceChildren(svg, axis);
}

function renderCards(cards: readonly AdminMetricCard[]): void {
  if (!cardsEl) return;
  cardsEl.replaceChildren(
    ...cards.map((card) => {
      const article = document.createElement('article');
      article.className = 'metric-card';
      const value =
        typeof card.value === 'number' ? formatter.format(card.value) : String(card.value);
      article.innerHTML = `
        <span>${card.label}</span>
        <strong>${value}</strong>
        <small>${formatDelta(card.delta)}</small>
      `;
      return article;
    }),
  );
}

function hourLabel(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

// The Worker cuts the days at midnight UTC.
function dayLabel(iso: string): string {
  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(iso));
}

function compactDayLabel(iso: string): string {
  const date = new Date(iso);
  return `${date.getUTCMonth() + 1}/${date.getUTCDate()}`;
}

function renderHourlyChart(hourly: readonly AdminMetricBucket[]): void {
  if (!hourlyEl) return;
  const max = Math.max(
    1,
    ...hourly.map((bucket) => (bucket.events.room_opened || 0) + (bucket.events.guest_joined || 0)),
  );
  hourlyEl.replaceChildren(
    ...hourly.map((bucket) => {
      const rooms = bucket.events.room_opened || 0;
      const guests = bucket.events.guest_joined || 0;
      const total = rooms + guests;
      const row = document.createElement('div');
      row.className = 'chart-row';
      row.innerHTML = `
        <span class="chart-label">${hourLabel(bucket.start)}</span>
        <span class="chart-track">
          <span class="bar rooms" style="width:${(rooms / max) * 100}%"></span>
          <span class="bar guests" style="width:${(guests / max) * 100}%"></span>
        </span>
        <span class="chart-value">${formatter.format(total)}</span>
      `;
      return row;
    }),
  );
}

function renderDailyList(daily: readonly AdminMetricBucket[]): void {
  if (!dailyEl) return;
  const max = Math.max(
    1,
    ...daily.map((bucket) => (bucket.events.room_opened || 0) + (bucket.events.guest_joined || 0)),
  );
  dailyEl.replaceChildren(
    ...daily.map((bucket) => {
      const rooms = bucket.events.room_opened || 0;
      const guests = bucket.events.guest_joined || 0;
      const item = document.createElement('article');
      item.className = 'trend-item';
      item.innerHTML = `
        <div>
          <span>${dayLabel(bucket.start)}</span>
          <strong>${formatCount(rooms, 'room')}</strong>
          <small>${formatCount(guests, 'guest join')}</small>
        </div>
        <div class="trend-bar" aria-hidden="true">
          <span style="width:${((rooms + guests) / max) * 100}%"></span>
        </div>
      `;
      return item;
    }),
  );
}

function renderMonthlyChart(daily30: readonly AdminMetricBucket[]): void {
  if (!monthlyEl) return;
  const totals = daily30.map((bucket) => {
    const rooms = bucket.events.room_opened || 0;
    const guests = bucket.events.guest_joined || 0;
    return rooms + guests;
  });
  const max = Math.max(1, ...totals);
  const mid = Math.ceil(max / 2);
  const ticks = max > 1 ? [max, mid, 0] : [1, 0];

  const axis = document.createElement('div');
  axis.className = 'spectrum-axis';
  axis.setAttribute('aria-hidden', 'true');
  axis.innerHTML = ticks.map((tick) => `<span>${formatter.format(tick)}</span>`).join('');

  const bars = document.createElement('div');
  bars.className = 'spectrum-bars';
  bars.setAttribute('role', 'list');

  daily30.forEach((bucket, index) => {
    const rooms = bucket.events.room_opened || 0;
    const guests = bucket.events.guest_joined || 0;
    const total = rooms + guests;
    const label = compactDayLabel(bucket.start);
    const parts = `${formatCount(rooms, 'room')}, ${formatCount(guests, 'guest join')}`;
    const bar = document.createElement('div');
    bar.className = 'spectrum-bar';
    bar.setAttribute('role', 'listitem');
    bar.setAttribute('aria-label', `${label}: ${formatter.format(total)} total activity, ${parts}`);
    bar.dataset.day = `${label}: ${parts}`;
    bar.innerHTML = `
      <span class="spectrum-column" style="height:${Math.max(3, (total / max) * 100)}%">
        <span class="spectrum-fill rooms" style="height:${total ? (rooms / total) * 100 : 0}%"></span>
        <span class="spectrum-fill guests" style="height:${total ? (guests / total) * 100 : 0}%"></span>
      </span>
      <span class="spectrum-date">${index % 5 === 0 || index === daily30.length - 1 ? label : ''}</span>
    `;
    bars.appendChild(bar);
  });

  monthlyEl.replaceChildren(axis, bars);
  if (monthlyDayEl) monthlyDayEl.textContent = monthlyDayHint;
}

// A mouse over a column or a tap on it.
monthlyEl?.addEventListener('pointerover', (event) => {
  const bar =
    event.target instanceof Element ? event.target.closest<HTMLElement>('.spectrum-bar') : null;
  if (bar && monthlyDayEl) monthlyDayEl.textContent = bar.dataset.day ?? '';
});

function renderSignals(summary: AdminMetricsSummary): void {
  if (!signalEl) return;
  const last24 = summary.last24 || {};
  const signals: readonly (readonly [string, number])[] = [
    ['Host missing', last24.guest_host_unavailable || 0],
    ['Password prompts', last24.guest_auth_pending || 0],
    ['Password failures', last24.guest_auth_failed || 0],
    ['Password timeouts', last24.guest_auth_timeout || 0],
    ['Password lockouts', last24.guest_auth_rate_limited || 0],
    ['Host reconnects', last24.host_reconnected || 0],
  ];
  signalEl.replaceChildren(
    ...signals.map(([label, value]) => {
      const item = document.createElement('div');
      item.className = 'signal-item';
      item.innerHTML = `<span>${label}</span><strong>${formatter.format(value)}</strong>`;
      return item;
    }),
  );
}

async function loadMetrics(
  options: { readonly updateTimestamp?: boolean } = {},
): Promise<AdminApiPayload> {
  const load = beginLatestAdminLoad('metrics');
  metricsMaintenanceNotice()?.remove();
  setAdminLine(updatedAtEl, 'Refreshing...');
  try {
    const metrics = await fetchJson('/api/admin/metrics', {
      signal: load.controller.signal,
    });
    throwIfAdminLoadStale(load);
    showDashboard();
    renderAccountMetrics(metrics.accounts);
    renderCards(metrics.cards || []);
    renderHourlyChart(metrics.summary?.hourly || []);
    renderDailyList(metrics.summary?.daily || []);
    renderMonthlyChart(metrics.summary?.daily30 || []);
    renderSignals(metrics.summary || {});
    renderLifetimeMetrics(metrics.lifetime);
    recordAdminTabUpdate('operations', metrics.generatedAt, options.updateTimestamp !== false);
    return metrics;
  } finally {
    finishLatestAdminLoad(load);
  }
}

function renderArticleRow(article: AdminArticle): HTMLElement {
  const item = document.createElement('article');
  item.className = 'article-item';
  item.classList.toggle('is-hidden', Boolean(article.hidden));

  const body = document.createElement('div');
  body.className = 'article-body';

  const title = document.createElement('strong');
  title.textContent = article.title || article.slug || '';

  const meta = document.createElement('span');
  const parts = [formatArticleDate(article.pubDate), article.slug, article.source].filter(Boolean);
  meta.textContent = parts.join(' · ');

  body.append(title, meta);

  const actions = document.createElement('div');
  actions.className = 'article-actions';

  // A hidden article's address answers 404 for everyone, the admin included.
  if (!article.hidden) {
    const open = document.createElement('a');
    open.href = article.href || `/blog/${article.slug}`;
    open.target = '_blank';
    open.rel = 'noopener noreferrer';
    open.textContent = 'Open';
    actions.append(open);
  }

  const toggle = document.createElement('button');
  toggle.type = 'button';
  toggle.className = 'article-toggle';
  toggle.textContent = article.hidden ? 'Restore' : 'Hide';
  addAsyncAdminEventListener(toggle, 'click', async () => {
    toggle.disabled = true;
    toggle.textContent = article.hidden ? 'Restoring...' : 'Hiding...';
    try {
      await fetchJson('/api/admin/articles/visibility', {
        method: 'POST',
        body: JSON.stringify({ slug: article.slug, hidden: !article.hidden }),
      });
      if (await didAdminReloadFail(loadArticles())) {
        articlesLoaded = false;
        setAdminLine(
          articleStatusEl,
          `Article ${article.hidden ? 'restored' : 'hidden'}. The article list could not be refreshed; press Refresh to check it.`,
        );
      }
    } catch (error) {
      showAdminLineError(articleStatusEl, error, 'Article update failed.');
    } finally {
      toggle.disabled = false;
      toggle.textContent = article.hidden ? 'Restore' : 'Hide';
    }
  });

  actions.append(toggle);
  item.append(body, actions);
  return item;
}

function renderArticles(payload: AdminApiPayload): void {
  const articles = payload.articles || [];
  const visibleCount = articles.filter((article) => !article.hidden).length;
  const hiddenCount = articles.length - visibleCount;
  // The server reads the feed for every load and falls back to its backup copy.
  const feedFailed = payload.source === 'backup';
  if (articleStatusEl) {
    const parts = [
      `${formatter.format(visibleCount)} visible`,
      `${formatter.format(hiddenCount)} hidden`,
    ];
    if (feedFailed) parts.push('The blog feed could not be loaded, so this is the backup copy.');
    const nothingToShow = feedFailed && !articles.length;
    setAdminLine(
      articleStatusEl,
      nothingToShow ? 'The blog feed could not be loaded.' : parts.join(' · '),
      nothingToShow,
    );
  }
  if (!articleListEl) return;
  if (!articles.length) {
    const empty = document.createElement('p');
    empty.className = 'article-empty';
    empty.textContent = feedFailed ? 'There is no backup copy to show.' : 'No articles found.';
    articleListEl.replaceChildren(empty);
    return;
  }
  articleListEl.replaceChildren(...articles.map(renderArticleRow));
}

async function loadArticles(
  options: { readonly updateTimestamp?: boolean } = {},
): Promise<AdminApiPayload> {
  const load = beginLatestAdminLoad('articles');
  setAdminLine(articleStatusEl, 'Refreshing...');
  try {
    const payload = await fetchJson('/api/admin/articles', {
      signal: load.controller.signal,
    });
    throwIfAdminLoadStale(load);
    renderArticles(payload);
    articlesLoaded = true;
    recordAdminTabUpdate('articles', payload.generatedAt, options.updateTimestamp !== false);
    return payload;
  } catch (error) {
    showAdminLineError(articleStatusEl, error, 'Articles refresh failed.');
    throw error;
  } finally {
    finishLatestAdminLoad(load);
  }
}

function validAdminTranslation(value: unknown): value is AdminTranslationSuggestion {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const item = value as Record<string, unknown>;
  return (
    [
      'id',
      'locale',
      'surface',
      'key',
      'sourceEn',
      'sourceKo',
      'current',
      'proposed',
      'reason',
      'author',
    ].every((key) => typeof item[key] === 'string') &&
    ['pending', 'approved', 'rejected', 'withdrawn'].includes(String(item.status)) &&
    ['revision', 'votes', 'createdAt'].every(
      (key) => Number.isSafeInteger(item[key]) && Number(item[key]) >= 0,
    ) &&
    typeof item.outdated === 'boolean' &&
    typeof item.applied === 'boolean'
  );
}

function reportTranslationAdminError(error: unknown): void {
  if (isAdminRequestFailure(error) && error.code === 'ADMIN_REQUEST_CANCELLED') return;
  if (translationStatusEl) {
    translationStatusEl.dataset.state = 'error';
    translationStatusEl.textContent = adminErrorMessage(error, 'Translation request failed.');
  }
}

function renderTranslationReview(item: AdminTranslationSuggestion): HTMLElement {
  const row = document.createElement('article');
  row.className = 'translation-review-item';
  const head = document.createElement('div');
  head.className = 'translation-review-card-head';
  const heading = document.createElement('strong');
  heading.textContent = `${item.locale} · ${item.surface} · ${item.key}`;
  const state = document.createElement('span');
  state.className = 'translation-review-state';
  state.dataset.state = item.applied ? 'applied' : item.outdated ? 'outdated' : item.status;
  state.textContent = item.applied ? 'Applied' : item.outdated ? 'References changed' : item.status;
  head.append(heading, state);
  const meta = document.createElement('p');
  meta.className = 'translation-review-meta';
  const author = document.createElement('bdi');
  author.textContent = item.author;
  meta.append(
    `${formatCount(item.votes, 'recommendation')} · `,
    author,
    ` · ${formatAdminDateTime(item.createdAt)}`,
  );
  const comparison = document.createElement('div');
  comparison.className = 'translation-review-comparison';
  for (const [name, content, kind] of [
    ['Current translation', item.current, 'current'],
    ['Suggested translation', item.proposed, 'proposed'],
  ] as const) {
    const field = document.createElement('div');
    field.className = `translation-review-field translation-review-field--${kind}`;
    const label = document.createElement('span');
    label.className = 'translation-review-label';
    label.textContent = name;
    const value = document.createElement('p');
    value.className = `translation-review-${kind}`;
    value.dir = 'auto';
    value.lang = item.locale;
    value.textContent = content;
    field.append(label, value);
    comparison.append(field);
  }
  const references = document.createElement('details');
  references.className = 'translation-review-references';
  const summary = document.createElement('summary');
  summary.textContent = 'References';
  references.append(summary);
  for (const [name, content, lang] of [
    ['Source(English)', item.sourceEn, 'en'],
    ['Reference(Korean)', item.sourceKo, 'ko'],
    ['Contributor note', item.reason, ''],
  ] as const) {
    if (!content) continue;
    const field = document.createElement('div');
    field.className = 'translation-review-reference';
    const label = document.createElement('span');
    label.className = 'translation-review-label';
    label.textContent = name;
    const text = document.createElement('p');
    text.dir = 'auto';
    if (lang) text.lang = lang;
    text.textContent = content;
    field.append(label, text);
    references.append(field);
  }
  const actions = document.createElement('div');
  actions.className = 'translation-review-actions';
  const approveReason: HTMLElement[] = [];
  for (const [status, label] of [
    ['approved', 'Approve'],
    ['rejected', 'Reject'],
    ['pending', 'Reopen'],
  ] as const) {
    if (item.status === status || item.status === 'withdrawn' || item.applied) continue;
    if (status === 'pending' && item.status !== 'rejected') continue;
    const button = document.createElement('button');
    button.type = 'button';
    button.className =
      status === 'approved' ? 'is-primary' : status === 'rejected' ? 'is-danger' : 'is-secondary';
    button.textContent = label;
    button.disabled = status === 'approved' && item.outdated;
    addAsyncAdminEventListener(button, 'click', async () => {
      actions.querySelectorAll('button').forEach((control) => {
        control.disabled = true;
      });
      try {
        const payload = await fetchJson(
          `/api/admin/translations/${encodeURIComponent(item.id)}/review`,
          {
            method: 'POST',
            body: JSON.stringify({ status, expectedRevision: item.revision }),
          },
        );
        showReviewedTranslation(payload.suggestion);
        // An approval can put a competing suggestion back to pending.
        if ((await didAdminReloadFail(loadTranslations())) && translationStatusEl) {
          translationsLoaded = false;
          translationStatusEl.dataset.state = 'ready';
          translationStatusEl.textContent =
            'Review saved. The suggestion list could not be refreshed; press Refresh to check it.';
        }
      } catch (error) {
        // The list is older than the suggestion, so it is read again first.
        if (isAdminRequestFailure(error) && error.status === 409) {
          await didAdminReloadFail(loadTranslations());
        }
        reportTranslationAdminError(error);
      } finally {
        actions.querySelectorAll('button').forEach((control) => {
          control.disabled = item.outdated && control.textContent === 'Approve';
        });
      }
    });
    actions.append(button);
    if (button.disabled) {
      const reason = renderButtonReason(
        button,
        `translation-${item.id}-approve-reason`,
        item.status === 'pending'
          ? 'The source text changed, so this suggestion can only be rejected.'
          : 'The source text changed, so this suggestion cannot be approved.',
      );
      reason.classList.add('translation-review-meta');
      approveReason.push(reason);
    }
  }
  row.append(head, meta, comparison, references, actions, ...approveReason);
  return row;
}

function showTranslations(items: readonly AdminTranslationSuggestion[]): void {
  if (!translationListEl) return;
  const shown = new Map(translationRows.map((entry) => [JSON.stringify(entry.item), entry]));
  translationRows = items.map(
    (item) => shown.get(JSON.stringify(item)) ?? { item, row: renderTranslationReview(item) },
  );
  // Unchanged rows are never detached, so the reading position and opened references stay.
  const rows = new Set<Element>(translationRows.map(({ row }) => row));
  for (const row of Array.from(translationListEl.children)) if (!rows.has(row)) row.remove();
  for (const [index, { row }] of translationRows.entries()) {
    const current = translationListEl.children[index] ?? null;
    if (current !== row) translationListEl.insertBefore(row, current);
  }
}

function showReviewedTranslation(reviewed: unknown): void {
  if (!validAdminTranslation(reviewed)) return;
  const status = new URLSearchParams(translationListFilter).get('status');
  const listed = status === 'all' || status === reviewed.status;
  showTranslations(
    translationRows.flatMap(({ item }) =>
      item.id !== reviewed.id ? [item] : listed ? [reviewed] : [],
    ),
  );
}

async function loadTranslations(append = false): Promise<void> {
  if (!translationListEl) return;
  const load = beginLatestAdminLoad('translations');
  translationsRequested = true;
  const selected = new URLSearchParams({ status: translationStatusFilter?.value || 'pending' });
  if (translationLocaleFilter?.value) selected.set('locale', translationLocaleFilter.value);
  // A cursor continues only the filter it was made for.
  const filter = append ? translationListFilter : selected.toString();
  const wanted = !append && filter === translationListFilter ? translationListLength : 0;
  const items = new Map(append ? translationRows.map(({ item }) => [item.id, item]) : []);
  let cursor = append ? translationNextCursor : null;
  if (translationMoreBtn) translationMoreBtn.disabled = true;
  if (translationStatusEl) {
    translationStatusEl.dataset.state = 'loading';
    translationStatusEl.textContent = 'Loading…';
  }
  try {
    // A reload reads as many pages as the list already had.
    do {
      const query = new URLSearchParams(filter);
      if (cursor) query.set('cursor', cursor);
      const payload = await fetchJson(`/api/admin/translations?${query}`, {
        signal: load.controller.signal,
        maxResponseBytes: 8 * 1024 * 1024,
      });
      throwIfAdminLoadStale(load);
      if (
        !Array.isArray(payload.suggestions) ||
        !payload.suggestions.every(validAdminTranslation) ||
        (payload.nextCursor !== null && typeof payload.nextCursor !== 'string')
      ) {
        throw new Error('Invalid translation response.');
      }
      for (const item of payload.suggestions) items.set(item.id, item);
      cursor = payload.nextCursor;
    } while (cursor && items.size < wanted);
    showTranslations(Array.from(items.values()));
    translationListFilter = filter;
    translationListLength = translationRows.length;
    translationNextCursor = cursor;
    translationsLoaded = true;
    if (!append) recordAdminTabUpdate('translations', Date.now(), false);
    if (translationMoreBtn) translationMoreBtn.hidden = !translationNextCursor;
    if (translationStatusEl) {
      translationStatusEl.dataset.state = translationListEl.childElementCount ? 'ready' : 'empty';
      translationStatusEl.textContent = translationListEl.childElementCount
        ? `${translationListEl.childElementCount} ${translationListEl.childElementCount === 1 ? 'suggestion' : 'suggestions'} · most recommended first`
        : 'No suggestions.';
    }
  } finally {
    if (isLatestAdminLoad(load) && translationMoreBtn) translationMoreBtn.disabled = false;
    finishLatestAdminLoad(load);
  }
}

async function exportApprovedTranslations(): Promise<void> {
  if (!translationExportBtn || translationExportBtn.disabled) return;
  translationExportBtn.disabled = true;
  const copy = document.querySelector<HTMLTextAreaElement>('[data-translation-export-json]');
  const details = document.querySelector<HTMLDetailsElement>('[data-translation-export-copy]');
  if (copy) copy.value = '';
  if (details) details.hidden = true;
  try {
    const payload = await fetchJson('/api/admin/translations/export', {
      maxResponseBytes: 8 * 1024 * 1024,
    });
    if (
      payload.version !== 1 ||
      payload.kind !== 'musixquare-approved-translations' ||
      !Array.isArray(payload.drafts)
    ) {
      throw new Error('Invalid approved translation export.');
    }
    // Preserve the API/tool byte limit even for an export near its 8 MiB bound.
    const data = JSON.stringify(payload);
    if (copy) copy.value = data;
    if (details) details.hidden = false;
    const url = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
    try {
      const link = document.createElement('a');
      link.href = url;
      link.download = 'MUSIXQUARE-approved-translations.json';
      link.click();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
    if (translationStatusEl) {
      translationStatusEl.dataset.state = 'ready';
      translationStatusEl.textContent = `${formatCount(payload.drafts.length, 'approved suggestion')} exported. Review and apply the file in the repository before release.`;
    }
  } catch (error) {
    reportTranslationAdminError(error);
  } finally {
    translationExportBtn.disabled = false;
  }
}

function clearAnnouncementExpiryTimer(): void {
  if (announcementExpiryTimer !== null) {
    window.clearTimeout(announcementExpiryTimer);
    announcementExpiryTimer = null;
  }
}

// The server decides whether a notice is live. This moves its expiry to the
// clock of this computer, which can be wrong, so that the timers of a page that
// stays open wait for the time the server has left.
function announcementExpiryOnThisClock(
  payload: AdminApiPayload,
  announcement: AdminAnnouncement,
): number | null {
  if (!announcement.expiresAt) return null;
  const expiryMs = new Date(announcement.expiresAt).getTime();
  if (!Number.isFinite(expiryMs)) return null;
  const serverNowMs = payload.generatedAt ? new Date(payload.generatedAt).getTime() : Number.NaN;
  return Number.isFinite(serverNowMs) ? expiryMs - serverNowMs + Date.now() : expiryMs;
}

// "expires" for a time ahead, "expired" for one that had passed when it was read.
function formatNoticeExpiry(payload: AdminApiPayload, notice: AdminAnnouncement): string {
  const expiryMs = announcementExpiryOnThisClock(payload, notice);
  return formatExpiry(notice, expiryMs !== null && expiryMs <= Date.now());
}

function formatExpiry(notice: AdminAnnouncement, past: boolean): string {
  return `${past ? 'expired' : 'expires'} ${formatAdminDateTime(notice.expiresAt)}`;
}

function setAnnouncementActiveIndicator(
  active: unknown,
  expiryMs: number | null = null,
  onExpire?: () => void,
): void {
  clearAnnouncementExpiryTimer();
  const isActive = Boolean(active);
  announcementLive = isActive;
  announcementTabEl?.classList.toggle('has-active-announcement', isActive);
  if (announcementTabEl) {
    announcementTabEl.setAttribute(
      'aria-label',
      isActive ? 'Announcements, active announcement' : 'Announcements',
    );
  }
  if (!isActive || expiryMs === null) return;

  const scheduleExpiryCheck = () => {
    const remainingMs = expiryMs - Date.now();
    if (remainingMs <= 0) {
      setAnnouncementActiveIndicator(false);
      onExpire?.();
      return;
    }
    announcementExpiryTimer = window.setTimeout(
      scheduleExpiryCheck,
      Math.min(remainingMs + 50, 2_147_000_000),
    );
  };
  scheduleExpiryCheck();
}

function isAnnouncementActiveForAdmin(
  payload: AdminApiPayload,
  announcement: AdminAnnouncement,
): boolean {
  if (!announcement?.enabled || !announcement?.message) return false;
  if (typeof payload.active === 'boolean') return payload.active;
  const expiryMs = announcementExpiryOnThisClock(payload, announcement);
  return expiryMs === null || expiryMs > Date.now();
}

function renderAnnouncementStatus(
  payload: AdminApiPayload,
  announcement: AdminAnnouncement,
  active: boolean,
): void {
  const statusParts: string[] = [];
  if (announcement.enabled && !active) {
    statusParts.push(`Expired ${formatAdminDateTime(announcement.expiresAt)}`.trim());
  } else {
    statusParts.push(active ? 'Active' : 'Disabled');
    if (announcement.expiresAt) {
      statusParts.push(
        active ? formatExpiry(announcement, false) : formatNoticeExpiry(payload, announcement),
      );
    }
  }
  if (announcement.updatedAt)
    statusParts.push(`updated ${formatAdminDateTime(announcement.updatedAt)}`);
  setAdminLine(announcementStatusEl, statusParts.join(' - '));
}

function announcementDraftSignature(): string {
  return JSON.stringify([
    announcementMessageEl?.value || '',
    Boolean(announcementEnabledEl?.checked),
    announcementExpiresEl?.value || '',
  ]);
}

function isAnnouncementDraftUnsaved(): boolean {
  return (
    announcementDraftBaseline !== null && announcementDraftSignature() !== announcementDraftBaseline
  );
}

/** Without an event, the clear button (clearable-editors.ts) misses a value that is written. */
function writeFieldText(field: HTMLInputElement | HTMLTextAreaElement | null, value: string): void {
  if (!field) return;
  field.value = value;
  field.dispatchEvent(new Event('change', { bubbles: true }));
}

function renderAnnouncement(payload: AdminApiPayload, preserveDraft = false): void {
  const announcement = payload.announcement || {};
  const message = announcement.message || '';
  const active = isAnnouncementActiveForAdmin(payload, announcement);
  announcementStoredMessage = message;
  renderAnnouncementStatus(payload, announcement, active);
  const renderedStatus = announcementStatusEl?.textContent;
  setAnnouncementActiveIndicator(
    active,
    announcementExpiryOnThisClock(payload, announcement),
    () => {
      // Only the persisted status expires; leave the administrator's draft intact.
      // A pending save or error owns its own feedback until the next response.
      if (announcementStatusEl?.textContent === renderedStatus)
        renderAnnouncementStatus(payload, announcement, false);
    },
  );
  if (!preserveDraft) {
    writeFieldText(announcementMessageEl, message);
    if (announcementEnabledEl) announcementEnabledEl.checked = Boolean(announcement.enabled);
    announcementPersistedExpiresValue = toDatetimeLocalValue(announcement.expiresAt);
    announcementPersistedExpiresAt =
      announcementPersistedExpiresValue && announcement.expiresAt
        ? new Date(announcement.expiresAt).toISOString()
        : null;
    writeFieldText(announcementExpiresEl, announcementPersistedExpiresValue);
    announcementDraftBaseline = announcementDraftSignature();
  }

  if (!announcementPreviewEl) return;
  if (!message) {
    announcementPreviewEl.hidden = true;
    announcementPreviewEl.textContent = '';
    return;
  }
  announcementPreviewEl.hidden = false;
  announcementPreviewEl.innerHTML = `
    <span>Notice · MUSIXQUARE</span>
    <p></p>
  `;
  const previewMessage = announcementPreviewEl.querySelector<HTMLElement>('p');
  if (previewMessage) previewMessage.textContent = message;
}

function renderAnnouncementHistory(payload: AdminApiPayload): void {
  const history = Array.isArray(payload.history) ? payload.history : [];
  if (announcementHistoryStatusEl) {
    announcementHistoryStatusEl.textContent = history.length
      ? formatCount(history.length, 'record')
      : 'No records';
  }
  if (!announcementHistoryListEl) return;
  if (!history.length) {
    const empty = document.createElement('p');
    empty.className = 'announcement-history-empty';
    empty.textContent = 'No announcement history yet.';
    announcementHistoryListEl.replaceChildren(empty);
    return;
  }

  announcementHistoryListEl.replaceChildren(
    ...history.map((entry) => {
      const item = document.createElement('article');
      const action = String(entry.action || 'updated');
      item.className = `announcement-history-item action-${action}`;

      const meta = document.createElement('div');
      meta.className = 'announcement-history-meta';

      const actionEl = document.createElement('strong');
      actionEl.textContent = formatAnnouncementAction(action);
      meta.appendChild(actionEl);

      const timeEl = document.createElement('span');
      timeEl.textContent = formatAdminDateTime(entry.updatedAt);
      meta.appendChild(timeEl);

      if (entry.expiresAt) {
        const expiresEl = document.createElement('small');
        expiresEl.textContent = formatNoticeExpiry(payload, entry);
        meta.appendChild(expiresEl);
      }

      const body = document.createElement('p');
      body.textContent = entry.message || 'No message';

      item.append(meta, body);
      return item;
    }),
  );
}

function setAnnouncementMutationBusy(busy: boolean): void {
  announcementMutationBusy = busy;
  const controls = new Set([
    announcementMessageEl,
    announcementEnabledEl,
    announcementExpiresEl,
    announcementClearBtn,
    ...(announcementForm?.querySelectorAll<HTMLElement>('button, input, textarea') || []),
  ]);
  for (const control of controls) {
    if (control && 'disabled' in control && typeof control.disabled === 'boolean') {
      control.disabled = busy;
    }
  }
}

async function loadAnnouncement(
  options: { readonly updateTimestamp?: boolean; readonly replaceDraft?: boolean } = {},
): Promise<AdminApiPayload | null> {
  if (announcementMutationBusy) return null;
  const initialDraft = announcementDraftSignature();
  // Keep the pre-read form as the baseline even if the first request fails.
  // A later incidental retry must not treat the preserved draft as clean.
  announcementDraftBaseline ??= initialDraft;
  const keepDraft = !options.replaceDraft && isAnnouncementDraftUnsaved();
  // After a new login the current notice is read once around a kept draft.
  if (keepDraft && (announcementLoaded || currentAnnouncementRevision === null)) return null;
  const load = beginLatestAdminLoad('announcement');
  setAdminLine(announcementStatusEl, 'Refreshing...');
  try {
    const payload = await fetchJson('/api/admin/announcement', {
      signal: load.controller.signal,
    });
    throwIfAdminLoadStale(load);
    if (
      typeof payload.revision !== 'number' ||
      !Number.isSafeInteger(payload.revision) ||
      payload.revision < 0
    ) {
      throw adminRequestError(
        'ADMIN_RESPONSE_INVALID',
        'The server returned an invalid announcement revision.',
      );
    }
    const preserveDraft = keepDraft || announcementDraftSignature() !== initialDraft;
    // A draft based on an older revision must still conflict if another session
    // changed the notice; an incidental read cannot advance its write fence.
    // An initial draft has no observed base at all: keep it unsaveable until
    // an explicit refresh renders the current notice and establishes its base.
    if (!preserveDraft) currentAnnouncementRevision = payload.revision;
    if (!preserveDraft) pendingAnnouncementMutation = null;
    renderAnnouncement(payload, preserveDraft);
    renderAnnouncementHistory(payload);
    announcementLoaded = true;
    recordAdminTabUpdate('announcements', payload.generatedAt, options.updateTimestamp !== false);
    return payload;
  } catch (error) {
    showAdminLineError(announcementStatusEl, error, 'Announcement refresh failed.');
    throw error;
  } finally {
    finishLatestAdminLoad(load);
  }
}

// Removing a notice asks once when people can see it or a draft would be lost.
function confirmNoticeRemoval(question: string, live: boolean, unsaved: boolean): boolean {
  const effects = [
    ...(live ? ['It will no longer be shown to anyone.'] : []),
    ...(unsaved ? ['Your unsaved changes will be discarded.'] : []),
  ];
  return effects.length === 0 || window.confirm(`${question}\n\n${effects.join(' ')}`);
}

async function saveAnnouncement({ clear = false }: { readonly clear?: boolean } = {}): Promise<
  void | null
> {
  if (announcementMutationBusy) return null;
  const message = clear ? '' : String(announcementMessageEl?.value || '').trim();
  const enabled = clear ? false : Boolean(announcementEnabledEl?.checked);
  const expiresValue = clear ? '' : String(announcementExpiresEl?.value || '').trim();
  if (
    currentAnnouncementRevision === null ||
    !Number.isSafeInteger(currentAnnouncementRevision) ||
    currentAnnouncementRevision < 0
  ) {
    throw adminRequestError(
      'ADMIN_ANNOUNCEMENT_STATE_UNAVAILABLE',
      'Refresh the announcement before saving.',
    );
  }
  if (!message && !clear) throw new Error('Write a message to save, or use Clear.');
  // A save without an answer may still have published one.
  if (clear && !announcementStoredMessage && !pendingAnnouncementMutation) {
    throw new Error('There is no announcement to clear.');
  }
  if (
    clear &&
    !confirmNoticeRemoval('Clear the announcement?', announcementLive, isAnnouncementDraftUnsaved())
  ) {
    return null;
  }
  const expiresAt =
    !clear && expiresValue === announcementPersistedExpiresValue
      ? announcementPersistedExpiresAt
      : parseAnnouncementExpiresValue(expiresValue);
  const signature = JSON.stringify({
    message,
    enabled,
    expiresAt,
    expectedRevision: currentAnnouncementRevision,
  });
  if (
    enabled &&
    message &&
    expiresAt &&
    new Date(expiresAt).getTime() <= Date.now() &&
    pendingAnnouncementMutation?.signature !== signature
  ) {
    throw new Error('Expires must be in the future.');
  }
  if (pendingAnnouncementMutation?.signature !== signature) {
    pendingAnnouncementMutation = { signature, requestId: createAdminRequestId() };
  }
  const mutation = pendingAnnouncementMutation;
  if (!mutation) throw adminRequestError('ADMIN_RESPONSE_INVALID', 'Mutation state unavailable.');
  const expectedRevision = currentAnnouncementRevision;
  adminLatestLoads.get('announcement')?.abort();
  setAnnouncementMutationBusy(true);
  setAdminLine(announcementStatusEl, clear ? 'Clearing...' : 'Saving...');
  try {
    const payload = await fetchJson('/api/admin/announcement', {
      method: 'POST',
      body: JSON.stringify({
        message,
        enabled,
        expiresAt,
        expectedRevision,
        requestId: mutation.requestId,
      }),
    });
    if (
      typeof payload.revision !== 'number' ||
      !Number.isSafeInteger(payload.revision) ||
      payload.revision < 1
    ) {
      throw adminRequestError(
        'ADMIN_RESPONSE_INVALID',
        'The server returned an invalid announcement revision.',
      );
    }
    currentAnnouncementRevision = payload.revision;
    if (pendingAnnouncementMutation === mutation) pendingAnnouncementMutation = null;
    renderAnnouncement(payload);
    renderAnnouncementHistory(payload);
    announcementLoaded = true;
    recordAdminTabUpdate('announcements', Date.now(), true);
  } catch (error) {
    const failure = isAdminRequestFailure(error) ? error : null;
    const conflictRevision = failure?.payload?.revision;
    if (
      error instanceof Error &&
      error.message === 'ADMIN_ANNOUNCEMENT_CONFLICT' &&
      typeof conflictRevision === 'number' &&
      Number.isSafeInteger(conflictRevision) &&
      conflictRevision >= expectedRevision &&
      failure?.payload
    ) {
      currentAnnouncementRevision = conflictRevision;
      renderAnnouncement(failure.payload);
      renderAnnouncementHistory(failure.payload);
      if (pendingAnnouncementMutation === mutation) pendingAnnouncementMutation = null;
    } else if (
      (!(error instanceof Error) || error.message !== 'ADMIN_ANNOUNCEMENT_CONTROL_UNAVAILABLE') &&
      failure?.code !== 'ADMIN_MUTATION_OUTCOME_UNKNOWN'
    ) {
      if (pendingAnnouncementMutation === mutation) pendingAnnouncementMutation = null;
    }
    throw error;
  } finally {
    setAnnouncementMutationBusy(false);
  }
}

// Status page note: one plain-text line on musixquare.com/status, stored in
// its own service-control object and edited from the Maintenance view, the
// only view that keeps working during maintenance. It follows the announcement
// editor: a revision fence, a replay key and a draft baseline.
function canonicalStatusNoteDraft(value: unknown): string {
  // The collapse canonicalStatusNoteMessage applies on the server
  // (cloudflare/status-note-text.ts, pinned by status-note-text.test.ts), so a
  // retried change carries the stored text and replays.
  return String(value ?? '')
    .replace(/\s+/gu, ' ')
    .trim();
}

function statusNoteDraftSignature(): string {
  return JSON.stringify([statusNoteMessageEl?.value || '', statusNoteExpiresEl?.value || '']);
}

function isStatusNoteDraftUnsaved(): boolean {
  return statusNoteDraftBaseline !== null && statusNoteDraftSignature() !== statusNoteDraftBaseline;
}

function isMaintenanceViewVisible(): boolean {
  return document.querySelector<HTMLElement>('[data-admin-view="maintenance"]')?.hidden === false;
}

function setStatusNoteStatus(text: string): void {
  if (statusNoteStatusEl) statusNoteStatusEl.textContent = text;
}

function showStatusNoteState(text: string): void {
  statusNoteStateText = text;
  setStatusNoteStatus(text);
}

function setStatusNoteError(message: string): void {
  if (!statusNoteErrorEl) return;
  statusNoteErrorEl.textContent = message;
  statusNoteErrorEl.hidden = !message;
}

function clearStatusNoteExpiryTimer(): void {
  if (statusNoteExpiryTimer !== null) {
    window.clearTimeout(statusNoteExpiryTimer);
    statusNoteExpiryTimer = null;
  }
}

function scheduleStatusNoteExpiry(expiryMs: number | null, onExpire: () => void): void {
  clearStatusNoteExpiryTimer();
  if (expiryMs === null) return;
  const check = () => {
    const remainingMs = expiryMs - Date.now();
    if (remainingMs > 0) {
      statusNoteExpiryTimer = window.setTimeout(check, Math.min(remainingMs + 50, 2_147_000_000));
      return;
    }
    statusNoteExpiryTimer = null;
    onExpire();
  };
  check();
}

function statusNoteStateLabel(note: AdminAnnouncement, active: boolean): string {
  // An enabled note stops being shown only when it expires.
  const until = note.message && note.expiresAt ? formatAdminDateTime(note.expiresAt) : '';
  const parts =
    until && !active && note.enabled
      ? [`Expired ${until}`]
      : [active ? 'Shown on the status page' : note.message ? 'Not shown' : 'No note'];
  if (until && (active || !note.enabled)) parts.push(`expires ${until}`);
  if (note.updatedAt) parts.push(`updated ${formatAdminDateTime(note.updatedAt)}`);
  return parts.join(' - ');
}

function renderStatusNotePreview(message: string): void {
  if (!statusNotePreviewEl) return;
  if (!message) {
    statusNotePreviewEl.hidden = true;
    statusNotePreviewEl.replaceChildren();
    return;
  }
  // Text nodes only: the note is operator text, never markup.
  const source = document.createElement('span');
  source.textContent = 'musixquare.com/status';
  const text = document.createElement('p');
  text.textContent = message;
  statusNotePreviewEl.replaceChildren(source, text);
  statusNotePreviewEl.hidden = false;
}

function renderStatusNoteHistory(payload: AdminApiPayload): void {
  const history = Array.isArray(payload.history) ? payload.history : [];
  if (statusNoteHistoryStatusEl) {
    statusNoteHistoryStatusEl.textContent = history.length
      ? `${formatter.format(history.length)} ${history.length === 1 ? 'record' : 'records'}`
      : 'No records';
  }
  if (!statusNoteHistoryListEl) return;
  if (!history.length) {
    const empty = document.createElement('p');
    empty.className = 'announcement-history-empty';
    empty.textContent = 'No status page notes yet.';
    statusNoteHistoryListEl.replaceChildren(empty);
    return;
  }
  statusNoteHistoryListEl.replaceChildren(
    ...history.map((entry) => {
      const action =
        entry.action === 'published' || entry.action === 'cleared' ? entry.action : 'updated';
      const item = document.createElement('article');
      item.className = `announcement-history-item action-${action}`;
      const meta = document.createElement('div');
      meta.className = 'announcement-history-meta';
      const actionEl = document.createElement('strong');
      actionEl.textContent = action === 'cleared' ? 'Removed' : formatAnnouncementAction(action);
      const timeEl = document.createElement('span');
      timeEl.textContent = formatAdminDateTime(entry.updatedAt);
      meta.append(actionEl, timeEl);
      if (entry.expiresAt) {
        const expiresEl = document.createElement('small');
        expiresEl.textContent = formatNoticeExpiry(payload, entry);
        meta.append(expiresEl);
      }
      const body = document.createElement('p');
      body.textContent = entry.message || 'No message';
      item.append(meta, body);
      return item;
    }),
  );
}

function renderStatusNote(payload: AdminApiPayload, preserveDraft = false): void {
  const note = payload.note || {};
  const message = typeof note.message === 'string' ? note.message : '';
  const active = isAnnouncementActiveForAdmin(payload, note);
  statusNoteStoredMessage = message;
  statusNoteLive = active;
  showStatusNoteState(statusNoteStateLabel(note, active));
  renderStatusNotePreview(active ? message : '');
  if (active) {
    scheduleStatusNoteExpiry(announcementExpiryOnThisClock(payload, note), () => {
      // Only the stored note expires: a running change keeps its own feedback.
      statusNoteLive = false;
      const expired = statusNoteStateLabel(note, false);
      if (statusNoteStatusEl?.textContent === statusNoteStateText) setStatusNoteStatus(expired);
      statusNoteStateText = expired;
      renderStatusNotePreview('');
    });
  } else {
    clearStatusNoteExpiryTimer();
  }
  if (!preserveDraft) {
    writeFieldText(statusNoteMessageEl, message);
    statusNotePersistedExpiresValue = toDatetimeLocalValue(note.expiresAt);
    statusNotePersistedExpiresAt =
      statusNotePersistedExpiresValue && note.expiresAt
        ? new Date(note.expiresAt).toISOString()
        : null;
    writeFieldText(statusNoteExpiresEl, statusNotePersistedExpiresValue);
    statusNoteDraftBaseline = statusNoteDraftSignature();
  }
  renderStatusNoteHistory(payload);
}

function setStatusNoteMutationBusy(busy: boolean): void {
  statusNoteMutationBusy = busy;
  for (const control of [
    statusNoteMessageEl,
    statusNoteExpiresEl,
    statusNotePublishBtn,
    statusNoteClearBtn,
  ]) {
    if (control) control.disabled = busy;
  }
  if (busy) statusNoteForm?.setAttribute('aria-busy', 'true');
  else statusNoteForm?.removeAttribute('aria-busy');
}

function resetStatusNote(keepDraft: boolean): void {
  statusNoteLoaded = false;
  if (!keepDraft) {
    currentStatusNoteRevision = null;
    statusNoteDraftBaseline = null;
    statusNotePersistedExpiresAt = null;
    statusNotePersistedExpiresValue = '';
    statusNoteStoredMessage = '';
    pendingStatusNoteMutation = null;
    if (statusNoteMessageEl) statusNoteMessageEl.value = '';
    if (statusNoteExpiresEl) statusNoteExpiresEl.value = '';
  }
  statusNoteLive = false;
  clearStatusNoteExpiryTimer();
  setStatusNoteMutationBusy(false);
  showStatusNoteState('');
  setStatusNoteError('');
  renderStatusNotePreview('');
  statusNoteHistoryListEl?.replaceChildren();
  if (statusNoteHistoryStatusEl) statusNoteHistoryStatusEl.textContent = '';
}

function statusNoteRevision(payload: AdminApiPayload, minimum: number): number {
  const { revision } = payload;
  if (typeof revision !== 'number' || !Number.isSafeInteger(revision) || revision < minimum) {
    throw adminRequestError(
      'ADMIN_RESPONSE_INVALID',
      'The server returned an invalid status page note.',
    );
  }
  return revision;
}

async function loadStatusNote(options: { readonly replaceDraft?: boolean } = {}): Promise<void> {
  if (!statusNotePanel || statusNoteMutationBusy) return;
  const initialDraft = statusNoteDraftSignature();
  // The pre-read form stays the baseline even if the first read fails, so a
  // later incidental read never treats a preserved draft as clean.
  statusNoteDraftBaseline ??= initialDraft;
  const keepDraft = !options.replaceDraft && isStatusNoteDraftUnsaved();
  // After a new login the current note is read once around a kept draft.
  if (keepDraft && (statusNoteLoaded || currentStatusNoteRevision === null)) return;
  const load = beginLatestAdminLoad('status-note');
  if (!statusNoteLoaded) setStatusNoteStatus('Loading the note...');
  try {
    const payload = await fetchJson('/api/admin/status-note', {
      signal: load.controller.signal,
    });
    throwIfAdminLoadStale(load);
    const revision = statusNoteRevision(payload, 0);
    // An incidental read never moves a draft's write fence: a draft typed
    // while it ran still conflicts if another session changed the note.
    const preserveDraft = keepDraft || statusNoteDraftSignature() !== initialDraft;
    if (!preserveDraft) {
      currentStatusNoteRevision = revision;
      pendingStatusNoteMutation = null;
    }
    renderStatusNote(payload, preserveDraft);
    statusNoteLoaded = true;
    setStatusNoteError('');
  } catch (error) {
    if (!isLatestAdminLoad(load)) return;
    setStatusNoteStatus(statusNoteStateText);
    setStatusNoteError(adminErrorMessage(error, 'The status page note could not be loaded.'));
  } finally {
    finishLatestAdminLoad(load);
  }
}

async function saveStatusNote({ clear = false }: { readonly clear?: boolean } = {}): Promise<void> {
  if (!statusNotePanel || statusNoteMutationBusy) return;
  const expectedRevision = currentStatusNoteRevision;
  if (expectedRevision === null) {
    setStatusNoteError('Refresh to load the current note before changing it.');
    return;
  }
  const message = clear ? '' : canonicalStatusNoteDraft(statusNoteMessageEl?.value);
  if (!message && !clear) {
    setStatusNoteError('Write a message to publish, or use Remove.');
    return;
  }
  if (clear && !statusNoteStoredMessage) {
    setStatusNoteError('There is no note to remove.');
    return;
  }
  if (
    clear &&
    !confirmNoticeRemoval(
      'Remove the status page note?',
      statusNoteLive,
      isStatusNoteDraftUnsaved(),
    )
  ) {
    return;
  }
  let expiresAt: string | null = null;
  if (message) {
    const expiresValue = String(statusNoteExpiresEl?.value || '').trim();
    try {
      expiresAt =
        expiresValue === statusNotePersistedExpiresValue
          ? statusNotePersistedExpiresAt
          : parseAnnouncementExpiresValue(expiresValue);
    } catch (error) {
      setStatusNoteError(adminErrorMessage(error, 'Use YYYY-MM-DD HH:MM for Expires.'));
      return;
    }
  }
  const signature = JSON.stringify({ message, expiresAt, expectedRevision });
  const mutation: PendingAnnouncementMutation =
    pendingStatusNoteMutation?.signature === signature
      ? pendingStatusNoteMutation
      : { signature, requestId: createAdminRequestId() };
  // A retry of the same uncertain change keeps its replay key even after its
  // expiry passes; a new change must expire in the future.
  if (
    mutation !== pendingStatusNoteMutation &&
    expiresAt &&
    new Date(expiresAt).getTime() <= Date.now()
  ) {
    setStatusNoteError('Expires must be in the future.');
    return;
  }
  pendingStatusNoteMutation = mutation;
  const sessionEpoch = adminSessionEpoch;
  adminLatestLoads.get('status-note')?.abort();
  setStatusNoteMutationBusy(true);
  setStatusNoteError('');
  setStatusNoteStatus(clear ? 'Removing...' : 'Publishing...');
  try {
    const payload = await fetchJson('/api/admin/status-note', {
      method: 'POST',
      body: JSON.stringify({
        message,
        expiresAt,
        expectedRevision,
        requestId: mutation.requestId,
      }),
    });
    currentStatusNoteRevision = statusNoteRevision(payload, 1);
    if (pendingStatusNoteMutation === mutation) pendingStatusNoteMutation = null;
    renderStatusNote(payload);
    statusNoteLoaded = true;
  } catch (error) {
    if (sessionEpoch !== adminSessionEpoch) {
      setStatusNoteStatus(statusNoteStateText);
      return;
    }
    const failure = isAdminRequestFailure(error) ? error : null;
    const conflict = failure?.message === 'STATUS_NOTE_CONFLICT' ? failure.payload : undefined;
    const conflictRevision = conflict?.revision;
    if (
      conflict &&
      typeof conflictRevision === 'number' &&
      Number.isSafeInteger(conflictRevision) &&
      conflictRevision >= expectedRevision
    ) {
      // Another session changed the note: show it and fence the next change on it.
      currentStatusNoteRevision = conflictRevision;
      if (pendingStatusNoteMutation === mutation) pendingStatusNoteMutation = null;
      renderStatusNote(conflict);
      statusNoteLoaded = true;
    } else {
      // A refusal is final. A 5xx answer or none at all (a timeout or a network
      // failure) may hide a stored change, so the same retry keeps its key.
      const status = failure?.status;
      if (typeof status === 'number' && status < 500 && pendingStatusNoteMutation === mutation) {
        pendingStatusNoteMutation = null;
      }
      setStatusNoteStatus(statusNoteStateText);
    }
    setStatusNoteError(
      adminErrorMessage(error, clear ? 'The note was not removed.' : 'The note was not published.'),
    );
  } finally {
    setStatusNoteMutationBusy(false);
  }
}

function loadMaintenancePanels(options: Parameters<typeof loadStatusNote>[0] = {}): void {
  loadServiceStatusHistory().catch(() => {});
  loadAppBuildFloor().catch(() => {});
  loadStatusNote(options).catch(reportUnexpectedAdminActionFailure);
}

// Loads what a tab shows when it has not been loaded yet. The analytics load
// with every login.
function loadAdminTabData(tab: string): void {
  if (tab === 'maintenance') loadMaintenancePanels();
  if (tab === 'pro-rooms' && !proRoomsLoaded) {
    loadProRooms().catch(() => {});
  }
  if (tab === 'pro-rooms' && proGrantCampaignListState !== 'known') {
    loadProGrantCampaignStatus().catch(reportProGrantCampaignLoadError);
  }
  if (tab === 'articles' && !articlesLoaded) {
    loadArticles().catch(() => {});
  }
  if (tab === 'translations' && !translationsLoaded) {
    loadTranslations().catch(reportTranslationAdminError);
  }
  if (tab === 'announcements' && !announcementLoaded) {
    loadAnnouncement().catch(() => {});
  }
}

async function loadAuthenticatedDashboard(): Promise<ServiceStatusState | null> {
  showDashboard();
  const startTab = rememberedAdminTab();
  setActiveTab(startTab);
  // Keep a rolling admin asset update usable if an older server-rendered shell
  // is briefly paired with this script. Production shells expose the control.
  if (!serviceStatusTrigger) {
    loadAdminTabData(startTab);
    await loadMetrics();
    return null;
  }
  setAdminLine(updatedAtEl, 'Checking service status...');

  const sessionEpoch = adminSessionEpoch;
  let status = null;
  try {
    status = await loadServiceStatus({ updateTimestamp: false });
  } catch {
    // Keep the dashboard usable if the control plane is temporarily
    // unavailable. Mutations remain disabled until a verified status loads.
  }
  // A session that ended during the check has no tab to load.
  if (sessionEpoch !== adminSessionEpoch || dashboard?.hidden) return null;
  if (!status) {
    setAdminLine(updatedAtEl, 'Service status unavailable', true);
    if (activeAdminTab === startTab) loadAdminTabData(startTab);
    return null;
  }
  if (status && (status.enabled || isServiceStatusSettling(status))) {
    const state = serviceStatusStateName(status);
    const statusTime = status.activatedAt || status.updatedAt;
    setAdminLine(
      updatedAtEl,
      state === 'activating'
        ? 'Activating maintenance - background refresh in progress'
        : state === 'resuming'
          ? 'Resuming service - background refresh in progress'
          : `Maintenance active${statusTime ? ` since ${formatAdminDateTime(statusTime)}` : ''}`,
    );
    // Start where maintenance can be ended, unless another tab was opened meanwhile.
    // Until the service has resumed, only that tab and the notice in the analytics
    // have something to show.
    if (activeAdminTab === startTab) {
      if (status.enabled) setActiveTab('maintenance');
      else if (startTab !== 'maintenance') setActiveTab('operations');
      if (activeAdminTab === 'maintenance') loadMaintenancePanels();
    }
    return status;
  }

  if (activeAdminTab === startTab) loadAdminTabData(startTab);
  try {
    await loadMetrics();
  } catch (error) {
    showAdminLineError(updatedAtEl, error, 'Analytics refresh failed.');
  }
  if (dashboard?.hidden) return status;
  if (!announcementLoaded && !adminLatestLoads.has('announcement'))
    await loadAnnouncement({ updateTimestamp: false }).catch(() => {});
  return status;
}

async function refreshAllDashboardData({
  replaceAnnouncementDraft,
  replaceStatusNoteDraft,
}: {
  readonly replaceAnnouncementDraft?: string | undefined;
  readonly replaceStatusNoteDraft?: string | undefined;
} = {}): Promise<void> {
  const refreshEpoch = adminSessionEpoch;
  // Only the newest refresh writes its result into the header.
  const refresh = beginLatestAdminLoad('dashboard');
  if (isMaintenanceViewVisible()) {
    // Like the announcement, consent covers only the draft shown at the click.
    loadMaintenancePanels({
      replaceDraft:
        replaceStatusNoteDraft !== undefined &&
        replaceStatusNoteDraft === statusNoteDraftSignature(),
    });
  }
  // Refresh data without replaying the tab selected before the requests began.
  if (serviceStatusTrigger) {
    setAdminLine(updatedAtEl, 'Checking service status...');
    let status = null;
    try {
      status = await loadServiceStatus({ updateTimestamp: false });
    } catch {
      // Do not fan out requests while the control-plane state is unknown. This
      // keeps the maintenance control available even if data APIs are gated.
    }
    if (refreshEpoch !== adminSessionEpoch || dashboard?.hidden) return;
    if (!status) {
      setAdminLine(updatedAtEl, 'Service status unavailable', true);
      return;
    }
    if (status.enabled || isServiceStatusSettling(status)) {
      const state = serviceStatusStateName(status);
      const statusTime = status.activatedAt || status.updatedAt;
      setAdminLine(
        updatedAtEl,
        state === 'activating'
          ? 'Activating maintenance - background refresh in progress'
          : state === 'resuming'
            ? 'Resuming service - background refresh in progress'
            : `Maintenance active${statusTime ? ` since ${formatAdminDateTime(statusTime)}` : ''}`,
      );
      return;
    }
  }
  adminSectionsFailed = false;
  setAdminLine(updatedAtEl, 'Refreshing...');
  // Each section reports its own failure. The analytics have no line of their
  // own, so theirs is the header's.
  const [, ...sectionsFailed] = await Promise.all([
    loadMetrics({ updateTimestamp: false }),
    didAdminReloadFail(loadProRooms({ updateTimestamp: false })),
    didAdminReloadFail(
      loadProGrantCampaignStatus().catch((error) => {
        reportProGrantCampaignLoadError(error);
        throw error;
      }),
    ),
    didAdminReloadFail(loadArticles({ updateTimestamp: false })),
    didAdminReloadFail(
      loadAnnouncement({
        updateTimestamp: false,
        // Consent applies to the draft that was shown when Refresh was clicked.
        // Edits made while service-status checks were pending remain untouched.
        replaceDraft: replaceAnnouncementDraft === announcementDraftSignature(),
      }),
    ),
    ...(translationsRequested
      ? [
          didAdminReloadFail(
            loadTranslations().catch((error) => {
              reportTranslationAdminError(error);
              throw error;
            }),
          ),
        ]
      : []),
  ]);
  if (!isLatestAdminLoad(refresh) || dashboard?.hidden) return;
  adminSectionsFailed = sectionsFailed.includes(true);
  showAdminTabTime();
}

async function init(): Promise<void> {
  const productionHost = /(^|\.)musixquare\.com$/i.test(window.location.hostname);
  if (productionHost) {
    const retryKey = `mxqr-admin-asset-retry-${ADMIN_SCRIPT_VERSION}`;
    if (root?.dataset.adminAssetVersion === ADMIN_SCRIPT_VERSION) {
      try {
        window.sessionStorage.removeItem(retryKey);
      } catch {
        // Storage can be unavailable in hardened browser profiles.
      }
    } else {
      let attempts = 0;
      try {
        attempts = Number(window.sessionStorage.getItem(retryKey) || 0);
      } catch {
        // Storage can be unavailable in hardened browser profiles.
      }
      if (attempts >= 8) {
        setStatus('Admin update is still propagating. Refresh in a moment.');
        return;
      }
      try {
        window.sessionStorage.setItem(retryKey, String(attempts + 1));
      } catch {
        // Storage can be unavailable in hardened browser profiles.
      }
      setStatus('Synchronizing admin controls...');
      window.setTimeout(() => window.location.reload(), 500 + attempts * 250);
      return;
    }
  }
  if (root?.dataset.adminConfigured !== 'true') {
    showLogin('Admin secrets are not configured yet.');
    return;
  }

  let sessionEpoch = adminSessionEpoch;
  try {
    const session = await fetchJson('/api/admin/session', { sessionBound: true });
    if (sessionEpoch !== adminSessionEpoch) return;
    if (!session.authenticated) {
      showLogin();
      return;
    }
    sessionEpoch = beginAdminSession();
    await loadAuthenticatedDashboard();
  } catch (error) {
    if (sessionEpoch !== adminSessionEpoch) return;
    showLogin(adminErrorMessage(error, 'Failed to load admin session.'));
  }
}

addAsyncAdminEventListener(loginForm, 'submit', async (event) => {
  event.preventDefault();
  // The logout response clears the server cookie. Never allow a newer login
  // to race ahead of that response and then have its fresh cookie removed.
  if (adminLogoutInFlight) {
    setStatus('Signing out...');
    return;
  }
  // Explicit login owns the session from the user's action onward, including
  // while the initial session lookup or an older login is still settling.
  const sessionEpoch = beginAdminSession();
  const form = new FormData(loginForm ?? undefined);
  const password = String(form.get('password') || '');
  setStatus('Checking...');
  if (logoutRetryBtn) logoutRetryBtn.disabled = true;
  try {
    await fetchJson('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password }),
      sessionBound: false,
    });
    if (sessionEpoch !== adminSessionEpoch) return;
    loginForm?.reset();
    if (logoutRetryBtn) logoutRetryBtn.hidden = true;
    await loadAuthenticatedDashboard();
  } catch (error) {
    if (sessionEpoch !== adminSessionEpoch) return;
    if (logoutRetryBtn) logoutRetryBtn.disabled = false;
    if (!dashboard?.hidden) showLogin(adminErrorMessage(error, 'Dashboard load failed.'));
    else setStatus(adminErrorMessage(error, 'Login failed.'), true);
  }
});

refreshBtn?.addEventListener('click', () => {
  const draft = announcementDraftSignature();
  const replaceAnnouncementDraft =
    isAnnouncementDraftUnsaved() &&
    window.confirm('Discard your unsaved announcement changes and load the current announcement?')
      ? draft
      : undefined;
  // Refresh reloads the status page note only while the Maintenance view shows.
  const statusNoteDraft = statusNoteDraftSignature();
  const replaceStatusNoteDraft =
    isMaintenanceViewVisible() &&
    isStatusNoteDraftUnsaved() &&
    window.confirm('Discard your unsaved status page note and load the current note?')
      ? statusNoteDraft
      : undefined;
  refreshAllDashboardData({ replaceAnnouncementDraft, replaceStatusNoteDraft }).catch((error) => {
    showAdminLineError(updatedAtEl, error, 'Analytics refresh failed.');
  });
});

adminTabs.forEach((button) => {
  button.addEventListener('click', () => {
    const tab = button.dataset.adminTab || 'operations';
    rememberAdminTab(tab);
    setActiveTab(tab);
    if (tab === 'maintenance') loadServiceStatus().catch(() => {});
    // Maintenance may have ended in another session since the notice was shown.
    if (tab === 'operations' && metricsMaintenanceNotice()) {
      refreshAllDashboardData().catch((error) => {
        showAdminLineError(updatedAtEl, error, 'Analytics refresh failed.');
      });
    }
    loadAdminTabData(tab);
  });
});

document.querySelector('[data-translation-filter]')?.addEventListener('click', () => {
  loadTranslations().catch(reportTranslationAdminError);
});
for (const control of [translationStatusFilter, translationLocaleFilter]) {
  control?.addEventListener('change', () => {
    loadTranslations().catch(reportTranslationAdminError);
  });
}
translationMoreBtn?.addEventListener('click', () => {
  loadTranslations(true).catch(reportTranslationAdminError);
});
translationExportBtn?.addEventListener('click', () => {
  exportApprovedTranslations().catch(reportTranslationAdminError);
});

serviceStatusChangeBtn?.addEventListener('click', openServiceStatusConfirmation);

for (const button of serviceStatusCancelBtns) {
  button.addEventListener('click', () => {
    if (serviceStatusBusy) return;
    closeServiceStatusConfirmation();
    restoreServiceStatusConfirmationFocus();
  });
}

serviceHistoryRefreshBtn?.addEventListener('click', () => {
  loadServiceStatusHistory().catch(() => {});
});

appBuildFloorRefreshBtn?.addEventListener('click', () => {
  loadAppBuildFloor().catch(() => {});
});
appBuildFloorInput?.addEventListener('input', updateAppBuildFloorLowerAvailability);
appBuildFloorForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  lowerAppBuildFloor().catch(() => {});
});

serviceStatusPreviewBtn?.addEventListener('click', () => {
  window.open('/admin/maintenance-preview', '_blank', 'noopener');
});

serviceStatusConfirmBtn?.addEventListener('click', () => {
  saveServiceStatus().catch(() => {});
});

function bindProGrantCampaignEvents(): void {
  mountProGrantCampaignPanel();
  renderProGrantCampaignState(null);

  proGrantCampaignNewBtn?.addEventListener('click', () => openProGrantCampaignForm('new'));
  proGrantCampaignEditBtn?.addEventListener('click', () => {
    if (proGrantCampaignDraft) openProGrantCampaignForm(proGrantCampaignDraft);
  });
  proGrantCampaignImportBtn?.addEventListener('click', () => {
    if (!proGrantCampaignImportInput || showWaitingProGrantCodeFile()) return;
    proGrantCampaignImportInput.value = '';
    proGrantCampaignImportInput.click();
  });
  const importInput = proGrantCampaignImportInput;
  importInput?.addEventListener('change', () => {
    const file = importInput.files?.[0];
    const sessionEpoch = adminSessionEpoch;
    importProGrantVoucherExport(file)
      .catch((error) => {
        if (sessionEpoch !== adminSessionEpoch) return;
        setProGrantCampaignMessage(
          adminErrorMessage(error, 'The code file could not be imported.'),
          true,
        );
      })
      .finally(() => {
        importInput.value = '';
      });
  });
  proGrantCampaignFormCancelBtn?.addEventListener('click', closeProGrantCampaignForm);
  proGrantCampaignFormEl?.addEventListener('input', (event) => {
    const target = event.target;
    if (
      target &&
      'name' in target &&
      typeof target.name === 'string' &&
      ['slug', 'roomStartCode', 'roomCount'].includes(target.name)
    ) {
      updateProGrantCampaignFormPreview();
    }
  });
  proGrantCampaignFormEl?.addEventListener('submit', (event) => {
    event.preventDefault();
    try {
      stageProGrantCampaignFromForm();
    } catch (error) {
      setProGrantCampaignFormError(adminErrorMessage(error, 'Check the event details.'));
    }
  });
  proGrantCampaignVerifyBtn?.addEventListener('click', () => {
    verifyProGrantCampaignPool().catch(() => {});
  });
  proGrantCampaignCreateBtn?.addEventListener('click', () => {
    createAndDownloadProGrantVouchers().catch(() => {});
  });
  proGrantCampaignApplyBtn?.addEventListener('click', () => {
    applyPendingProGrantVoucherBatch().catch(() => {});
  });
  proGrantCampaignPauseBtn?.addEventListener('click', () => {
    const selected = selectedProGrantCampaign();
    const campaign = selected?.campaign || selected;
    const counts = normalizedProGrantCounts(selected);
    const next =
      campaign?.status === 'paused' || (campaign?.status === 'draft' && counts.total > 0)
        ? 'active'
        : 'paused';
    setProGrantCampaignOperationalStatus(next).catch((error) => {
      setProGrantCampaignMessage(
        adminErrorMessage(error, 'The event status could not be changed.'),
        true,
      );
    });
  });
  proGrantCampaignEndBtn?.addEventListener('click', () => {
    setProGrantCampaignOperationalStatus('ended').catch((error) => {
      setProGrantCampaignMessage(adminErrorMessage(error, 'The event could not be ended.'), true);
    });
  });
  proGrantCampaignRevokeBtn?.addEventListener('click', () => {
    revokeProGrantCampaign().catch((error) => {
      setProGrantCampaignMessage(
        adminErrorMessage(error, 'Unused codes could not be revoked.'),
        true,
      );
    });
  });
  proGrantCampaignDownloadBtn?.addEventListener('click', () => {
    downloadProGrantVoucherExport();
  });
  proGrantCampaignCopyBtn?.addEventListener('click', () => {
    copyProGrantVoucherExport()
      .then((copied) =>
        setProGrantCampaignMessage(
          copied ? 'Copied room codes and redemption codes.' : 'Clipboard access is unavailable.',
          !copied,
        ),
      )
      .catch(() => setProGrantCampaignMessage('The codes could not be copied.', true));
  });
  proGrantCampaignLinkCopyBtn?.addEventListener('click', () => {
    const campaign = selectedProGrantCampaign()?.campaign || selectedProGrantCampaign();
    const value = campaign?.slug ? proGrantCampaignPublicUrl(campaign.slug) : '';
    if (!value) {
      setProGrantCampaignMessage('Clipboard access is unavailable.', true);
      return;
    }
    copyAdminText(value)
      .then(() => setProGrantCampaignMessage('Copied the event page address.'))
      .catch(() => setProGrantCampaignMessage('The address could not be copied.', true));
  });
}

bindProGrantCampaignEvents();

proRoomCodeEl?.addEventListener('input', () => {
  const digits = normalizeProRoomConfirmationInput(proRoomCodeEl);
  proRoomCodeEl.setCustomValidity(
    digits.length === 0 || /^0\d{5}$/.test(digits) ? '' : 'Use six digits beginning with 0.',
  );
});

proRoomSearchEl?.addEventListener('input', () => {
  if (proRoomSearchTimer !== null) window.clearTimeout(proRoomSearchTimer);
  proRoomSearchTimer = window.setTimeout(() => {
    proRoomSearchTimer = null;
    renderProRooms({ rooms: proRoomsSnapshot });
  }, 100);
});

proRoomSearchEl?.addEventListener('search', () => {
  if (proRoomSearchTimer !== null) {
    window.clearTimeout(proRoomSearchTimer);
    proRoomSearchTimer = null;
  }
  renderProRooms({ rooms: proRoomsSnapshot });
});

proRoomForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  registerProRoom().catch((error) => {
    setProRoomStatus(adminErrorMessage(error, 'Registration failed.'), true);
    loadProRooms({ updateTimestamp: false }).catch(() => {});
  });
});

proRoomClaimCopyBtn?.addEventListener('click', () => {
  copyProRoomClaim().catch(() => {
    setProRoomStatus('Copy failed. Select and copy the link.', true);
  });
});

proRoomClaimDismissBtn?.addEventListener('click', dismissProRoomClaim);
window.addEventListener('pagehide', () => {
  invalidateAdminSession();
  if (proRoomSearchTimer !== null) window.clearTimeout(proRoomSearchTimer);
  clearAnnouncementExpiryTimer();
  clearStatusNoteExpiryTimer();
  clearServiceStatusSettleTimer();
  closeProRoomDestroyDialog({ restoreFocus: false });
  closeProRoomLegacyOwnerDetachDialog({ restoreFocus: false });
  closeProRoomTransferDialog({ restoreFocus: false });
  clearProRoomClaimState();
  clearAllProRoomApiSecrets();
  pendingProGrantVoucherExport = null;
});
window.addEventListener('pageshow', (event) => {
  if (!event.persisted || dashboard?.hidden) return;
  refreshAllDashboardData().catch((error) => {
    showAdminLineError(updatedAtEl, error, 'Analytics refresh failed.');
  });
});
window.addEventListener('beforeunload', (event) => {
  if (pendingProGrantVoucherExport) {
    event.preventDefault();
    event.returnValue = '';
    return;
  }
  clearAnnouncementExpiryTimer();
  clearStatusNoteExpiryTimer();
  clearServiceStatusSettleTimer();
  closeProRoomDestroyDialog({ restoreFocus: false });
  closeProRoomLegacyOwnerDetachDialog({ restoreFocus: false });
  clearProRoomClaimState();
  clearAllProRoomApiSecrets();
});

announcementForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  saveAnnouncement().catch((error) => {
    showAdminLineError(announcementStatusEl, error, 'Save failed.');
  });
});

announcementClearBtn?.addEventListener('click', () => {
  saveAnnouncement({ clear: true }).catch((error) => {
    showAdminLineError(announcementStatusEl, error, 'Clear failed.');
  });
});

statusNoteForm?.addEventListener('submit', (event) => {
  event.preventDefault();
  saveStatusNote().catch(reportUnexpectedAdminActionFailure);
});

statusNoteClearBtn?.addEventListener('click', () => {
  saveStatusNote({ clear: true }).catch(reportUnexpectedAdminActionFailure);
});

async function signOutAdmin(): Promise<void> {
  if (adminLogoutInFlight) return;
  clearProRoomClaimState();
  invalidateAdminSession();
  showLogin('Signing out...', { invalidateSession: false, discardDrafts: true });
  setLoginFormDisabled(true);
  // Only the response clears the session cookie, so without one this browser
  // can open the dashboard again.
  let signedOut = false;
  const logoutRequest = fetchJson('/api/admin/logout', {
    method: 'POST',
    sessionBound: false,
  }).then(
    () => {
      signedOut = true;
    },
    () => {},
  );
  adminLogoutInFlight = logoutRequest;
  try {
    await logoutRequest;
  } finally {
    if (adminLogoutInFlight === logoutRequest) {
      adminLogoutInFlight = null;
      setLoginFormDisabled(false);
      if (logoutRetryBtn) logoutRetryBtn.hidden = signedOut;
      if (signedOut) {
        setStatus('');
      } else {
        setStatus('Logout did not finish. This browser may still be signed in.', true);
        logoutRetryBtn?.focus();
      }
    }
  }
}

addAsyncAdminEventListener(logoutBtn, 'click', signOutAdmin);
addAsyncAdminEventListener(logoutRetryBtn, 'click', signOutAdmin);

init().catch(reportUnexpectedAdminActionFailure);
