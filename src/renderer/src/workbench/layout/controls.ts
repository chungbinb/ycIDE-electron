import { useUiLayoutStore } from '../../stores/uiLayoutStore'

export const RECALL_WINDOWS = 'ycide:recall-windows'
export const RESET_ARRANGEMENT = 'ycide:reset-arrangement'

export function recallWindows() {
  window.dispatchEvent(new Event(RECALL_WINDOWS))
}

export function resetLayout(home = false) {
  const store = useUiLayoutStore.getState()
  if (home) recallWindows()
  const id = home ? 'default' : store.profileId
  store.switchLayout(id, true)
  window.dispatchEvent(new CustomEvent(RESET_ARRANGEMENT, { detail: id }))
}

export type CommandState = Readonly<Record<string, boolean>>
export function commandState(
  registered: ReadonlyMap<string, unknown>,
  options: { hasFile: boolean; hasProject: boolean; canBuild: boolean; paused: boolean; compiler: boolean }
): CommandState {
  const { hasFile, hasProject, canBuild, paused, compiler } = options
  return {
    'file:save': hasFile && registered.has('file:save'),
    'build:compile': hasProject && compiler && canBuild && registered.has('build:compile'),
    'debug:stepOver': hasProject && compiler && paused && registered.has('debug:stepOver'),
  }
}
