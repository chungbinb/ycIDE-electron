/// <reference lib="webworker" />

import {
  buildEditorDiagnosticsProblems,
  type EditorDiagnosticsRequest,
  type EditorDiagnosticsResponse,
} from './editorDiagnosticsShared'

self.onmessage = (event: MessageEvent<EditorDiagnosticsRequest>): void => {
  const payload = event.data
  if (!payload || typeof payload.id !== 'number') return

  const problems = buildEditorDiagnosticsProblems({
    text: payload.text || '',
    hasCommandCatalog: !!payload.hasCommandCatalog,
    validCommandNames: payload.validCommandNames || [],
    allKnownVarNames: payload.allKnownVarNames || [],
    constantNames: payload.constantNames,
    reservedNames: payload.reservedNames || [],
    commandSignatures: payload.commandSignatures,
    controlPropTypes: payload.controlPropTypes,
    projectGlobalVars: payload.projectGlobalVars,
    projectDataTypes: payload.projectDataTypes,
    targetArch: payload.targetArch,
  })

  const response: EditorDiagnosticsResponse = {
    id: payload.id,
    problems,
  }
  self.postMessage(response)
}
