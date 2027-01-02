import { parseSourceVersion, type LanguageVersion } from '../../../../shared/languageVersion'

/** 特性入口只提供一次编辑，由当前文档的撤销栈记录。 */
export function requestFeatureUpgrade(
  source: string,
  minimumVersion: LanguageVersion,
  confirm: (message: string) => boolean,
  applyEdit: (before: string, after: string) => void,
): void {
  if (minimumVersion === 3) requestVersionChange(source, 3, confirm, applyEdit)
}

export function requestVersionChange(
  source: string, target: LanguageVersion,
  confirm: (message: string) => boolean,
  applyEdit: (before: string, after: string) => void,
): void {
  const { version, declaration, diagnostics } = parseSourceVersion(source)
  if (version === target || diagnostics.length) return
  if (!confirm(target === 3 ? '升级当前文件到版本 3？原版易语言无法直接使用此文件。'
    : '切换当前文件到版本 2？仅修改版本声明，版本 3 专属命令、指针型和条件编译可能导致编译失败。')) return
  const offset = declaration?.numberOffset ?? (source.startsWith('\uFEFF') ? 1 : 0)
  const replacement = declaration ? String(target) : '.版本 3' + (source.match(/\r\n?|\n/)?.[0] ?? '\n')
  applyEdit(source, source.slice(0, offset) + replacement + source.slice(offset + (declaration ? 1 : 0)))
}
