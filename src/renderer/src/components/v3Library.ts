import type { LibraryInfo, LibraryCommand } from '../../../main/libraryManager'

const name = '易承语言核心扩展（版本 3）'
const id = 'ycide.language.v3'

function command(category: string, nameOfCommand: string, returnType: string, help: string,
  ...args: [string, string, string][]): LibraryCommand {
  return {
    name: nameOfCommand, category, returnType, description: help + ' 需要 .版本 3，可右键源码标签切换。',
    params: args.map(([name, type, description]) => ({ name, type, description, optional: false, isVariable: false, isArray: false })),
    libraryName: name, libraryFileName: id, source: 'core', commandIndex: -1, manifestPath: '',
    englishName: '', isHidden: false, isMember: false, ownerTypeName: ''
  }
}

const layout = '指针与数据类型'
const timing = '高精度计时'
const typeArg: [string,string,string] = ['类型名','通用型','直接填写类型名，不加引号。']

// 仅用于编辑器展示，不参与支持库加载、打包或链接。
export const v3Info = {
  name, version: '3', author: 'ycIDE', description: '编译器内置命令，无需安装支持库。仅限版本 3 源码调用。',
  guid: '', zipCode: '', address: '', phone: '', qq: '', email: '', homePage: '', otherInfo: '', fileName: id,
  dataTypes: [], constants: [], windowUnits: [],
  commands: [
    command(layout, '取指针大小', '整数型', '返回编译目标的指针字节数，x86 为 4，x64 为 8。'),
    command(layout, '取数据类型大小', '整数型', '返回类型按目标平台对齐后的字节数，包含尾部填充。', typeArg),
    command(layout, '取成员偏移', '整数型', '返回成员相对结构起点的字节偏移，从 0 开始。', typeArg,
      ['成员名','通用型','不加引号，嵌套成员可写为 子项.内容。']),
    command('数据转换', '字节序转换', '通用型', '反转整数的字节顺序。', ['数值','通用型','短整数型变量、整数型或长整数型。']),
    command(timing, '取高精度时间戳', '长整数型', '读取处理器时间戳计数器（RDTSC）。不能用取计时频率换算为秒。'),
    command(timing, '取高精度计时', '长整数型', '读取 Windows 性能计数器。两次读数之差除以取计时频率 () 即为经过的秒数。'),
    command(timing, '取计时频率', '长整数型', '返回 Windows 性能计数器每秒的计数，配合取高精度计时 () 使用。'),
    command('处理器', '取处理器信息', '文本型', '返回处理器名称、厂商或程序目标架构。',
      ['信息类别','整数型','#处理器_名称、#处理器_厂商 或 #处理器_架构。']),
    command('处理器', '取处理器特性', '逻辑型', '返回 Windows 报告的处理器特性是否可用。',
      ['特性编号','整数型','#处理器特性_SSE2、#处理器特性_AVX 或 #处理器特性_AVX2。'])
  ]
} satisfies LibraryInfo

export const v3Item = { name: id, libName: name, filePath: '', loaded: true, cmdCount: v3Info.commands.length, dtCount: 0 }
