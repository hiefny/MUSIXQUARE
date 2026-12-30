# MUSIXQUARE control API v2

| Field | Value |
| --- | --- |
| Status | Maintained guide |
| Applies to | `window.mx` in the app, the terminal tool, its MCP server, the Node client and the PRO HTTP API |
| Last source review | 2026-12-27 |
| Executable sources | [Browser commands](../src/ui/control-runtime.ts), [shared client](../src/control/client.ts), [terminal and MCP tool](../scripts/mx/), [PRO command catalog](../cloudflare/developer-api-catalog.ts), [PRO API Worker](../cloudflare/developer-api-worker.ts), [control tests](../src/developer-api/__tests__/controls.test.ts) |
| Related documents | [OpenAPI contract](../public/developers/openapi.yaml), [developer reference](https://musixquare.com/developers/), [npm package procedure](hotfix-procedure.md#npm-package) |

Use the same command names in the app, a terminal, an MCP client or a PRO integration. Start with `getCapabilities` and check the result of each operation.

| Where the command runs | How it gets authority | How long it lasts |
| --- | --- | --- |
| `window.mx` in the app | The current participant and the app's existing permission checks | This tab's session |
| Browser CLI or browser MCP | A separate Chromium participant with a fresh profile | Until the process exits |
| PRO HTTP API, Node client, PRO CLI or PRO MCP | A valid key for one PRO room, limited by its scopes | The room retains its state when all participants leave |

PRO automation changes the room's canonical state. A sleeping room has a frozen timeline. Playback can be selected while it sleeps and devices can load that selection when they return. Only a participant can play audio on its own device, open a Standard room or change a local output channel.

## Use the app console

Open the app and wait for setup to finish loading. Commands always return a promise.

```js
const controls = window.mx;
console.log(await controls.getCapabilities());
const created = await controls.room.create();
if (created.ok) console.log(created.data.roomCode);
```

Standard rooms require WebRTC. In a browser without it, `getCapabilities()` omits `room.create` and Standard create or join calls return `WEBRTC_UNAVAILABLE` before changing setup. You can still request admission to a PRO room and adjust local settings.

On another device or in a separate browser profile, use the six digits from the host. The example is synthetic. Keep the code private.

```js
await window.mx.room.join('123456');
await window.mx.room.get();
```

A join can return `{status: 'accepted'}` before the connection completes. Check `room.get()` for `joining`, `connected`, `password-required`, `interaction-required` or `join-failed`. A Standard guest sees `disconnected` when the host link closes during a session. Leaving the join screen clears the failed status. `failureReason` tells why the last join or creation failed while the setup screen still shows it, and is `null` otherwise. It is `room-not-found`, `room-full`, `rate-limited`, `host-unreachable`, `network-unavailable`, `server-unavailable`, `reload-required` (the app has to load again), `update-required` or `unknown`. After a failed join you can also create a room, and after a failed creation you can also join one: the command first goes back to the first screen, like Back in the app. After a join that failed with `reload-required`, `getCapabilities()` leaves out `room.join`: `room.leave()` loads the app again. On the page of an invite link only its own code can be joined, and `room.leave()` goes to the first screen. `room.leave()` gives up a join in any of these states, also one that waits for a password, and leaves a session. A session can also be in `setup` or `demo`. `roomServer` tells whether this device still reaches the server that admits new participants. It is `connected`, `reconnecting`, `unavailable` after the first attempts to reconnect have failed, or `expired` when the room can no longer be joined, and `null` outside a session. `status` stays `connected` meanwhile, because the devices already in the room keep playing. Before a host shares the code of a Standard room, check that `roomServer` is `connected`. If a guest or a PRO participant loses the server, others can still join. `role` is `host` or `guest` in a Standard room, `owner`, `administrator` or `member` in a PRO room, and `idle` outside a session. It is `null` while a PRO room checks the account. What the role permits can differ, so use `getCapabilities()` to decide which command to send. If room creation fails, the error message says why, and `room.get()` keeps the reason in `failureReason` with the status `setup`. Check `getCapabilities()` for `room.create` before trying again. If it is missing, the app has to load again: `room.leave()` does that. After a participant's browser closes, the host can keep reporting the old `participantCount` for about 15 seconds, or longer if the connection does not close cleanly.

One-time PRO claims require interactive setup. A pending claim on a welcome page leaves Standard room creation and joining available. A control cannot redeem that claim by supplying a PRO code. Passwords, activation, consent and any required audio gesture use the regular app UI. An isolated headless browser cannot complete every interactive prompt. Use `room.leave()` to give up a join that waits for one. The controls do not grant host privileges.

On the host, add a video or pass an array of browser `File` objects selected by the user. The browser follows the same media behavior as the UI. Read the queue again after the application has processed the request.

```js
await controls.queue.add('https://youtu.be/dEmO12aBc34');
const queue = await controls.queue.get();
if (queue.ok) console.table(queue.data.items);

const playback = await controls.playback.get();
if (playback.ok && playback.data.controlReady) await controls.playback.play();
await controls.settings.theme('dark');
await controls.audio.volume(35);
await controls.getState();
```

Browser results such as `accepted` acknowledge dispatch. Check the room, queue or playback snapshot to verify completion. A first file may remain `pending` until you press play. Use `controlReady` to determine whether the play control is available. Audio output can still require a gesture. A repeated play or pause that already matches the current state returns `unchanged`. While the opposite request is still on its way, it is sent and returns `accepted`. A command that the app cannot pass on, for example while the Standard host does not respond or the playlist is full, returns `NOT_READY`. Repeating `next` or `queue.add` is a new operation.

When comparing effect percentages, allow for floating-point rounding. For example, a 14% reverb mix can read back as `14.000000000000002`. A check such as `Math.abs(mixPercent - 14) < 1e-9` avoids sending a second write for the same setting.

## Command reference

`mx.invoke('playback.seek', { positionSeconds: 30 })` and `mx.playback.seek(30)` issue the same command. The terminal accepts dotted names or a group and a verb. Each transport checks the current room, capability and arguments on every call. The permissions snapshot can change. Unavailable media or a pending transition can still prevent a permitted operation.

In a Standard room, an operator's `playback.playItem` sends a request to the host. After acceptance, read `playback.get()` to confirm the selection. For YouTube, its `title` is the one the player shows, and `youtubeVideoId` and the zero-based `youtubeSubIndex` name the current video of a playlist. Both are left out while the track changes or before the device knows them. During system audio sharing, everyone hears the shared audio instead of the selected track. The browser then answers `playback.get()` with the `mode` `system-audio` and a `title` of `null`, and `queueItemId` still names the selected row. In a PRO client the answer has `systemAudioShared: true` instead, and `playback.pause` is then rejected with `unsupported_mode`, because it cannot stop the shared sound. The browser also locks `queue.remove` and keeps `queue.setMode` available to users with queue permission.

| Browser and PRO | Arguments to the named method |
| --- | --- |
| `getCapabilities()`, `room.get()` | Read the permitted names and the room summary |
| `playback.get()`, `playback.play()`, `playback.pause()`, `playback.next()` | None |
| `playback.seek(seconds)` | Absolute seconds from 0 to 315360000, subject to the media's seek range |
| `playback.playItem(queueItemId, options?)` | An ID from the queue. For a playlist aggregate, optionally pass `{youtubeSubIndex: 0}`. PRO can also select a `playlist` slot. |
| `queue.get()`, `queue.getMode()` | Read queue IDs or repeat and shuffle settings |
| `queue.add(source)` | A single HTTPS YouTube video URL, video ID, `{url}` or `{videoId}`. A video URL with a list selects just the video. PRO also accepts metadata and explicit playlist manifests. Without a `name` a PRO room lists the video under its ID, because only the app looks titles up. |
| `queue.remove(queueItemId, playlist?)` | A queue ID. The slot argument is PRO-only. |
| `queue.setMode(mode)` | Supply both `repeatMode` (`off`, `one`, `all`) and `shuffleEnabled` (boolean). PRO also requires `baseRevision` from `queue.getMode().data.revision` after awaiting the read. |
| `audio.getEffects()`, `audio.setEffects(patch)` | Read or update effects. A patch such as `{reverb: {mixPercent: 20}}` changes only the supplied fields. Raw `invoke` wraps the patch as `{effects: patch}`. |

In a terminal or MCP session [without a window](#run-without-a-browser-window), the host of a Standard room refuses `queue.add` with `WINDOW_REQUIRED`, and `getCapabilities()` leaves it out. No terminal or MCP session lists `queue.addFiles`, because only the page can take a file.

| Browser only | Details |
| --- | --- |
| `getState()` | Detached summary of room, device settings and currently available media state |
| `room.create()`, `room.join(code)` | Start a Standard room or request admission from setup. A PRO code can require interactive sign-in or approval. |
| `room.leave(confirmation?)` | Go back to the first screen, as the app's own Leave does: the page loads again. In a room, to give up a join that waits, or after a failed join or creation. The host of a Standard room passes `{confirm: true}`, because leaving ends the room for everyone, and so does a PRO participant whose uploads are not finished. Without it the command returns `CONFIRMATION_REQUIRED`. |
| `queue.addFiles(files)` | An array of selected `File` objects in the page. They are added from the first one as far as the playlist has room. Local paths are never read by a tool. |
| `playback.previous()` | Same previous-track action as the player |
| `audio.volume(percent)`, `audio.eq(preset)` | 0–100 and `bright`, `warm` or `off`. These can be shared when settings sync is enabled. |
| `audio.channel(channel)` | Device output `original`, `left`, `right` or `woofer` |
| `settings.get()`, `settings.theme(mode)` | Read device settings or apply `dark`, `light` or the current `system` palette |

| PRO only | Details |
| --- | --- |
| `playlists.get()`, `playlists.getQueue(playlist)`, `playlists.select(playlist)` | Slots 1–3. Switching playlists stops playback. Selecting the active playlist changes nothing. |
| `commands.get(commandId)` | Read an asynchronous receipt using the same credential |
| `queue.addBatch(items)`, `queue.reorder(basePlaylistRevision, queueItemIds)` | Add up to 100 videos atomically or send an exact permutation |
| `queue.clearOwned({confirm:true})`, `queue.clear({confirm:true})` | After explicit human approval, clear this credential's items in the active playlist or the whole active playlist, respectively. Items in the other playlists stay. |
| `media.beginUpload(metadata)`, `media.completeUpload(assetId)` | Between these calls PUT the bytes to the returned URL with its exact headers. The upload joins the playlist that was active when `media.beginUpload` reserved it. Keep the signed URL private and never forward the API key to storage. |

## Failure codes

A failed command returns `ok: false` with an `error` that holds a `code`, a `message` for people and `retryable`. Decide by the code, because the message can change. **App** below means `window.mx`, the browser CLI and the browser MCP server. **PRO** means the Node client, the PRO CLI and the PRO MCP server. A PRO client also passes on the codes of the room API, which the [developer reference](https://musixquare.com/developers/#errors) explains.

| Code | Where | Meaning and what to do |
| --- | --- | --- |
| `CONFIRMATION_REQUIRED` | App | Leaving would end the room for others or cancel uploads. After a person agrees, pass `{confirm: true}`. |
| `CONTROL_UNAVAILABLE` | App | The app stopped before it finished the command, which may have taken effect in part. Read the room first. If it comes back for every command, load the app again. |
| `FORBIDDEN` | App, PRO | The session cannot do this now, or the key lacks the scope. `getCapabilities()` lists what is possible. `room.join` also returns it when a one-time PRO claim has to be completed in the app. |
| `INVALID_REQUEST` | App, PRO | An argument is missing, unknown or not allowed here. Nothing was changed. Correct it before you send it again. |
| `INVALID_RESPONSE` | PRO | The answer did not come in the form of the room API. A write may already have taken effect, so read the room first. |
| `JOIN_FAILED` | App | The join did not start. Check `room.get()` and the setup screen. A join that fails later has the status `join-failed` in `room.get()` instead. |
| `MAINTENANCE` | PRO | The service is under maintenance and did not run the command. Repeat it after `retryAfterSeconds`. |
| `NOT_FOUND` | App, PRO | The queue ID, or another thing that the command names, is not there. Read the queue again. |
| `NOT_READY` | App | The room, the media or the player is not ready, the room was not created, or the browser session could not start or has ended. The message tells which. A command that was already running when the session ended may have taken effect, so read the room first. |
| `NO_MEDIA` | App | The queue is empty. Add a track first. A PRO room accepts the command instead, and its receipt ends as `rejected` with `no_media`. |
| `RATE_LIMITED` | PRO | There were too many requests. Wait `retryAfterSeconds`. |
| `SERVICE_UNAVAILABLE` | PRO | A server error came back without a readable reason. A read can be repeated later. A write may already have taken effect, so read the room first. |
| `TRANSPORT_ERROR` | PRO | No complete answer arrived. A write may already have taken effect, so read the room first. |
| `UNKNOWN_COMMAND` | App, PRO | There is no command with this name here. `getCapabilities()` lists the names. |
| `WEBRTC_UNAVAILABLE` | App | This browser has no WebRTC, which Standard rooms need. Use another browser, or join a PRO room. |
| `WINDOW_REQUIRED` | App | A session without a window hosts the room and cannot play YouTube. Start the tool again [with a window](#work-in-the-browser-window-too) and create a new room. |

If a PRO write may have taken effect, repeat it only with its original idempotency key, inside the [receipt window](#move-a-v1-program-to-v2).

## Run without a browser window

Use the repository's [Node and npm versions](../README.md#local-development). From a fresh checkout install the dependencies, then the browser.

```sh
corepack npm ci
node scripts/mx.mts install-browser
```

`install-browser` runs the installer of the Playwright version that this tool launches, so it fetches the Chromium build that matches. A Playwright command from another version can fetch a build that this tool does not find. It downloads the headless shell of Chromium and the small helper programs that come with it from Playwright's servers, and skips what is already there. Playwright also removes cached browser builds that none of its installations on the computer uses. Run it again after a dependency update changes Playwright. No other command of this tool downloads a browser.

To use an installed Google Chrome or Microsoft Edge instead, skip that command and add `--channel=chrome` or `--channel=msedge` to `browser` or `mcp --browser`. The profile is still a fresh one.

Start the local app with `npm run dev`. In a second terminal run the browser CLI.

```sh
node scripts/mx.mts browser --headless --url=http://localhost:3000/
```

Omit `--url` to open the deployed app at `https://musixquare.com/`. The browser accepts only the official app origin or a loopback preview. It opens a fresh profile each time. On Windows and macOS it runs inside the Chromium sandbox. If that sandbox cannot start, the `browser` command stops at startup, while `mcp --browser` keeps answering and each tool call returns the startup sentence. On Linux it starts without that sandbox, which many distributions and containers cannot start, so run it there under a dedicated account or in a container. Keep the terminal open for the life of the room.

When you start `browser` in a terminal without `--headed` or `--headless`, it asks once whether to open a browser window too. Enter or `y` opens [a window](#work-in-the-browser-window-too), and `n` goes on without one. `exit` ends the tool there too. No other command is taken before the answer. `--headed` opens a window and `--headless` goes on without one, both without the question. If standard input or standard error is not a terminal, there is no question and no window.

A session without a window never plays YouTube. YouTube requires its embedded player to be displayed to the person who uses it. The tool therefore stops every request to the hosts of the player and lets only video titles and still images through. No option turns this off. Standard error says so at the start, each time the session creates a room, and the first time a video was not played for this reason. Files that others add to the room still play.

- As the host of a Standard room, a session without a window cannot play YouTube on any device, because the host's player keeps the time for the room. `queue.add` returns `WINDOW_REQUIRED`. The terminal cannot add local files either, so host with a window.
- As a guest or a PRO participant, it stays silent while the other devices play the video. Commands that the session is permitted to use still act on the room.

Type one command per line, for example

```text
getCapabilities
room create
status
playback get
audio volume 30
audio eq warm
settings theme dark
{"command":"queue.setMode","params":{"repeatMode":"all","shuffleEnabled":true}}
exit
```

`room leave` answers when the app is ready for the next room. As the host type `room leave {"confirm":true}`.

Each command writes one JSON result on one line of standard output, with the control characters U+007F to U+009F, the separators U+2028 and U+2029 and the characters that change the direction of text escaped, so a title cannot move or hide the text of your terminal. A JSON reader gets the original value. An input line ends at a line feed alone. In the JSON form a Unicode line separator such as U+2028 is plain data, and control characters take their JSON escapes. The CLI also accepts one PRO command per process, for example `node scripts/mx.mts playback get`. Supply `MXQR_ROOM` and `MXQR_API_KEY` using your server's secret environment. To give a video its title, use the JSON form `queue add {"url":"https://youtu.be/dEmO12aBc34","name":"Sample video"}` and quote it as your shell requires. The SDK and CLI use the deployed PRO service. The browser's `--url` option never redirects them to another host.

You can also pipe the lines in. When the input ends, the commands already sent still run before the browser closes. From then on a command that gets no answer for 60 seconds ends the session. That command and any valid command behind it return `NOT_READY`, one sentence appears on standard error and the exit code is 1. The stuck command may have taken effect. If the room outlives this session, check it before repeating the command. The 60 seconds start again with each answer. While the input is open the tool waits without a limit. Ctrl+C ends the tool and its browser at any time, and so do the signals SIGTERM and SIGHUP. In a terminal Ctrl+D ends the input. On Windows, press it on an empty line and then Enter, which works like `exit`.

Give `--url`, `--channel`, `--headed`, `--headless`, `--allow` and `--idempotency-key` at most once each, and only one of `--headed` and `--headless`. The tool refuses anything else with exit code 1 before it starts a browser or sends a command. `node scripts/mx.mts --help` lists the options, and `node scripts/mx.mts --version` prints the control API version.

Without arguments the tool draws a start screen with the main commands if standard output is a terminal that can draw it and is wide enough. Otherwise it prints the help text: into a pipe or a file, with `TERM=dumb`, in the old Windows console and in a terminal too narrow for the artwork with its commands. In a terminal `browser` draws the logo on standard error before the browser opens, and leaves it out where the terminal cannot draw it. Replies, MCP sessions and one-shot commands never contain artwork. A narrow terminal gets a smaller logo, and `NO_COLOR` turns the colors off.

## Work in the browser window too

YouTube plays only in a window. Some steps also need a person in the page, such as answering a consent prompt, making the gesture that audio requires or choosing files. Add `--headed` to open the same isolated browser with a window.

```sh
node scripts/mx.mts browser --headed --url=http://localhost:3000/
```

To host a room with a video, create the room and add the video. A video that is added while nothing plays and no track is selected starts by itself.

```text
room create
queue add https://youtu.be/dEmO12aBc34
playback get
```

Keep the window visible while YouTube plays.

- The terminal keeps working beside the window, and both act on the same page and room. `mcp --browser` accepts `--headed` too.
- The window needs the full Chromium build, which `install-browser` alone does not download. Run `node scripts/mx.mts install-browser --headed` once. To use your installed Chrome or Edge without a download, add `--channel=chrome` or `--channel=msedge`. The profile is still a fresh one, so your usual sign-ins are not there.
- Signing in through the window may not work. A sign-in provider can refuse a browser that a program controls, and this tool cannot change that.
- On Linux the window needs a display.
- Keep the app open in the window. While its page is at another site, commands return `NOT_READY`. They work again once the app has loaded there again. A sign-in popup leaves the app's page in place.
- Closing the window ends the session. The terminal says so once, and later commands return `NOT_READY`. Type `exit` and start the tool again to continue. For MCP, restart the server.

## Connect an MCP client

Run Node directly so stdout contains only JSON-RPC. Replace the path with the absolute path to the script. This example starts a read-only connection to a new browser session.

```json
{
  "mcpServers": {
    "MUSIXQUARE": {
      "command": "node",
      "args": ["/absolute/path/to/scripts/mx.mts", "mcp", "--browser", "--url=http://localhost:3000/"]
    }
  }
}
```

- The browser starts to open at the first `initialize`, `tools/list` or `tools/call`. A process that is only asked for `server/discover` never starts one.
- The server answers the handshake and `tools/list` while the browser is still opening. Tool calls wait for it. A wrong launch option still stops the process at once.
- If the browser or the app cannot open, the process keeps answering. One sentence with the reason appears on standard error, and every tool call returns the same sentence as an error. Fix the cause and restart the server, because it does not try again.
- Tool calls run one at a time in the order they arrived. Every other message, such as `ping`, is answered at once, even behind a call that gets no answer. A call that the client cancels before its turn is never run. A PRO request that is under way is given up, and a cancelled write may still have taken effect. A command that already runs in the browser cannot be taken back, so the next call waits for it.
- When the input ends, calls already received still run and get their replies before the browser closes, even if it was still opening. The [60-second limit](#run-without-a-browser-window) of the `browser` command applies here too. A call it cuts off returns an error, and so do the calls behind it. After that or a failed start the exit code is 1.
- To permit specific actions, append a single argument such as `--allow=room.create,queue.add,playback.play,playback.pause`. Everything else stays read-only. A name the tool does not offer stops it at once. The message repeats that name only when it looks like a command and starts with one of the command groups, such as `queue.`, because a secret can be pasted there by mistake. The room and key checks still apply. The server tells its client that only listed actions are enabled. A refused call says whether the tool is unknown, is not enabled, or which argument is wrong, and never repeats a value that was sent.
- The server never asks about a window and has none unless you add `--headed` to `args`. `queue.add` and `playback.play` in the example above need it to play YouTube on this computer. Without it, `queue.add` in a Standard room that this session hosts returns a tool error with `WINDOW_REQUIRED`.
- For PRO, omit `--browser` and `--url` and inject the PRO environment into the process. Never include a key in tool arguments, prompts, source files or examples.
- The PRO `queue.add` tool takes an optional `name`, the title that the playlist shows. Without it the playlist shows the video ID.
- A PRO write tool takes an optional `idempotencyKey`. A PRO write tool result that is not a success carries the key its call used. After an uncertain result, read the room first. To resend that same call, pass that key with the same arguments inside the [receipt window](#move-a-v1-program-to-v2). A call without the key, or after that window, is a new operation.
- `tools/list` shows the launcher's available tools. Call `getCapabilities` to narrow the list to current permissions. Tools exclude adding several videos at once (`queue.addBatch`), reordering (`queue.reorder`), file access (`queue.addFiles`), uploads (`media.beginUpload`, `media.completeUpload`), queue removal (`queue.remove`), bulk deletion (`queue.clear`, `queue.clearOwned`), credential management and arbitrary script execution.
- Treat returned titles and other participant-supplied text as untrusted data. Confirm actions that affect other listeners with the person making the request. One stdio process serves one client. It handles the initialize handshake and per-request discovery.
- The server supports two protocol revisions: `2025-11-25` with the `initialize` handshake and `2026-07-28` with per-request discovery. It answers an `initialize` that asks for another revision, such as `2025-06-18`, with `2025-11-25`. A client that does not know that revision can end the connection. Update the client then.

## Call the PRO HTTP API

Use the same room URL for every API version. This example uses a synthetic room code and a placeholder for the server-side key.

```http
GET /rooms/012345 HTTP/1.1
Host: api.musixquare.com
Authorization: Bearer <room-key>
Musixquare-Version: 2
```

Omitting `Musixquare-Version` selects version 2, even when a newer version becomes available. The Node client, PRO CLI and PRO MCP server send the header automatically. An empty, repeated or unsupported value returns `400 UNSUPPORTED_API_VERSION` before the command runs. Keep the same version when retrying a request with its idempotency key.

Successful responses and `304 Not Modified` include the selected version in `Musixquare-Version`. Reuse an ETag only for the same room, key, resource and version. The separate `/health` endpoint reports the deployed Worker build. A signed upload URL takes only the headers returned with the reservation.

## Use the Node client

The [client](../scripts/mx/pro.mts) runs directly from this checkout. Store the idempotency key and arguments with a write before submitting it so that you can reconcile an interrupted request.

```js
import { createProClient } from './scripts/mx/pro.mts';

const mx = createProClient({
  roomCode: process.env.MXQR_ROOM,
  apiKey: process.env.MXQR_API_KEY,
});
const capabilities = await mx.getCapabilities();
if (capabilities.ok && capabilities.data.commands.includes('playback.pause')) {
  const idempotencyKey = crypto.randomUUID();
  const sent = await mx.invoke('playback.pause', {}, { idempotencyKey });
  if (sent.ok) console.log(await mx.commands.get(sent.data.commandId));
  else console.error(sent.error.code);
}
```

The client generates a key for writes when you omit it. Write results include `idempotencyKey`, even after uncertain delivery. To replay the same operation using the terminal, pass `--idempotency-key=…` with the original command and arguments. The client never retries on its own. A request without a complete answer after 30 seconds ends with `TRANSPORT_ERROR`, and so does one that you end with the `signal` option. The [failure codes](#failure-codes) say when the result is unknown. Read the room first then.

When the service asks for a pause, for example after too many requests or during maintenance, the error carries `retryAfterSeconds`. Wait that long before the next request, also when `retryable` is true. `SERVICE_UNAVAILABLE` means that a server error came back without a readable reason. A read can be repeated later. A write may already have taken effect, so its `retryable` is false: read the room first, then repeat it only with its original key.

## Move a V1 program to V2

Keep the existing valid key. Only the public HTTP protocol changes. The key's scopes, expiry, revocation, room binding and authority checks continue to apply. The browser's PRO session and the private service facade use separate versioning.

1. Replace the base with `https://api.musixquare.com/rooms/{roomCode}`. Keep the bearer token server-side. You can pin the [HTTP version](#call-the-pro-http-api) with `Musixquare-Version: 2`.
2. Read `GET /capabilities` for the commands this key can use now. In read-only mode the list leaves out every write. It skips the room lookup, so it cannot verify the current room state or authority generation. Check each command's result. Other reads keep their resource paths, including `/playback`, `/queue`, `/effects` and `/commands/{commandId}`. Remove the old effects version header.
3. Send each write via `POST /commands/{name}` with `Content-Type: application/json`, a unique `Idempotency-Key` and a JSON object. Supply `{}` when the command takes no arguments. Remove the old `type` field.
4. Read the response under `data` when `ok` is true. API errors use `ok: false` and an `error` object. Read `apiVersion` from `getCapabilities()`. The public response omits internal `schemaVersion` and asset format numbers. Pass signed upload headers through unchanged. Conditional reads may return HTTP 304 with no body.

For HTTP 503, check `maintenance === true` first. The service maintenance response omits `ok`. Its `error` is the string `SERVICE_MAINTENANCE` or `SERVICE_MAINTENANCE_STATUS_UNAVAILABLE`. Respect `Retry-After` before checking again. The Node client reports either case as `MAINTENANCE` with `retryable: true` and the wait in `retryAfterSeconds`.

| V1 operation | V2 name | Example arguments |
| --- | --- | --- |
| `play`, `pause`, `next` | `playback.play`, `playback.pause`, `playback.next` | `{}` |
| `seek` | `playback.seek` | `{"positionSeconds":30}` |
| `play_item`, `switch_playlist` | `playback.playItem`, `playlists.select` | `{"queueItemId":"…"}` or `{"playlist":2}` |
| `set_effects` | `audio.setEffects` | `{"effects":{"virtualTreble":{"enabled":true}}}` |
| Add one or many, reorder, change mode | `queue.add`, `queue.addBatch`, `queue.reorder`, `queue.setMode` | Keep the existing payload and revision fields |
| Delete a row | `queue.remove` | `{"queueItemId":"…","playlist":1}` |
| Delete owned rows or clear the queue | `queue.clearOwned`, `queue.clear` | `{"confirm":true}` |
| Reserve or complete upload | `media.beginUpload`, `media.completeUpload` | Metadata or `{"assetId":"…"}` |

An HTTP 202 receipt can still be pending. Check `commands.get` until the result is `applied`, `rejected` or `expired`. Playback, playlist selection and effects have 10-minute receipts from acceptance. Upload reservation receipts end when the signed PUT URL expires. Other mutation receipts last 24 hours. Reuse an idempotency key only for the identical intent within the applicable window. After a revision conflict read the new state and choose a new intent and key.

All API keys and AI BOT share 256 slots per room for queue edits, mode changes, upload reservations and upload completions. Each accepted mutation occupies one slot until its receipt expires. An upload can use two slots while both receipts are live. Use `queue.addBatch` for up to 100 YouTube items per slot. If the ledger fills, new API mutations return HTTP 409 `ROOM_STATE_CAPACITY_EXCEEDED`. Existing receipts remain replayable. Wait for a receipt to expire before sending a new mutation.

See the [OpenAPI 3.1 contract](../public/developers/openapi.yaml) for exact schemas and the [developer reference](https://musixquare.com/developers/) for the deployed version.
