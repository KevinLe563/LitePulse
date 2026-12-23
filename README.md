# LitePulse

LitePulse records VALORANT on Windows. It starts when the game opens, finds your kills and deaths, and turns them into clips.

![The editor, with a line that goes up at every kill and down at every death](docs/editor.png)

- **Full recordings.** From the moment the game opens until it closes, with nothing to press.
- **Clips by themselves.** You decide which moments are worth one: how many kills in a row, only headshots, deaths, assists, and how many seconds before and after.
- **Clips whenever you want.** `F8` saves the last 30 seconds. The key and the length can be changed.
- **An editor for long recordings.** Every kill is on the timeline. Cut one out, or join several into one clip.
- **A storage cap.** When it is full, the oldest videos are deleted to make room. Videos with a star are never deleted.

## Install

LitePulse needs Windows 10 or 11, 64-bit.

1. Download the installer from the **Releases** page.
2. Run it. It is not signed, so Windows warns about it. Choose **More info**, then **Run anyway**.

Changes that are not released yet are under **Actions**: open **Windows**, then the latest run with a green check, and download **LitePulse-Setup**. GitHub keeps it for a week. After that, **Run workflow** builds a new one.

LitePulse then waits next to the clock. Videos go to `Videos\LitePulse`, as ordinary MP4 files that you can copy, move and delete as you like.

On Windows 11 it records the window of the game and nothing else. On Windows 10 it records the whole screen that the game is on, because that version draws a yellow border around a window that is being recorded. The same goes for 120 frames per second on Windows 11 before version 24H2, where windows can only be recorded at 60. You can change this in the settings.

## How it finds kills

LitePulse looks at its own recording, five times a second. The kill feed in the top right corner puts a yellow frame around your own kills and deaths, and that frame is what it looks for. It doesn't read any text, so the language of the game makes no difference.

It never touches the game: it does not open the game's process, read its memory, change its files or talk to Riot's servers.

A few things follow from that:

- The kill feed has to be visible, and the recording at least 720p.
- Kills in the warm-up of a deathmatch count like any others.
- Assists are only found in modes with teams.
- A change to the look of the kill feed can break it until LitePulse is updated.

## Before you share it

Riot wants every product for its players to be [registered](https://developer.riotgames.com/docs/valorant). Do that before you give LitePulse to others.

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
| `npm run package`        | Builds the installer into `dist`                              |
| `npm run format`         | Formats the code and fixes what it can                        |

To try the app without VALORANT, set `LITEPULSE_TEST_GAME` to the path of a text file that holds the path of a gameplay video. The "game" is open for as long as that text file exists. This also works on Linux, with `LITEPULSE_FFMPEG` set to an FFmpeg of version 9.1 or newer.

The Windows workflow builds the installer and tries it out. It runs for changes that only Windows can test, and by hand.

To publish a version, set its number in `package.json` and push that. Then create a release on the Releases page, with a new tag such as `v0.2.0`. The Windows workflow adds the installer once all tests have passed, which takes a few minutes.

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

To support another game, add it to `src/shared/games.ts` and give it a detector in `src/main/games`.

## Licences

LitePulse comes with [FFmpeg](https://ffmpeg.org) 9.1, built by [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) and licensed under the [GPL version 3](https://www.gnu.org/licenses/gpl-3.0.html). It is a separate program that LitePulse starts. Its licence, and where to get its source code, are in `resources\ffmpeg` of the installed app.

LitePulse isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
