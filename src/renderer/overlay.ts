/** Tells the player something for a few seconds, on top of the game. */

import '@fontsource-variable/figtree/index.css'
import './overlay.css'

const wanted = new URLSearchParams(location.search)
const find = (selector: string) => document.querySelector(selector) as HTMLElement

const clipped = wanted.get('clipped')
find('body').dataset.corner = `${wanted.get('corner')}`
find('main').dataset.message = clipped ? 'clipped' : 'recording'
find('strong').textContent = clipped
  ? `Clipped the last ${clipped} seconds`
  : `Recording ${wanted.get('name')}`
find('kbd').textContent = wanted.get('hotkey')
find('p').hidden = !wanted.get('hotkey')

// The animation also decides how long all of this is there.
find('main').addEventListener('animationend', () => window.close())
addEventListener('pointerdown', () => window.close())
