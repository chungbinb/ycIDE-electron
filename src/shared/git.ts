// The renderer sends operations, never command lines, arbitrary revisions or absolute file paths.
export interface GitContext {
  dir: string
  session: string
  dirty: string[]
  busy: boolean
}

export interface GitChange {
  path: string
  from?: string
  index: string
  work: string
  conflict?: boolean
  submodule?: boolean
}

export interface GitRemote {
  name: string
  fetch: string
  push: string
  problem?: string
}

export interface GitRepository {
  kind: 'repo'
  root: string
  version: string
  branch: string
  head: string
  upstream: string
  ahead: number
  behind: number
  changes: GitChange[]
  branches: string[]
  tracking: string[]
  remotes: GitRemote[]
  operation: string
  canAbortMerge?: boolean
  undoPath?: string
}

export type GitState = GitRepository | { kind: 'empty' | 'parent'; root: string }

export interface GitCommit {
  id: string
  subject: string
  author: string
  time: number
  parent?: string
}

export interface GitHistory {
  path?: string
  skip?: number
}

export interface GitRevision {
  path: string
  view: 'work' | 'index' | 'history' | 'conflict'
  commit?: string
}

export interface GitPreview {
  file: GitRevision
  before: string
  after: string
  from?: string
  token: string
  note?: string
  partial: boolean
  workText?: string
}

export type ConflictChoice = 'ours' | 'theirs' | 'both'

export type GitAction =
  | { kind: 'stage' | 'unstage' | 'resolved'; path: string }
  | { kind: 'stageParts' | 'unstageParts' | 'restoreParts'; path: string; token: string; selected: number[]; count: number }
  | { kind: 'resolve'; path: string; token: string; choices: ConflictChoice[] }
  | { kind: 'undo'; path: string }
  | { kind: 'commit'; message: string }
  | { kind: 'abortMerge' }
  | { kind: 'switch' | 'merge' | 'deleteBranch'; branch: string }
  | { kind: 'create'; branch: string; from?: string }
  | { kind: 'renameBranch'; branch: string; next: string }
  | { kind: 'addRemote'; remote: string; address: string }
  | { kind: 'fetch'; remote: string }
  | { kind: 'pull' | 'push'; remote: string; branch: string }

export interface GitOutcome {
  message: string
  // A checkout or merge can affect files not previously listed in status.
  reload?: 'all' | { path: string }
  conflict?: boolean
}

export type GitRequest =
  | { op: 'status' | 'init' | 'allowParent' }
  | { op: 'history'; query: GitHistory }
  | { op: 'files'; commit: string }
  | { op: 'preview'; file: GitRevision }
  | { op: 'act'; version: string; action: GitAction }

export type GitResponse<T extends GitRequest> =
  T extends { op: 'history' } ? GitCommit[] :
  T extends { op: 'files' } ? GitChange[] :
  T extends { op: 'preview' } ? GitPreview :
  T extends { op: 'act' } ? GitOutcome : GitState

export const HISTORY_PAGE = 40
