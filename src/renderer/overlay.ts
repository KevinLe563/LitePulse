/** Tells the player for a few seconds, on top of the game, that it is being recorded. */

import '@fontsource-variable/figtree/index.css'
import './overlay.css'

const wanted = new URLSearchParams(location.search)
const find = (selector: string) => document.querySelector(selector) as HTMLElement

find('body').dataset.corner = `${wanted.get('corner')}`
find('strong').textContent = `Recording ${wanted.get('name')}`
find('kbd').textContent = wanted.get('hotkey')
find('p').hidden = !wanted.get('hotkey')

// The animation also decides how long all of this is there.
find('main').addEventListener('animationend', () => window.close())
addEventListener('pointerdown', () => window.close())
