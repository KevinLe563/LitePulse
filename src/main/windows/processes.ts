import koffi from 'koffi'
import type { Process } from '../recording/soundApps.ts'

const SNAPSHOT_PROCESSES = 0x2

/** Lists the programs that are running. This doesn't open any of them. */
export function createProcessList(): () => Process[] {
  const kernel32 = koffi.load('kernel32.dll')
  const processEntry = koffi.struct('PROCESSENTRY32W', {
    dwSize: 'uint32_t',
    cntUsage: 'uint32_t',
    th32ProcessID: 'uint32_t',
    th32DefaultHeapID: 'uintptr_t',
    th32ModuleID: 'uint32_t',
    cntThreads: 'uint32_t',
    th32ParentProcessID: 'uint32_t',
    pcPriClassBase: 'int32_t',
    dwFlags: 'uint32_t',
    szExeFile: koffi.array('char16_t', 260, 'String'),
  })
  const createSnapshot = kernel32.func(
    'intptr_t __stdcall CreateToolhelp32Snapshot(uint32_t flags, uint32_t processId)',
  )
  const firstProcess = kernel32.func(
    'bool __stdcall Process32FirstW(intptr_t snapshot, _Inout_ PROCESSENTRY32W *entry)',
  )
  const nextProcess = kernel32.func(
    'bool __stdcall Process32NextW(intptr_t snapshot, _Inout_ PROCESSENTRY32W *entry)',
  )
  const closeHandle = kernel32.func('bool __stdcall CloseHandle(intptr_t handle)')

  return () => {
    const snapshot = createSnapshot(SNAPSHOT_PROCESSES, 0)
    if (snapshot === -1) throw new Error('Windows did not list the running programs.')
    try {
      const processes: Process[] = []
      const entry = {
        dwSize: koffi.sizeof(processEntry),
        th32ProcessID: 0,
        th32ParentProcessID: 0,
        szExeFile: '',
      }
      let hasMore = firstProcess(snapshot, entry)
      while (hasMore) {
        const { szExeFile: name, th32ProcessID: processId, th32ParentProcessID: parentId } = entry
        processes.push({ name, processId, parentId })
        hasMore = nextProcess(snapshot, entry)
      }
      return processes
    } finally {
      closeHandle(snapshot)
    }
  }
}
