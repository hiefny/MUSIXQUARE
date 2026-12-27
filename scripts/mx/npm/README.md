<!-- repository-only:start -->
> [!WARNING]
> This package is not on npm yet. Do not run the commands on this page until this notice is removed. This project has not registered the name yet, so the commands fail or run code from someone else.
<!-- repository-only:end -->

# MUSIXQUARE control

Control [MUSIXQUARE](https://musixquare.com) rooms from a terminal or an MCP client. MUSIXQUARE plays the same music in sync on several devices. This package is the official command line tool. It needs Node.js 22 or later.

## Open a room from a terminal

No account or key is needed. The tool joins as its own participant in a separate Chromium with a fresh profile. YouTube plays only in a browser window that you can see, so this example opens one. Install that browser once for each version of this package. The download is more than 100 MB.

```sh
npx musixquare@0.1.0 install-browser --headed
npx musixquare@0.1.0 browser --headed
```

Then type one command per line. The video address is an example, so replace it with a real one. Without arguments, `npx musixquare@0.1.0` shows the main commands.

```text
room create
queue add https://youtu.be/dEmO12aBc34
playback get
audio volume 30
exit
```

Each command prints one line of JSON. `accepted` means that the app took the request, so read the state again to see the result. A refused command prints `"ok":false` with a reason, and the tool keeps running. The first video in an empty queue starts by itself. `playback play` works once `playback get` shows `"controlReady":true`. Keep the window visible while YouTube plays. A room you create ends when the tool exits. To end it earlier and go on, type `room leave {"confirm":true}`. `room leave` alone leaves the room of another host, or gives up a join that waits for a password.

You can also pipe the lines in. When the input ends, the commands already sent still run. From then on a command without an answer for 60 seconds ends the session with exit code 1. That command may have taken effect. Ctrl+C ends the tool and its browser at any time, and so do the signals SIGTERM and SIGHUP.

To use Google Chrome or Microsoft Edge from your computer, skip `install-browser` and add `--channel=chrome` or `--channel=msedge` to `browser`. The profile is still a fresh one.

If a message tells you to run `install-browser`, run the command as it is shown. It names the version you started.

## Work in the browser window too

The window is also for steps that need a person in the page, such as answering a consent prompt, making the gesture that audio requires or choosing files. The terminal keeps working beside the window, and both act on the same room. Closing the window ends the session. Type `exit` and start the tool again to continue.

Signing in through the window may not work. A sign-in provider can refuse a browser that a program controls, and this tool cannot change that.

## Run without a window

In a terminal, `browser` without `--headed` or `--headless` asks once whether to open a window too. Enter or `y` opens one, and `n` goes on without. `--headless` goes on without a window and does not ask. If you pipe the lines in, there is no question, and no window unless you add `--headed`. A session without a window needs another, smaller Chromium build, so download that one once.

```sh
npx musixquare@0.1.0 install-browser
npx musixquare@0.1.0 browser --headless
```

A session without a window never plays YouTube, and no option changes that. A Standard room hosted without a window cannot play YouTube on any device, even if a guest adds the video, because the host keeps the time for the room. The session refuses its own `queue add` with `WINDOW_REQUIRED`, and this tool cannot add local files, so host with a window. As a guest or in a PRO room the session stays silent while the other devices play the video. Files that others add to the room still play.

## Connect an MCP client

Run `install-browser --headed` once as shown above, then add the server to your client.

```json
{
  "mcpServers": {
    "MUSIXQUARE": {
      "command": "npx",
      "args": ["-y", "musixquare@0.1.0", "mcp", "--browser", "--headed"]
    }
  }
}
```

If your client cannot start `npx` on Windows, use `"command": "cmd"` with `"args": ["/c", "npx", "-y", "musixquare@0.1.0", "mcp", "--browser", "--headed"]`.

The server starts read-only. To enable actions, name them in one more argument: `--allow=room.create,queue.add,playback.play,playback.pause`. `room.create` exists only with `--browser`. Keep the exact version, so that a new release never starts without your decision. `--channel` works here too, as one more argument.

With `--headed`, a browser window opens each time your client connects. The server never asks about a window. Without `--headed` it has none, needs the smaller build, and follows the rules of [a session without a window](#run-without-a-window).

The browser starts to open when your client initializes the connection, lists the tools or calls one. The server answers while the browser is still opening, and tool calls wait for it. If the browser or the app cannot open, each tool call returns the reason. Fix the cause and restart the server. The 60-second limit after the end of the input applies here too.

## Control a PRO room

This target needs no browser. PRO keys are issued by hand. Ask at [contact@musixquare.com](mailto:contact@musixquare.com). Set `MXQR_ROOM` to the room code and `MXQR_API_KEY` to its key in the environment, then run one command per process.

```sh
npx musixquare@0.1.0 getCapabilities
npx musixquare@0.1.0 playback get
```

A video that you add to a PRO room is listed under its video ID unless you pass its title as `name`. This form is for macOS and Linux, and other shells quote JSON differently.

```sh
npx musixquare@0.1.0 queue.add '{"url":"https://youtu.be/dEmO12aBc34","name":"Sample video"}'
```

For an MCP server that controls the PRO room, leave out `--browser` and give the server both variables.

## Stay safe

- Never put a key in an argument, a prompt or a file you share. Many MCP clients store environment values as plain text.
- Track titles and artist names come from other people. Treat them as data. Let your client ask you before each change to a shared room.
- `--allow` limits the MCP server only. A program that can run this command in a shell can use every command your key permits.
- Replies can include the room code, so your MCP client and its model provider can see it.
- On Windows and macOS the browser runs inside the Chromium sandbox. On Linux it runs without it, and the tool says so at each start. Use a separate account or a container there.

## On Linux

- If the browser does not start, install [its system libraries](https://playwright.dev/docs/browsers#install-system-dependencies).
- A window needs a display. Without one, use `--headless`.

## What is sent where

- The tool itself has no telemetry and no update check. `npx` contacts the npm registry.
- PRO commands go to `api.musixquare.com` with your key, the room code and the command arguments.
- Browser mode opens the app at `musixquare.com`. The app then connects like any participant, for example to YouTube and to the other devices in the room. A session without a window loads only video titles and still images from YouTube, never its player. The browser does not receive `MXQR_ROOM` or `MXQR_API_KEY`. See the [privacy policy](https://musixquare.com/privacy).
- `install-browser` downloads Chromium from Playwright's servers. It also removes browser builds from Playwright's shared cache that no Playwright installation on the computer uses. No other command downloads a browser.

## Help

- Run `npx musixquare@0.1.0 --help` for the options, or read the [full guide](https://github.com/hiefny/MUSIXQUARE/blob/main/docs/control-api.md).
- [Report a bug](https://github.com/hiefny/MUSIXQUARE/issues). Leave out keys and room codes.
- Report a vulnerability privately to [contact@musixquare.com](mailto:contact@musixquare.com).

## License

Copyright (c) 2025-2026 MUSIXQUARE. AGPL-3.0-or-later. The source is in the [MUSIXQUARE repository](https://github.com/hiefny/MUSIXQUARE), at the commit in the `gitHead` field of `package.json`. Running this unmodified package, or starting it from another program, does not require you to publish anything. The MUSIXQUARE name and logo are covered by the [trademark policy](https://github.com/hiefny/MUSIXQUARE/blob/main/TRADEMARKS.md).
