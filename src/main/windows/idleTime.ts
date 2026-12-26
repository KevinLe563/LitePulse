import koffi from 'koffi'

/** Tells for how many seconds the player hasn't touched the mouse or the keyboard. */
export function createIdleTimer(): () => number {
  const info = koffi.struct('LASTINPUTINFO', { cbSize: 'uint32_t', dwTime: 'uint32_t' })
  const lastInput = koffi
    .load('user32.dll')
    .func('bool __stdcall GetLastInputInfo(_Inout_ LASTINPUTINFO *info)')
  const ticks = koffi.load('kernel32.dll').func('uint32_t __stdcall GetTickCount()')

  return () => {
    const last = { cbSize: koffi.sizeof(info), dwTime: 0 }
    if (!lastInput(last)) return 0
    // Both are in milliseconds, and start again at 0 after 49 days.
    return ((ticks() - last.dwTime) >>> 0) / 1000
  }
}
