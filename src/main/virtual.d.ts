/** Made by `scripts/gamePacks.ts`. */
declare module 'virtual:game-packs' {
  const files: Record<import('../shared/games.ts').GameId, import('./games/packs.ts').PackFile>
  export default files
}
