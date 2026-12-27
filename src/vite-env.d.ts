/// <reference types="vite/client" />

/** Build-owned immutable locale data URLs; not a mutable server manifest. */
declare const __MXQR_LOCALE_RECOVERY_URLS__: Readonly<Record<string, string>>;

/** The immutable script files of the PRO runtime that the app entry does not load. */
declare const __MXQR_PRO_ROOM_RUNTIME_URLS__: readonly string[];

/** Identity embedded in this JavaScript build, not the currently active service worker. */
declare const __MXQR_APP_VERSION__: string;
declare const __MXQR_BUILD_CACHE_VERSION__: string;
