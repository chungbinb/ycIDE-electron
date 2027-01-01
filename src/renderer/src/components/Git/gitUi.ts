import type { GitAction } from '../../../../shared/git'

export type RunGit = (action: GitAction) => void

export function gitError(error: unknown) {
  return (error instanceof Error ? error.message : String(error))
    .replace(/^Error invoking remote method 'git:request':\s*/, '')
    .replace(/^(GitError|Error|SyntaxError):\s*/, '')
}

export function pathKey(path: string) {
  const value = path.replace(/\\/g,'/').replace(/\/+$/, '')
  return /^[A-Za-z]:/.test(value) ? value.toLowerCase() : value
}
