import { extractFlowKw, type FlowSegment } from './eycFlow'
import type { RenderBlock } from './eycTableModel'

type FlowLines = { map: Map<number, FlowSegment[]>; maxDepth: number }

export const TABLE_MODE_HIDDEN_FLOW_COMMANDS = new Set(['否则', '如果结束', '默认', '判断结束', '如果真结束'])

export function unfoldFlowBlocks(blocks: RenderBlock[], flowLines: FlowLines, editingFlowHead = false) {
  const result: RenderBlock[] = []
  // 正在编辑流程头（退格清空/改动其关键字）期间，其配对标记会瞬时变孤立、闪现出「否则/各种结束」并把流程线画到
  // 下方别的结构去。此时一律保持这些隐藏标记继续隐藏，等提交溶解时随结构一并消失（都溶解了也就不需要流程线）。
  for (const blk of blocks) {
    if (blk.kind === 'codeline' && blk.codeLine) {
      const kw = extractFlowKw(blk.codeLine)
      if (kw && TABLE_MODE_HIDDEN_FLOW_COMMANDS.has(kw)) {
        // 只隐藏真正配对成功的流程行（该行在流程模型里有对应的 branch/end 段）。
        // 孤立/未配对的分支与结束行保持可见——否则文件里的行会在界面上凭空消失
        //（如 "如果真" 里误写 "否则"、没有匹配起始的 "如果结束"）。但编辑流程头期间的孤立是瞬时的，保持隐藏。
        const segs = flowLines.map.get(blk.lineIndex) || []
        const paired = (kw === '否则' || kw === '默认')
          ? segs.some(seg => seg.type === 'branch')
          : segs.some(seg => seg.type === 'end')
        if (paired || editingFlowHead) continue
      }
    }
    result.push(blk)
  }
  return result
}

export function buildDisplayFlowLines(
  blocks: RenderBlock[],
  flowLines: FlowLines,
  lineCount: number,
  visibleBlocks: RenderBlock[],
  collapsedSubRanges: readonly { startLine: number; endLine: number }[] = [],
): FlowLines {
  const map = new Map<number, FlowSegment[]>()
  for (const [lineIndex, segs] of flowLines.map.entries()) {
    map.set(lineIndex, segs.map(seg => ({ ...seg })))
  }

  // 折叠子程序范围内的行整体隐藏——其流程段从显示模型中剔除。否则下面的隐藏标记重映射趟
  // （隐藏否则/默认锚上一可见行、隐藏如果真结束的 endArrowOnly 等）会把折叠范围内的段
  // 锚到折叠范围之外的上一可见代码行（= 上一个子程序的行）上，流程线"跑出"折叠的子程序。
  for (const range of collapsedSubRanges) {
    for (let li = range.startLine + 1; li <= range.endLine; li++) map.delete(li)
  }

  const visibleCodeLineSet = new Set<number>()
  for (const blk of visibleBlocks) {
    if (blk.kind === 'codeline') visibleCodeLineSet.add(blk.lineIndex)
  }

  const maxLineIndex = Math.max(lineCount - 1, 0)

  const findPrevVisibleCodeLine = (from: number): number | null => {
    for (let li = from; li >= 0; li--) {
      if (visibleCodeLineSet.has(li)) return li
    }
    return null
  }

  const findNextVisibleCodeLine = (from: number): number | null => {
    for (let li = from; li <= maxLineIndex; li++) {
      if (visibleCodeLineSet.has(li)) return li
    }
    return null
  }

  const hasDepthSegAtLine = (lineIndex: number, depth: number): boolean => {
    const segs = map.get(lineIndex) || []
    return segs.some(seg => seg.depth === depth)
  }

  const findPrevVisibleCodeLineAtDepth = (from: number, depth: number): number | null => {
    for (let li = from; li >= 0; li--) {
      if (!visibleCodeLineSet.has(li)) continue
      if (hasDepthSegAtLine(li, depth)) return li
    }
    return null
  }

  const findNextVisibleCodeLineAtDepth = (from: number, depth: number, endExclusive?: number): number | null => {
    const limit = endExclusive == null ? maxLineIndex + 1 : Math.min(endExclusive, maxLineIndex + 1)
    for (let li = from; li < limit; li++) {
      if (!visibleCodeLineSet.has(li)) continue
      if (hasDepthSegAtLine(li, depth)) return li
    }
    return null
  }

  for (const blk of blocks) {
    if (blk.kind !== 'codeline' || !blk.codeLine) continue
    const kw = extractFlowKw(blk.codeLine)
    if (kw !== '否则' && kw !== '默认') continue
    if (visibleCodeLineSet.has(blk.lineIndex)) continue

    const hiddenLineSegs = map.get(blk.lineIndex) || []
    const branchSegs = hiddenLineSegs.filter(seg => seg.type === 'branch')
    if (branchSegs.length === 0) continue

    const prevVisibleFallback = findPrevVisibleCodeLine(blk.lineIndex - 1)
    const nextVisibleFallback = findNextVisibleCodeLine(blk.lineIndex + 1)

    for (const branchSeg of branchSegs) {
      let flowEndLine: number | null = null
      for (let li = blk.lineIndex + 1; li <= maxLineIndex; li++) {
        const segsAtLine = map.get(li) || []
        if (segsAtLine.some(seg => seg.depth === branchSeg.depth && seg.type === 'end')) {
          flowEndLine = li
          break
        }
      }

      const prevVisibleLine = findPrevVisibleCodeLineAtDepth(blk.lineIndex - 1, branchSeg.depth) ?? prevVisibleFallback
      // 空分支区（否则/默认 与 结束行 之间无可见同深度行，如 autocomplete 刚生成骨架尚未填内容）：
      // 主查找（受 flowEndLine 边界约束）返回 null 时，不能回退到无边界的 nextVisibleFallback——它会越过
      // flowEndLine 落到结构之外的行上，画出一条指向结构外命令的幽灵分支箭头。仅当回退目标仍在结构内
      //（< flowEndLine；结构未闭合 flowEndLine==null 时保持原行为）才锚定外侧结束横线。
      const nextVisibleAtDepth = findNextVisibleCodeLineAtDepth(blk.lineIndex + 1, branchSeg.depth, flowEndLine ?? undefined)
      const boundedNextFallback = (nextVisibleFallback != null && (flowEndLine == null || nextVisibleFallback < flowEndLine))
        ? nextVisibleFallback
        : null
      const nextVisibleLine = nextVisibleAtDepth ?? boundedNextFallback

      let lastVisibleFlowLine: number | null = null
      if (flowEndLine != null) {
        for (let li = flowEndLine - 1; li >= blk.lineIndex + 1; li--) {
          if (visibleCodeLineSet.has(li) && hasDepthSegAtLine(li, branchSeg.depth)) {
            lastVisibleFlowLine = li
            break
          }
        }
      }

      // 隐藏分支命令后：把内侧起始横线锚到“否则/默认”的上一条可见命令行。
      if (prevVisibleLine != null) {
        const prevSegs = map.get(prevVisibleLine) || []
        const sameDepth = prevSegs.find(seg => seg.depth === branchSeg.depth)
        if (sameDepth) {
          sameDepth.hasInnerLink = true
        } else {
          prevSegs.push({
            depth: branchSeg.depth,
            type: 'through',
            isLoop: branchSeg.isLoop,
            flowKind: branchSeg.flowKind,
            hasInnerLink: true,
          })
        }
        map.set(prevVisibleLine, prevSegs)
      }

      // 内侧线延续：从“否则/默认”上一条可见命令向下到该流程块最后一条可见命令，并在末端加下箭头。
      // 若该流程末端紧接同深度新流程（end.hasNextFlow），则末端的下箭头改为“连通”而不绘制三角箭头。
      let endConnected = false
      if (flowEndLine != null) {
        const endSegsAtFlowEnd = map.get(flowEndLine) || []
        endConnected = endSegsAtFlowEnd.some(seg => seg.depth === branchSeg.depth && seg.type === 'end' && !!seg.hasNextFlow)
      }
      if (prevVisibleLine != null && lastVisibleFlowLine != null && lastVisibleFlowLine >= prevVisibleLine) {
        for (let li = prevVisibleLine; li <= lastVisibleFlowLine; li++) {
          if (!visibleCodeLineSet.has(li)) continue
          const segsAtLine = map.get(li) || []
          const sameDepthSegs = segsAtLine.filter(seg => seg.depth === branchSeg.depth)
          if (sameDepthSegs.length > 0) {
            for (const sameDepth of sameDepthSegs) {
              sameDepth.hasInnerVert = true
              if (li > prevVisibleLine) sameDepth.hasInnerVertFromAbove = true
              if (li === lastVisibleFlowLine) {
                sameDepth.hasInnerVertEnd = true
                if (endConnected) sameDepth.hasInnerVertEndConnected = true
              }
            }
          } else {
            segsAtLine.push({
              depth: branchSeg.depth,
              type: 'through',
              isLoop: branchSeg.isLoop,
              flowKind: branchSeg.flowKind,
              hasInnerVert: true,
              hasInnerVertFromAbove: li > prevVisibleLine ? true : undefined,
              hasInnerVertEnd: li === lastVisibleFlowLine,
              hasInnerVertEndConnected: li === lastVisibleFlowLine && endConnected ? true : undefined,
            })
          }
          map.set(li, segsAtLine)
        }
      }

      // 隐藏分支命令后：把外侧结束横线锚到“否则/默认”的下一条可见命令行。
      if (nextVisibleLine != null) {
        const nextSegs = map.get(nextVisibleLine) || []
        nextSegs.push({
          depth: branchSeg.depth,
          type: 'branch',
          isLoop: branchSeg.isLoop,
          flowKind: branchSeg.flowKind,
        })
        map.set(nextVisibleLine, nextSegs)
      }

      // 外侧线只到结束横线：否则/默认区后续可见行不再绘制该深度的外侧竖线。
      if (nextVisibleLine != null && lastVisibleFlowLine != null && lastVisibleFlowLine > nextVisibleLine) {
        // 若同深度在结束横线处（或其后）开启了新流程，则 suppress 只应作用到新流程开始之前。
        let suppressEndLine = lastVisibleFlowLine
        for (let li = nextVisibleLine; li <= lastVisibleFlowLine; li++) {
          if (!visibleCodeLineSet.has(li)) continue
          const segsAtLine = map.get(li) || []
          if (segsAtLine.some(seg => seg.depth === branchSeg.depth && seg.type === 'start')) {
            suppressEndLine = li - 1
            break
          }
        }

        for (let li = nextVisibleLine + 1; li <= suppressEndLine; li++) {
          if (!visibleCodeLineSet.has(li)) continue
          const segsAtLine = map.get(li) || []
          const sameDepth = segsAtLine.find(seg => seg.depth === branchSeg.depth)
          if (sameDepth) {
            if (sameDepth.type === 'through') {
              sameDepth.suppressOuter = true
            }
          } else {
            segsAtLine.push({
              depth: branchSeg.depth,
              type: 'through',
              isLoop: branchSeg.isLoop,
              flowKind: branchSeg.flowKind,
              suppressOuter: true,
            })
          }
          map.set(li, segsAtLine)
        }
      }
    }
  }

  // suppressOuter 仅对 through 生效，清理其他类型上的残留标记，避免 start/branch 外侧线被误隐藏。
  for (const [lineIndex, segsAtLine] of map.entries()) {
    let changed = false
    const normalized = segsAtLine.map(seg => {
      if (seg.type !== 'through' && seg.suppressOuter) {
        changed = true
        const { suppressOuter: _drop, ...rest } = seg
        return rest
      }
      return seg
    })
    if (changed) map.set(lineIndex, normalized)
  }

  const hasEndBetweenLinesAtDepth = (fromExclusive: number, toExclusive: number, depth: number): boolean => {
    const start = Math.max(0, fromExclusive + 1)
    const end = Math.min(maxLineIndex, toExclusive - 1)
    if (end < start) return false
    for (let li = start; li <= end; li++) {
      const segs = map.get(li) || []
      if (segs.some(seg => seg.depth === depth && seg.type === 'end')) return true
    }
    return false
  }

  // hasPrevFlowEnd 在隐藏命令后的重映射中可能失效：
  // 若前一可见行不是 end，但两行之间存在被隐藏的同深度 end（如“判断结束”），也应保留。
  for (const [lineIndex, segsAtLine] of map.entries()) {
    let changed = false
    const prevVisibleLine = findPrevVisibleCodeLine(lineIndex - 1)
    const prevSegs = prevVisibleLine != null ? (map.get(prevVisibleLine) || []) : []
    const normalized = segsAtLine.map(seg => {
      if (seg.type !== 'start' || !seg.hasPrevFlowEnd) return seg
      const hasRealPrevEnd = prevSegs.some(prev => prev.depth === seg.depth && prev.type === 'end')
      if (hasRealPrevEnd) return seg
      const hasHiddenPrevEnd = hasEndBetweenLinesAtDepth(prevVisibleLine ?? -1, lineIndex, seg.depth)
      if (hasHiddenPrevEnd) return seg
      changed = true
      const { hasPrevFlowEnd: _drop, ...rest } = seg
      return rest
    })
    if (changed) map.set(lineIndex, normalized)
  }

  // 判断命令同一行若同时出现 branch+start，视为同流程区衔接：
  // 保证下一可见行存在同深度 through，且不抑制外侧线。
  for (const [lineIndex, segsAtLine] of map.entries()) {
    const judgeStarts = segsAtLine.filter(seg => seg.type === 'start' && seg.flowKind === 'judge')
    if (judgeStarts.length === 0) continue

    for (const startSeg of judgeStarts) {
      const hasJudgeBranchSameDepth = segsAtLine.some(seg => (
        seg.type === 'branch' &&
        seg.depth === startSeg.depth &&
        seg.flowKind === 'judge'
      ))
      if (!hasJudgeBranchSameDepth) continue

      // “判断”行同时承担 branch+start 时：
      // 内侧起始横线应锚到“判断”上一可见行，并让内侧竖线从该行向下贯穿“判断”行。
      const prevVisibleLineAtDepth = findPrevVisibleCodeLineAtDepth(lineIndex - 1, startSeg.depth)
        ?? findPrevVisibleCodeLine(lineIndex - 1)
      if (prevVisibleLineAtDepth != null && prevVisibleLineAtDepth <= lineIndex) {
        const prevSegs = map.get(prevVisibleLineAtDepth) || []
        const prevSameDepthSegs = prevSegs.filter(seg => seg.depth === startSeg.depth)
        if (prevSameDepthSegs.length > 0) {
          for (const seg of prevSameDepthSegs) seg.hasInnerLink = true
        } else {
          prevSegs.push({
            depth: startSeg.depth,
            type: 'through',
            isLoop: startSeg.isLoop,
            flowKind: startSeg.flowKind,
            hasInnerLink: true,
          })
        }
        map.set(prevVisibleLineAtDepth, prevSegs)

        for (let li = prevVisibleLineAtDepth; li <= lineIndex; li++) {
          if (!visibleCodeLineSet.has(li)) continue
          const segsAtLi = map.get(li) || []
          const sameDepthSegs = segsAtLi.filter(seg => seg.depth === startSeg.depth)
          if (sameDepthSegs.length > 0) {
            for (const seg of sameDepthSegs) {
              seg.hasInnerVert = true
              if (li > prevVisibleLineAtDepth) seg.hasInnerVertFromAbove = true
            }
          } else {
            segsAtLi.push({
              depth: startSeg.depth,
              type: 'through',
              isLoop: startSeg.isLoop,
              flowKind: startSeg.flowKind,
              hasInnerVert: true,
              hasInnerVertFromAbove: li > prevVisibleLineAtDepth ? true : undefined,
            })
          }
          map.set(li, segsAtLi)
        }
      }

      // 「判断」case 行之后 body 多行时的内侧线向下延续：
      // 上方循环只标到 case 行、隐藏默认的延续段只从「默认的上一可见行」开始标，
      // body 多于一行时中间行两段都不覆盖 → 内侧竖线在 case 下一行断开。
      // 这里从 case 行的下一可见行起逐行补 hasInnerVert，直到接上已标记的锚行
      // （默认/下一 case 的上一可见行）或遇到同深度的下一 case/结束边界为止。
      {
        let li = lineIndex + 1
        while (li < lineCount) {
          if (!visibleCodeLineSet.has(li)) { li++; continue }
          const segsAtLi = map.get(li) || []
          const sameDepthSegs = segsAtLi.filter(seg => seg.depth === startSeg.depth)
          if (sameDepthSegs.length === 0) break // 已出结构范围
          // 下一 case / 结束 / 新起始：边界，交给它们自己的衔接逻辑
          if (sameDepthSegs.some(seg => seg.type === 'branch' || seg.type === 'start' || seg.type === 'end')) break
          // 已被隐藏默认的延续段标记：链路接上，停止
          if (sameDepthSegs.every(seg => seg.hasInnerVert)) break
          for (const seg of sameDepthSegs) {
            seg.hasInnerVert = true
            seg.hasInnerVertFromAbove = true
          }
          map.set(li, segsAtLi)
          li++
        }
      }

      const nextVisibleLine = findNextVisibleCodeLine(lineIndex + 1)
      if (nextVisibleLine == null) continue

      const nextSegs = map.get(nextVisibleLine) || []
      const sameDepth = nextSegs.find(seg => seg.depth === startSeg.depth)
      if (!sameDepth) {
        nextSegs.push({
          depth: startSeg.depth,
          type: 'through',
          isLoop: startSeg.isLoop,
          flowKind: startSeg.flowKind,
        })
        map.set(nextVisibleLine, nextSegs)
        continue
      }

      if (sameDepth.type === 'through' && sameDepth.suppressOuter) {
        const { suppressOuter: _drop, ...rest } = sameDepth
        const nextNormalized = nextSegs.map(seg => seg === sameDepth ? rest : seg)
        map.set(nextVisibleLine, nextNormalized)
      }
    }
  }

  // 隐藏“如果真结束”后：将结束锚到上一条可见同深度命令行，保留结束向下三角箭头。
  for (const blk of blocks) {
    if (blk.kind !== 'codeline' || !blk.codeLine) continue
    const kw = extractFlowKw(blk.codeLine)
    if (kw !== '如果真结束') continue
    if (visibleCodeLineSet.has(blk.lineIndex)) continue

    const hiddenEndSegs = (map.get(blk.lineIndex) || []).filter(seg => seg.type === 'end' && seg.flowKind === 'ifTrue')
    if (hiddenEndSegs.length === 0) continue

    for (const endSeg of hiddenEndSegs) {
      // 桥接到下一如果真：不画向下三角，改由下一如果真起始行的 hasPrevFlowEnd 画向下拐+右指命令的连接箭头。
      if (endSeg.hasNextFlow) continue
      const prevVisibleLine = findPrevVisibleCodeLineAtDepth(blk.lineIndex - 1, endSeg.depth)
      if (prevVisibleLine == null) continue

      const prevSegs = map.get(prevVisibleLine) || []
      const sameDepthSeg = prevSegs.find(seg => seg.depth === endSeg.depth)
      if (sameDepthSeg) {
        sameDepthSeg.endArrowOnly = true
      } else {
        prevSegs.push({
          depth: endSeg.depth,
          type: 'through',
          isLoop: endSeg.isLoop,
          flowKind: endSeg.flowKind,
          endArrowOnly: true,
        })
      }
      map.set(prevVisibleLine, prevSegs)
    }
  }

  // 自动推导“从上方连下来的内侧竖线”：
  // 若同深度上一可见行已存在且仍延续内侧竖线，则当前行应显示内侧竖线的上半段。
  for (const [lineIndex, segsAtLine] of map.entries()) {
    let changed = false
    const normalized = segsAtLine.map(seg => {
      if (!seg.hasInnerVert) return seg
      const prevVisibleAtDepth = findPrevVisibleCodeLineAtDepth(lineIndex - 1, seg.depth)
      if (prevVisibleAtDepth == null) return seg
      const prevSegs = map.get(prevVisibleAtDepth) || []
      const hasPrevInnerContinuation = prevSegs.some(prev => (
        prev.depth === seg.depth &&
        !!prev.hasInnerVert &&
        !prev.hasInnerVertEnd
      ))
      if (!hasPrevInnerContinuation || seg.hasInnerVertFromAbove) return seg
      changed = true
      return { ...seg, hasInnerVertFromAbove: true }
    })
    if (changed) map.set(lineIndex, normalized)
  }

  return {
    map,
    maxDepth: flowLines.maxDepth,
  }
}
