# LitePulse

LitePulse records VALORANT on Windows, finds your kills and deaths, and turns them into clips.

![The editor, with the kills and deaths of a match on the timeline](docs/editor.png)

- **Full recordings.** They start when the game opens and stop when it closes.
- **Auto-clips.** You choose what's worth a clip: kills in a row, headshots only, deaths, assists, and how much to keep before and after.
- **A clip hotkey.** `F8` saves the last 30 seconds. You can change the key and the length.
- **An in-game overlay.** It tells you for a few seconds that recording has started. It doesn't show in exclusive full screen.
- **An editor.** Every kill is on the timeline. Pick one to make a clip of it, or join several.
- **A storage limit.** When it's full, your oldest videos are deleted. Starred ones are always kept.
- **Automatic updates.** New versions install themselves while you're not playing.

Your videos stay on your computer. LitePulse doesn't upload anything, and only goes online to look for a new version.

## Install

You need Windows 10 or 11, 64-bit.

1. Download `LitePulse-Setup` from the [latest release](https://github.com/KevinLe563/LitePulse/releases/latest).
2. Run it. It isn't signed, so Windows warns you about it. Choose **More info**, then **Run anyway**.

LitePulse starts with Windows and waits next to the clock until you play. When no game is running, it updates itself in the background, or shows a button for that if its window is open. You can turn these off under **Settings > General**.

Your videos are normal MP4 files in `Videos\LitePulse`.

### What it records

On Windows 11, LitePulse records the game's window and nothing else. On Windows 10, it records the whole screen that the game is on, because Windows 10 draws a yellow border around any window that is being recorded. The same goes for 120 fps on Windows 11 before version 24H2, which can only record windows at 60 fps. You can change this under **Settings > Video & audio > Capture**.

## How it finds kills

LitePulse looks at its own recording five times a second. The kill feed in the top right corner puts a yellow frame around your own kills and deaths, and that frame is what it looks for. It doesn't read any text, so your game can be in any language.

It never touches the game: it doesn't open the game's process, read its memory, change its files or talk to Riot's servers.

Good to know:

- The kill feed has to be visible, and the recording at least 720p.
- Warm-up kills in deathmatch count too.
- Assists are only found in team modes.
- If Riot changes the look of the kill feed, LitePulse may miss kills until it is updated.

## Development

You need Node.js 22.12 or newer.

```bash
npm install
```

```bash
npm run ffmpeg
```

```bash
npm run dev
```

| Command                  | What it does                                                  |
| ------------------------ | ------------------------------------------------------------- |
| `npm run ffmpeg`         | Downloads the FFmpeg for Windows that is shipped with the app |
| `npm run dev`            | Starts the app and follows changes to the window              |
| `npm test`               | Tests everything that works without a window                  |
| `npm run test:e2e`       | Tests the real app with a pretend game                        |
| `npm run test:installed` | Tests an installed app on Windows, see `windows.yml`          |
| `npm run test:update`    | Lets the installed app update itself                          |
| `npm run package`        | Builds the installer into `dist`                              |
| `npm run format`         | Formats the code and fixes what it can                        |

To try the app without VALORANT, set `LITEPULSE_TEST_GAME` to the path of a text file that holds the path of a gameplay video. The "game" is open for as long as that text file exists. This also works on Linux, with `LITEPULSE_FFMPEG` set to an FFmpeg of version 9.1 or newer.

The Windows workflow builds the installer and tries it out. It also prints how much of the processor and the memory the app uses. To try changes that aren't released yet, open its latest run under **Actions** and download **LitePulse-Setup**. GitHub keeps it for a week.

To publish a version, set its number in `package.json` and push that. Then create a release on the Releases page, with a new tag such as `v0.2.0`. It stays a pre-release for a few minutes, until all tests have passed on Windows and the installer is there. After that, the app updates itself to it.

Updates come from the releases of the repository in `package.json`. If you publish a version of your own, change that, and [register it with Riot](https://developer.riotgames.com/docs/valorant) first. Riot wants that for every product for its players.

### Where things are

| Folder               | What is in it                                                       |
| -------------------- | ------------------------------------------------------------------- |
| `src/main/recording` | Watches for the game and records it                                 |
| `src/main/ffmpeg`    | Commands for FFmpeg: capture, encoders, cutting, joining            |
| `src/main/games`     | Finds events in the picture, one folder per game                    |
| `src/main/library`   | Videos on the disk, the storage cap, saving clips                   |
| `src/main/windows`   | Finds the game's window through the Windows API                     |
| `src/renderer`       | The window: library, editor, settings                               |
| `src/shared`         | Used by both sides: settings, rules for clips, the API between them |

To support another game, add it to `src/shared/games.ts` and `src/shared/settings.ts`, and give it a detector in `src/main/games`. It then gets its own page in the settings.

## Licences

LitePulse is open source, under the [MIT licence](LICENSE).

It comes with [FFmpeg](https://ffmpeg.org) 9.1, built by [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) and licensed under the [GPL version 3](https://www.gnu.org/licenses/gpl-3.0.html). It is a separate program that LitePulse starts. Its licence, and where to get its source code, are in `resources\ffmpeg` of the installed app.

The font is [Figtree](https://github.com/erikdkennedy/figtree), under the [SIL Open Font License](https://openfontlicense.org).

LitePulse isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
