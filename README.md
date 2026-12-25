# LitePulse

LitePulse records your games on Windows, finds your kills, deaths and wins, and saves the good moments as clips. It's free and open source.

**[Website and download](https://litepulse.litesuite.fyi)**

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="pictures/clips-dark.webp" />
  <img src="pictures/clips.webp" alt="The library of LitePulse, with clips called Triple kill, Double kill and Quad kill" />
</picture>

- **Only the games you play.** LitePulse records the ones you add and ignores everything else.
- **Full recordings.** They start with the game and stop when you close it.
- **Auto-clips.** You choose what's worth a clip, such as kills in a row, deaths or the end of a match.
- **A clip key.** `F8` saves the last 30 seconds. You can change the key and the length.
- **An in-game overlay.** It tells you for a few seconds that recording has started, or that your clip key worked.
- **An editor.** Every highlight is on the timeline. Pick one and trim it, or join several.
- **Montages.** Put your best clips together and add a song in the background.
- **Copy for Discord.** One click makes a clip small enough for Discord. Then just paste it.
- **Only the sound you want.** Leave out music or any other app, and keep the game and your friends.
- **A storage limit.** When it's full, your oldest videos are deleted. Starred ones always stay.
- **Automatic updates.** New versions install themselves while you're not playing.

LitePulse only records. It never changes how your game plays or gets in its way. There's no account, and your videos are never uploaded.

## Supported games

| Game                      | What LitePulse finds                          |
| ------------------------- | --------------------------------------------- |
| VALORANT                  | Kills, deaths and assists                     |
| Counter-Strike 2 (beta)   | Kills, deaths and assists                     |
| Escape from Tarkov (beta) | Kills and deaths                              |
| League of Legends (beta)  | Kills, deaths and assists                     |
| Teamfight Tactics (beta)  | Won and lost rounds, and the end of the match |
| Aimlabs (beta)            | The start of each task                        |

More are on the way.

## Install

You need Windows 10 or 11.

1. Download `LitePulse-Setup` from the [latest release](https://github.com/LiteSuite/LitePulse/releases/latest).
2. Run it. Windows warns you about apps it doesn't know yet. Choose **More info**, then **Run anyway**.
3. Add the games you play under **Settings > Games**.

LitePulse starts with Windows and waits next to the clock until you play. Your clips are normal MP4 files in `Videos\LitePulse`.

On Windows 10, LitePulse records the whole screen that the game is on, so other things on it can end up in a video too.

## Help

If something doesn't work, [open an issue](https://github.com/LiteSuite/LitePulse/issues). To build LitePulse yourself or to add a game, see [CONTRIBUTING.md](CONTRIBUTING.md).

## License

LitePulse is open source, under the [MIT license](LICENSE). It comes with [FFmpeg](https://ffmpeg.org), under the [GPL version 3](https://www.gnu.org/licenses/gpl-3.0.html), and with the font [Figtree](https://github.com/erikdkennedy/figtree), under the [SIL Open Font License](https://openfontlicense.org).

LitePulse isn't endorsed by Riot Games and doesn't reflect the views or opinions of Riot Games or anyone officially involved in producing or managing Riot Games properties. Riot Games, and all associated properties are trademarks or registered trademarks of Riot Games, Inc.

LitePulse isn't endorsed by or affiliated with Valve. Counter-Strike is a trademark of Valve Corporation.

LitePulse isn't endorsed by or affiliated with Battlestate Games. Escape from Tarkov is a trademark of its owner.

LitePulse isn't endorsed by or affiliated with Statespace. Aimlabs is a trademark of State Space Labs, Inc.
