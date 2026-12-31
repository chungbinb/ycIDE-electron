import { useEffect, useMemo, useRef, useState } from 'react'
import {
  buildEditorDiagnosticsProblems,
  type DiagnosticProjectTypes,
  type DiagCommandSignature,
  type EditorDiagnosticsProblem,
  type EditorDiagnosticsRequest,
  type EditorDiagnosticsResponse,
} from './editorDiagnosticsShared'

interface DiagnosticsWorkerInput extends DiagnosticProjectTypes {
  text: string
  hasCommandCatalog: boolean
  validCommandNames: Set<string>
  allKnownVarNames: Set<string>
  constantNames?: Set<string>
  reservedNameSet: Set<string>
  // 命令签名表（命令名 → 参数/返回类型），用于实参数据类型匹配检查
  commandSignatures?: Record<string, DiagCommandSignature>
  // 控件属性类型表（控件名 → 属性名 → 类型名），用于控件属性赋值类型检查
  controlPropTypes?: Record<string, Record<string, string>>
}

function createDiagnosticsWorker(): Worker | null {
  if (typeof Worker === 'undefined') return null
  try {
    return new Worker(new URL('./editorDiagnostics.worker.ts', import.meta.url), { type: 'module' })
  } catch {
    return null
  }
}

const NO_PROBLEMS: EditorDiagnosticsProblem[] = []

export function useEditorDiagnosticsProblems(input: DiagnosticsWorkerInput): EditorDiagnosticsProblem[] {
  const workerRef = useRef<Worker | null>(null)
  const requestIdRef = useRef(0)

  const normalized = useMemo(() => {
    return {
      text: input.text,
      hasCommandCatalog: input.hasCommandCatalog,
      validCommandNames: Array.from(input.validCommandNames),
      allKnownVarNames: Array.from(input.allKnownVarNames),
      constantNames: input.constantNames && Array.from(input.constantNames),
      reservedNames: Array.from(input.reservedNameSet),
      commandSignatures: input.commandSignatures,
      controlPropTypes: input.controlPropTypes,
      projectGlobalVars: input.projectGlobalVars,
      projectDataTypes: input.projectDataTypes,
      targetArch: input.targetArch,
    }
  }, [input.text, input.hasCommandCatalog, input.validCommandNames, input.allKnownVarNames, input.constantNames, input.reservedNameSet,
    input.commandSignatures, input.controlPropTypes, input.projectGlobalVars, input.projectDataTypes, input.targetArch])

  const [result, setResult] = useState<{ input: typeof normalized; problems: EditorDiagnosticsProblem[] }>()
  useEffect(() => {
    const worker = createDiagnosticsWorker()
    workerRef.current = worker
    if (!worker) return
    return () => {
      worker.terminate()
      workerRef.current = null
    }
  }, [])

  useEffect(() => {
    const id = ++requestIdRef.current
    const worker = workerRef.current

    if (!worker) {
      setResult({ input: normalized, problems: buildEditorDiagnosticsProblems(normalized) })
      return
    }

    const onMessage = (event: MessageEvent<EditorDiagnosticsResponse>): void => {
      const message = event.data
      if (message?.id === id) setResult({ input: normalized, problems: message.problems })
    }
    const payload: EditorDiagnosticsRequest = { id, ...normalized }
    worker.addEventListener('message', onMessage)
    worker.postMessage(payload)
    return () => worker.removeEventListener('message', onMessage)
  }, [normalized])

  return result?.input === normalized ? result.problems : NO_PROBLEMS
}
