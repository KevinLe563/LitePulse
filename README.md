# LitePulse

LitePulse records your games on Windows, finds the best moments, and turns them into clips. It supports VALORANT, and League of Legends and Teamfight Tactics as experiments.

![The editor, with the kills and deaths of a match on the timeline](docs/editor.png)

- **Only the games you play.** You download what LitePulse needs for them, and nothing else.
- **Full recordings.** They start when the game opens and stop when it closes.
- **Auto-clips.** You choose what's worth a clip, such as kills in a row, deaths or the end of a match, and how much to keep before and after.
- **A clip hotkey.** `F8` saves the last 30 seconds. You can change the key and the length.
- **An in-game overlay.** It tells you for a few seconds that recording has started. It doesn't show in exclusive full screen.
- **An editor.** Every highlight is on the timeline. Pick one to make a clip of it, or join several.
- **A storage limit.** When it's full, your oldest videos are deleted. Starred ones are always kept.
- **Automatic updates.** New versions install themselves while you're not playing.

Your videos stay on your computer. LitePulse doesn't upload anything, and only goes online for new versions and the games you download.

## Install

You need Windows 10 or 11, 64-bit.

1. Download `LitePulse-Setup` from the [latest release](https://github.com/LiteSuite/LitePulse/releases/latest).
2. Run it. It isn't signed, so Windows warns you about it. Choose **More info**, then **Run anyway**.
3. Download the games you play under **Settings > Games**. That takes a second, and each game has its own settings there.

LitePulse starts with Windows and waits next to the clock until you play. When no game is running, it updates itself in the background, or shows a button for that if its window is open. You can turn these off under **Settings > General**.

Your videos are normal MP4 files in `Videos\LitePulse`.

### What it records

On Windows 11, LitePulse records the game's window and nothing else. On Windows 10, it records the whole screen that the game is on, because Windows 10 draws a yellow border around any window that is being recorded. The same goes for 120 fps on Windows 11 before version 24H2, which can only record windows at 60 fps. You can change this under **Settings > Video & audio > Capture**.

The sound is everything that your computer plays on its default device, and on the one that the game uses if that's a different one. You can add your microphone too. If Windows blocks it, the settings take you to where you can allow it. The sound stays within 25 ms of the picture.

## How it finds highlights

LitePulse never opens a game's process, reads its memory, changes its files or talks to Riot's servers.

### VALORANT

LitePulse looks at its own recording five times a second. The kill feed in the top right corner puts a yellow frame around your own kills and deaths, and that frame is what it looks for. It doesn't read any text, so your game can be in any language.

Good to know:

- The kill feed has to be visible, and the recording at least 720p.
- Warm-up kills in deathmatch count too.
- Assists are only found in team modes.
- If Riot changes the look of the kill feed, LitePulse may miss kills until it is updated.

### League of Legends

During a match, the game tells other programs on the same computer what happens. That is [an official feature](https://developer.riotgames.com/docs/lol#game-client-api). LitePulse asks it once a second, and picks out your own kills, deaths and assists.

This is an experiment. It has found kills in a real match, but hasn't been tested much beyond that.

### Teamfight Tactics

LitePulse looks at its own recording twice a second. Below your portrait in the list of players, the game shows whether your units are still fighting, and then whether they have won or lost. From that, it knows which rounds you have won and lost, and when you win the match or are knocked out. This works in any language too.

This is an experiment. It was right in recordings of whole matches, but nobody has played with it yet. The recording has to be at least 720p.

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
| `npm run test:sound`     | Tests the sound on Windows, see `windows.yml`                 |
| `npm run package`        | Builds the installer into `dist`                              |
| `npm run format`         | Formats the code and fixes what it can                        |

To try the app without a game, set `LITEPULSE_TEST_GAME` to the path of a text file that holds the path of a gameplay video. The "game" is open for as long as that text file exists. It is VALORANT, unless the second line of the file says `league` or `tft`. This also works on Linux, with `LITEPULSE_FFMPEG` set to an FFmpeg of version 9.1 or newer, but without the sound of the computer.

The Windows workflow builds the installer and tries it out. It also prints how much of the processor and the memory the app uses. To check the sound, it records flashes that come with a tone, and compares the recording with when Windows really showed and played them. To try changes that aren't released yet, open its latest run under **Actions** and download **LitePulse-Setup**. GitHub keeps it for a week. The app can only download games from a release. So start it, copy the files in `games` to `%APPDATA%\LitePulse\games`, and then add your games.

To publish a version, set its number in `package.json` and push that. Then create a release on the Releases page, with a new tag such as `v0.3.0`. It stays a pre-release for a few minutes, until all tests have passed on Windows, and the installer and the files for the games are there. After that, the app updates itself to it.

Updates and games come from the releases of the repository in `package.json`. If you publish a version of your own, change that, and register it with Riot first, for [VALORANT](https://developer.riotgames.com/docs/valorant), [League of Legends](https://developer.riotgames.com/docs/lol) and [Teamfight Tactics](https://developer.riotgames.com/docs/tft). Riot wants that for every product for its players.

### Where things are

| Folder               | What is in it                                                       |
| -------------------- | ------------------------------------------------------------------- |
| `src/main/recording` | Watches for the game and records it                                 |
| `src/main/ffmpeg`    | Commands for FFmpeg: capture, encoders, cutting, joining            |
| `src/main/games`     | Finds events, one folder per game                                   |
| `src/main/library`   | Videos on the disk, the storage cap, saving clips                   |
| `src/main/windows`   | Asks Windows for a game's window, its icon and its sound            |
| `src/renderer`       | The window: library, editor, settings                               |
| `src/shared`         | Used by both sides: settings, rules for clips, the API between them |
| `site`               | The website, which isn't part of the app                            |

### Adding a game

1. Describe it in `src/shared/games.ts`, and add its ID to `src/shared/settings.ts`. It then shows up in the settings.
2. Choose a drawing for it in `src/renderer/components/GameIcon.tsx`. Players see it until they install the game, which then has its real icon.
3. Give it a folder in `src/main/games`. Its `index.ts` exports a `GamePack` with a detector, which gets one part of the picture a few times a second and returns what has happened.

The build turns each of these folders into one file in `dist/games`. They aren't part of the app, which only knows their checksums and downloads them from the release of its own version. So a game costs nothing for those who don't play it.

### The website

The pages are in `site/public`, in plain HTML and CSS. There is nothing to build. To see them the way Cloudflare serves them, run this in `site`:

```bash
npx wrangler dev
```

To put them online with every push to `master`, connect the repository to Cloudflare under **Workers & Pages**, with the name `litepulse` and the root directory `site`.

## Licences

LitePulse is open source, under the [MIT licence](LICENSE).

It comes with [FFmpeg](https://ffmpeg.org) 9.1, built by [gyan.dev](https://www.gyan.dev/ffmpeg/builds/) and licensed under the [GPL version 3](https://www.gnu.org/licenses/gpl-3.0.html). It is a separate program that LitePulse starts. Its licence, and where to get its source code, are in `resources\ffmpeg` of the installed app.

The font is [Figtree](https://github.com/erikdkennedy/figtree), under the [SIL Open Font License](https://openfontlicense.org).

LitePulse isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.
