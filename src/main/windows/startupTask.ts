import { setTimeout as sleep } from 'node:timers/promises'
import koffi from 'koffi'
import { ask, check, guid, method } from './objects.ts'

/** The name of the task in `build/AppxManifest.xml`. */
const TASK = 'LitePulse'
const CLASS = 'Windows.ApplicationModel.StartupTask'
const TASKS = guid('EE5B60BD-A148-41A7-B26E-E8B88A1E62F8')
const PROGRESS = guid('00000036-0000-0000-C000-000000000046')
const DONE = 1
/** Milliseconds. */
const STEP = 10
const TIMEOUT = 5000

/** What Windows says about the task. It is new until LitePulse has turned it on. */
const STATES = ['new', 'turnedOff', 'on', 'forbidden', 'on'] as const
export type StartupState = (typeof STATES)[number]

/** How Windows starts an app from the Store: with a task that the app asks it for. */
export class StartupTask {
  private readonly task: unknown

  static async load(): Promise<StartupTask> {
    const { runtime } = StartupTask
    const name = runtime.createString(TASK)
    return new StartupTask(await finish(ask(runtime.getTask, runtime.getTasks(), name), 'object'))
  }

  private constructor(task: unknown) {
    this.task = task
  }

  get state(): StartupState {
    return STATES[ask<number>(StartupTask.runtime.getState, this.task)]
  }

  /** Doesn't change anything if the player has turned it off in Windows. */
  async enable(): Promise<StartupState> {
    return STATES[await finish<number>(ask(StartupTask.runtime.enable, this.task), 'number')]
  }

  disable(): void {
    StartupTask.runtime.disable(this.task)
  }

  private static loaded: ReturnType<typeof loadRuntime> | undefined
  static get runtime() {
    StartupTask.loaded ??= loadRuntime()
    return StartupTask.loaded
  }
}

/** Waits for something that Windows does in the background. */
async function finish<Result>(operation: unknown, kind: 'object' | 'number'): Promise<Result> {
  const { getProgress, getStatus, getObject, getNumber } = StartupTask.runtime
  const progress = ask(getProgress, operation, PROGRESS)
  for (let time = 0; ask(getStatus, progress) !== DONE; time += STEP) {
    if (time >= TIMEOUT) throw new Error("Windows didn't answer")
    await sleep(STEP)
  }
  return ask(kind === 'object' ? getObject : getNumber, operation)
}

function loadRuntime() {
  const combase = koffi.load('combase.dll')
  const create = combase.func(
    'int32_t __stdcall WindowsCreateString(const char16_t *text, uint32_t length, _Out_ void **string)',
  )
  const getFactory = combase.func(
    'int32_t __stdcall RoGetActivationFactory(void *name, const void *interface, _Out_ void **factory)',
  )
  const createString = (text: string) => {
    const string = [null]
    check('WindowsCreateString', create(text, text.length, string))
    return string[0]
  }
  return {
    createString,
    getTasks: () => {
      const factory = [null]
      check('RoGetActivationFactory', getFactory(createString(CLASS), TASKS, factory))
      return factory[0]
    },
    // IStartupTaskStatics
    getTask: method(7, 'GetAsync', 'void *name', '_Out_ void **operation'),
    // IStartupTask
    enable: method(6, 'RequestEnableAsync', '_Out_ void **operation'),
    disable: method(7, 'Disable'),
    getState: method(8, 'get_State', '_Out_ int32_t *state'),
    // IAsyncInfo and IAsyncOperation
    getProgress: method(0, 'QueryInterface_Async', 'const void *interface', '_Out_ void **info'),
    getStatus: method(7, 'get_Status', '_Out_ int32_t *status'),
    getObject: method(8, 'GetResults_Object', '_Out_ void **object'),
    getNumber: method(8, 'GetResults_Number', '_Out_ int32_t *number'),
  }
}
