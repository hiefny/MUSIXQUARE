# Manual QA Checklist — Pre-Launch (Playback State Machine Refactor)

> **Historical pre-launch checklist.** This was written for the April 2026
> `mxqr_temp` migration. Its branch name, test count, remote-guest assumptions,
> UI copy, and launch criteria are frozen evidence and must not be used as the
> current release checklist. Use
> [runtime-scenario-verification-2026-05-31.md](../runtime-scenario-verification-2026-05-31.md)
> plus the current automated suites for release work.

**Target launch:** 2026-04-28 (Tue)
**Stabilization window:** 2026-04-21 → 2026-04-27 (1 week)
**Scope:** verify the state-machine refactor + recent hardening (repeat/shuffle,
decode timeout, sync UI) holds up in realistic multi-device conditions before
merging `mxqr_temp` → `main`.

---

## How to use this doc

1. Run through the scenarios in order. Each scenario has a setup, the
   action to perform, and the expected result. If something deviates, log
   it against the scenario number.
2. Test matrix: **Chrome (desktop) host + Safari (iPhone) guest** covers
   the main pairing. If something's flaky there, also try the same pair on
   Firefox desktop and Chrome Android.
3. Some scenarios require specific file sizes. Prepare these in advance:
   - `small.mp3` — ~3 MB (128 kbps, 3 min)
   - `flac.flac` — ~30 MB (lossless, 5 min)
   - `huge.wav` — ~80–100 MB (96 kHz, 8+ min) — the bug-triggering size
   - `broken.mp3` — any 0-byte or truncated file
   - `video.mp4` — short H.264 clip (~10 MB)

---

## 🔥 Scenario 1 — The bug that started this refactor

**Priority:** BLOCKER. If this fails, don't merge.

**Setup:**

- Host: `huge.wav` (or `flac.flac`) + `small.mp3` in playlist, in that order
- One guest connected on same Wi-Fi
- Host plays track 0 (the large file) through to the end, so preload of
  track 1 (`small.mp3`) is complete and guest has cached it

**Action:**

1. Host skips to track 1 while preload of track 2 is still in flight
2. Observe guest's loader

**Expected:**

- Until the skip the guest's header says nothing, and the ring turns in track 2's
  row in the playlist
- After it the guest momentarily shows "트랙을 받고 있어요..." with the percentage
  that the preload had reached, then plays seamlessly
- "트랙을 받고 있어요... 0%" does NOT appear
- Playback on guest starts within 1–2 s of host, in sync
- DevTools console on guest shows `[Lifecycle] AWAITING_PRELOAD → DECODING`

**Fail symptoms** (the bug we killed):

- "트랙을 받고 있어요... 0%" followed by a full re-download
- Guest falls 5+ seconds behind host
- Console shows `stale-audio-recovery` log (it shouldn't exist anymore)

---

## Scenario 2 — Rapid Next clicks (supersede)

**Setup:** playlist with 5 tracks, host + 1 guest, Shuffle OFF, Repeat OFF

**Action:**

1. Host plays track 0
2. While playing, host rapidly clicks Next 3 times (within ~200ms)

**Expected:**

- Host ends up on track 3
- Guest follows to track 3 (may see transient loading states for 1/2 before
  settling on 3, that's fine)
- No stuck "트랙을 받고 있어요" loaders, no audio from a mid-sequence track, no console
  errors

---

## Scenario 3 — Repeat-one asymmetry fix

**Setup:** playlist with 3 tracks, host + guest, repeat mode = one (반복
아이콘 한 번)

**Action:**

1. Host plays track 1
2. Let it play for 30 seconds
3. Host clicks **Next** button

**Expected:**

- Host skips to track 2 (NOT restart of track 1)
- Guest follows to track 2

**Fail symptoms** (the pre-`fb5d5f0` bug):

- Track 1 restarts from 0 when host hits Next

Also verify:

- Host clicks **Prev** on track 2 → back to track 1, still in repeat-one
- Natural end of track 2 → repeats track 2 (repeat-one on natural end
  preserved)
- Host clicks **Next** on the last track → that track starts again from 0

---

## Scenario 4 — Persistent shuffle order round-trip

**Setup:** playlist with 5 tracks, host + guest, **Shuffle ON**

**Action:**

1. Host plays track 0 (or wherever shuffle starts)
2. Host clicks Next → let it play briefly → Next → Next (2 forward)
3. Host clicks Prev → Prev → Prev (3 back to the start)
4. Host clicks Next → Next → Next again

**Expected:**

- The tracks visited in step 2 (forward) match the tracks visited in step 4
  in the same order. Round-trip prev/next returns to the same track.
- With repeat-all and shuffle off, a YouTube playlist added by the link of a
  later video starts at that video once. Every later round plays it from its
  first video, until someone chooses a track. PRO rooms behave alike.
- Next until the end plays every track once. After the end, Play starts at the
  front of the shuffled order and plays every track again. With repeat-all each
  pass keeps the same order. Host, administrator, and PRO rooms behave alike.
- With a YouTube playlist among the tracks, with or without shuffle, Previous
  from the track after it goes back to the video that played last in it, and
  Next leaves the playlist again. Previous on its first video, with no track
  before the playlist, starts that video again.

**Fail symptoms** (the pre-`fb5d5f0` bug):

- Step 4 visits different random tracks than step 2

---

## Scenario 5 — Prev after end-of-playlist

**Setup:** playlist with 3 tracks, Repeat OFF

**Action:**

1. Host plays track 2 (last) to the end
2. App shows "재생목록 끝" toast, playback stops, index = -1
3. Host clicks **Prev**

**Expected:**

- Track 0 (first track) starts playing (NOT silent no-op)
- With repeat-all and nothing selected, as after a switch to another playlist,
  the last track starts instead. PRO rooms behave alike.

**Fail symptoms** (the pre-`fb5d5f0` bug):

- Prev is silent, nothing plays, `currentTrackIndex` stays -1

---

## Scenario 6 — Decode timeout auto-skip

> **Historical expectation only:** this scenario records the April 2026
> behavior. The current decoder has no fixed wall-clock deadline because native
> `decodeAudioData` cannot be cancelled. For present-day QA, use a corrupt file
> that the browser actually rejects and expect the advance only after that
> rejection; a legitimate slow decode remains owned until it settles.

**Setup:** playlist with 3 tracks: `small.mp3`, `broken.mp3` (corrupt or
pathological-bitrate file), `small2.mp3`. Host + guest.

**Action:**

1. Play starts at track 0, auto-advances to track 1 (`broken.mp3`)
2. Track 1's decode takes too long or fails

**Expected:**

- Within 10 seconds of attempting track 1, a toast appears (`"디코딩이
  너무 오래 걸려요. 다음 곡으로 넘어갑니다."`)
- Playback auto-advances to track 2 (`small2.mp3`)
- Console shows `[Lifecycle] DECODING → FAILED` then a new `DOWNLOADING`
  from the host's advance
- Guest follows
- Previous from track 2 to the broken track goes on to track 0, and back to
  track 2 when no track before it can play. A YouTube video that cannot play
  behaves alike.

**Fail symptoms:**

- Tab hangs / freezes
- Loader stuck at some % forever
- Track 1 keeps retrying in a loop (→ check `markTrackFailed` is being called)

---

## Scenario 7 — Single-track playlist + repeat-all

**Setup:** playlist with 1 track only (`small.mp3`), repeat mode = all

**Action:**

1. Play the track through to the end
2. Let the natural end trigger

**Expected:**

- Track restarts from 0 immediately
- No "트랙을 받고 있어요" flicker (fast-path same-track replay)

---

## Scenario 8 — Video playback

**Setup:** playlist with `video.mp4`, host + guest

**Action:**

1. Play the video
2. Seek backward
3. Seek forward
4. Pause, wait, play

**Expected:**

- Video plays with synchronized audio on both devices
- Seek works correctly on both devices
- Pause/play syncs

---

## Scenario 9 — YouTube mode

**Setup:** Add a YouTube video via URL input, host + guest

**Action:**

1. Play the YouTube video
2. Pause, seek, play
3. Skip to next track (another YouTube or local file)

**Expected:**

- YouTube plays in sync on both devices
- Transition between YouTube and local file tracks works
- Lifecycle is IDLE throughout YouTube playback (YouTube has its own
  state path; our machine is a no-op in that mode)

---

## Scenario 10 — Sync UI labels show "ms" in header

**Setup:** Host + guest, playing any local file

**Action:**

1. Tap Sync button on the guest
2. Observe the nudge popup

**Expected:**

- Column headers read `"자동 싱크 (ms)"` and `"수동 싱크 (ms)"`
- Values display as plain numbers (`+1022`, `-30`, etc.) without the
  "ms" suffix
- Numbers don't overflow at 4-digit values

---

## Scenario 11 — Late-join bootstrap

**Setup:** host is mid-playback of a track

**Action:**

1. New guest joins via QR code
2. Observe their experience from first tap

**Expected:**

- Guest receives the track meta immediately
- Guest downloads the current file, decodes, and catches up
- No stuck loaders after 30 s on local Wi-Fi
- Playback syncs within 1–2 s of first chunks arriving

---

## Scenario 12 — Remote guest (no relay)

**Setup:** host on Wi-Fi, guest on mobile data (remote, no relay peer available)

**Action:**

1. Guest tries to join

**Expected:**

- Guest sees the "같은 Wi-Fi에 연결해주세요" guide UI
- No file transfer attempt (avoids TURN billing)
- No console errors

---

## Scenario 13 — Toggling shuffle mid-playback

**Setup:** host playing a track, preload for next in flight

**Action:**

1. Toggle shuffle ON
2. Add a file and a YouTube link while the shuffled list plays

**Expected:**

- The current track is the first of the new order, so every other track still
  plays once
- The added tracks land among the ones that have not played yet
- Preload is regenerated for the new shuffle-next track
- No "트랙을 받고 있어요" or stuck loader on guest
- Next track on advance is the newly-chosen shuffle-next
- With a YouTube playlist playing, the current video is the first of a shuffled
  order of its videos. Every other video plays once, also those that already
  played, and then the next track starts. A video chosen by hand starts such an
  order again, and with repeat-all each round keeps the same order. Previous on
  the first video of the order, with no track before the playlist, starts that
  video again and keeps the order. PRO rooms behave alike.

---

## Scenario 14 — Toggling repeat mid-playback

**Setup:** host playing, repeat mode = off

**Action:**

1. While playing track 0 (of a 3-track playlist), toggle repeat mode to
   "all", then to "one", then back to "off"

**Expected:**

- Each toggle shows the right toast
- Preload regenerates if needed
- Playback continues uninterrupted

---

## Scenario 15 — Network drop during preload

**Setup:** host + guest, preload of next track underway

**Action:**

1. Disable the guest's Wi-Fi for 3 seconds, then re-enable

**Expected:**

- Preload pauses during disconnect
- After reconnect, preload resumes OR falls back to fresh download via
  recovery
- Playback continues on the current track unaffected
- Console logs show watchdog fires but no crashes

---

## Scenario 16 — Very long file (30+ min podcast)

> The legacy AudioBuffer path no longer rejects this fixture from a predicted
> device-memory budget. It attempts the real browser allocation and decode.
> Run this scenario on the supported low-memory device matrix because a native
> allocation failure or OS-level tab/PWA termination cannot always be recovered
> by application code.

**Setup:** `long-podcast.mp3` (~40 MB, 60 min runtime)

**Action:**

1. Play the file on host
2. Observe guest's experience

**Expected:**

- File decodes successfully (does NOT hit the 10 s decode timeout for
  legitimate large files)
- Playback plays in sync
- Seek to mid-point works without hanging

**Why this matters:** native decode is intentionally allowed to exceed the old
10-second deadline. This scenario verifies that legitimate long media reaches
the decoder and either plays successfully or exposes a real browser limit rather
than a conservative application estimate.

---

## Post-run: diagnostic grep

After testing, spot-check the codebase for any references that would indicate
incomplete migration:

```bash
# These should return 0 hits except in the design doc:
git grep "stale-audio-recovery"
git grep "transfer.waitingForPreload"

# This should return only the transition() helper itself:
git grep "setState('playback.lifecycle'"

# These are OK to stay (Phase 4.4/4.5 deferred):
git grep "transfer.skipIncomingFile"
```

---

## Issues template

When logging a regression, use this format:

````markdown
### Scenario N — [short title]

**Environment:** host=[browser/device], guest=[browser/device], network=[wifi/remote]

**Steps performed:** [quick recap]

**Expected:** [from checklist]

**Observed:** [what actually happened]

**Console logs (guest):**

```
[paste relevant [Lifecycle] / [Preload] / [Guest] / [SharedClock] lines]
```

**State snapshot at failure** (guest DevTools):

```js
window.__musixquare_state?.playback;
window.__musixquare_state?.transfer;
window.__musixquare_state?.preload;
```
````

---

## Sign-off

Launch criteria (must all be ✅ before `mxqr_temp` merges to `main`):

- [ ] Scenarios 1–6 pass without issue
- [ ] Scenarios 7–11 pass without issue
- [ ] No regressions in existing flows that we didn't change
- [ ] 685+ automated tests still pass (`npx vitest run`)
- [ ] TypeScript strict-check clean (`npx tsc --noEmit`)
- [ ] `git grep stale-audio-recovery` returns only design-doc matches
- [ ] `git grep transfer.waitingForPreload` returns only design-doc matches
- [ ] Smoke test against **musixquare.com** (current production) and the Toss
      webapp copy after deploy, both host and guest roles
