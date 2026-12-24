import { resolve } from 'node:path'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'electron-vite'
import type { Plugin } from 'vite'
import { gamePacks } from './scripts/gamePacks.ts'

/** Lets the pages load nothing but the app's own files and videos. */
const CONTENT_SECURITY_POLICY = "default-src 'self'; img-src 'self' data: media:; media-src media:"

/** Only in the finished app, because the development server needs scripts inside the page. */
const contentSecurityPolicy: Plugin = {
  name: 'content-security-policy',
  apply: 'build',
  transformIndexHtml: () => [
    {
      tag: 'meta',
      attrs: { 'http-equiv': 'Content-Security-Policy', content: CONTENT_SECURITY_POLICY },
      injectTo: 'head-prepend',
    },
  ],
}

export default defineConfig({
  main: {
    build: {
      rollupOptions: { input: { index: resolve('src/main/index.ts') } },
      license: { fileName: 'licenses.md' },
    },
    plugins: [gamePacks()],
  },
  preload: {
    build: {
      rollupOptions: {
        input: {
          ui: resolve('src/preload/ui.ts'),
          microphone: resolve('src/preload/microphone.ts'),
        },
        // Sandboxed preload scripts have to be CommonJS.
        output: { format: 'cjs', entryFileNames: '[name].cjs' },
      },
    },
  },
  renderer: {
    root: 'src/renderer',
    build: {
      rollupOptions: {
        input: {
          index: resolve('src/renderer/index.html'),
          overlay: resolve('src/renderer/overlay.html'),
          microphone: resolve('src/renderer/microphone.html'),
        },
      },
      license: { fileName: 'licenses.md' },
    },
    plugins: [react(), contentSecurityPolicy],
  },
})
