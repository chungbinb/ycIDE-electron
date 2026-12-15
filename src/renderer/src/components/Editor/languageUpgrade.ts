import { parseSourceVersion, type LanguageVersion } from '../../../../shared/languageVersion'

/** 特性入口只提供一次编辑，由当前文档的撤销栈记录。暂不注册任何版本 3 语法。 */
export function requestFeatureUpgrade(
  source: string,
  minimumVersion: LanguageVersion,
  confirm: (message: string) => boolean,
  applyEdit: (before: string, after: string) => void,
): void {
  const { version, declaration, diagnostics } = parseSourceVersion(source)
  if (version !== 2 || minimumVersion !== 3 || diagnostics.length) return
  if (!confirm('升级当前文件到版本 3？原版易语言无法直接使用此文件，当前编译器也暂不支持构建。')) return
  const offset = declaration?.numberOffset ?? (source.startsWith('\uFEFF') ? 1 : 0)
  const replacement = declaration ? '3' : '.版本 3' + (source.match(/\r\n?|\n/)?.[0] ?? '\n')
  applyEdit(source, source.slice(0, offset) + replacement + source.slice(offset + (declaration ? 1 : 0)))
}
