export const assistantLanguage = [
  '面向用户的输出语言为简体中文。每一轮都遵守此规则，包括计划、进度、工具调用前后的说明、澄清问题、错误解释和最终答复。',
  '即使前文、工具结果或系统范例为英文，也要用简体中文继续。只简要报告已确认的事实、操作和结果，不输出内部推演、反复试探或自言自语。',
  '代码、命令、标识符、路径、工具参数、原始报错和用户指定语言的内容保持原样。解释英文报错时用中文说明原因和处理办法。',
].join('\n')

const toolNames = new Map(Object.entries({
  create_project: '新建项目', get_project: '查看项目', read_source: '读取源码', get_window: '读取窗口布局',
  query_symbol: '查询符号', find_subroutine: '查找子程序', get_errors: '检查项目问题', search_library: '搜索支持库', get_property: '读取属性', query_library: '查询支持库详情', save_file: '保存文件',
  edit_source: '修改源码', add_control: '添加控件', set_property: '修改属性',
  add_event: '添加事件', debug: '查看调试状态', compile: '编译项目', run: '编译并运行',
  list_files: '列出文件', read_file: '读取文件', open_file: '打开文件', edit_file: '编辑文件',
  terminal_send: '执行终端命令', terminal_read: '读取终端输出', terminal_last_command: '查看上一条命令',
}))

export function toolLabel(name: string): string {
  if (typeof name !== 'string') return '项目工具'
  return toolNames.get(name.replace(/^ycide_/, '')) ?? name
}

export function toolSummary(name: string, ok: boolean): string {
  return toolLabel(name) + (ok ? '（成功）' : '（失败）')
}

export function localizeToolLog(line: string): string {
  return line.replace(/^工具 ([a-z_]+)(?=：| )/, (_, name: string) => toolLabel(name))
}
