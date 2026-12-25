# Contributing

You need Node.js 22.15 or newer.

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

To try the app without a game, set `LITEPULSE_TEST_GAME` to the path of a text file that holds the path of a gameplay video. The "game" is open for as long as that text file exists. It is VALORANT, unless the second line of the file says `cs2`, `tarkov`, `league`, `tft` or `aimlabs`. This also works on Linux, with `LITEPULSE_FFMPEG` set to an FFmpeg of version 9.1 or newer, but without the sound of the computer.

The Windows workflow builds the installer and tries it out. To try changes that aren't released yet, open its latest run under **Actions** and download **LitePulse-Setup**. GitHub keeps it for a week. The app can only download games from a release. So start it, copy the files in `games` to `%APPDATA%\LitePulse\games`, and then add your games.

## Where things are

| Folder               | What is in it                                                       |
| -------------------- | ------------------------------------------------------------------- |
| `src/main/recording` | Watches for the game and records it                                 |
| `src/main/ffmpeg`    | Commands for FFmpeg: capture, encoders, cutting, joining            |
| `src/main/games`     | Finds events, one folder per game                                   |
| `src/main/library`   | Videos on the disk, the storage limit, saving clips and montages    |
| `src/main/windows`   | Asks Windows for a game's window, folder, icon and sound            |
| `src/renderer`       | The window: library, editor, montages, settings                     |
| `src/shared`         | Used by both sides: settings, rules for clips, the API between them |
| `site`               | The website, which isn't part of the app                            |

## Adding a game

LitePulse never opens a game's process, reads its memory or changes its files, because anti-cheat software watches for that. Please keep it that way. Some games have an official way to tell other programs what happens in them, which is better than any other. For Counter-Strike 2, that takes a small file of our own in the game's folder. The `connect` function of its pack puts it there.

1. Describe the game in `src/shared/games.ts`, and add its ID to `src/shared/settings.ts`. It then shows up in the settings.
2. Choose a drawing for it in `src/renderer/components/GameIcon.tsx`. Players see it until they install the game, which then has its real icon.
3. Give it a folder in `src/main/games`. Its `index.ts` exports a `GamePack` with a detector, which gets one part of the picture a few times a second and returns what has happened.

The build turns each of these folders into one file in `dist/games`. The app downloads them from the release of its own version, so a game costs nothing for those who don't play it.

## Publishing a version

Set its number in `package.json` and push that. Then create a release on the Releases page, with a new tag such as `v0.4.0`. It stays a pre-release for a few minutes, until all tests have passed on Windows, and the installer and the files for the games are there. After that, the app updates itself to it.

Updates and games come from the releases of the repository in `package.json`. If you publish a version of your own, change that, and register it with Riot first, for [VALORANT](https://developer.riotgames.com/docs/valorant), [League of Legends](https://developer.riotgames.com/docs/lol) and [Teamfight Tactics](https://developer.riotgames.com/docs/tft). Riot wants that for every product for its players.

The FFmpeg in the installer is version 9.1, built by [gyan.dev](https://www.gyan.dev/ffmpeg/builds/). Its license, and where to get its source code, are in `resources\ffmpeg` of the installed app.

## The website

The pages are in `site/public`, in plain HTML and CSS. There is nothing to build. To see them the way Cloudflare serves them, run this in `site`:

```bash
npx wrangler dev
```

They are online at [litepulse.litesuite.fyi](https://litepulse.litesuite.fyi). Cloudflare updates them with every push to `master`. For that, the repository is connected to Cloudflare under **Workers & Pages**, with the name `litepulse`, the branch `master` and the root directory `site`.
