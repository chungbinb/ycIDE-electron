import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { expect, it } from 'vitest'
import { buildNativeProject } from '../../src/main/compilers/native/build'
import { adaptAccessible } from '../../src/main/ecAccessible'
import { preparePrivateStation } from './privateStation'

const filename='精易模块[v10.3.5].ec'
const original=join('易语言模块和源码','精易模块v10.3.5【模块】',filename)
const dll=`.版本 2
.DLL命令 测试焦点, 整数型, user32.dll, SetFocus
.参数 窗, 整数型
.DLL命令 测试禁用输入法, 整数型, imm32.dll, ImmDisableIME
.参数 线程, 整数型
.DLL命令 测试激活, 整数型, user32.dll, SetActiveWindow
.参数 窗, 整数型
.DLL命令 初始控件, , comctl32.dll, InitCommonControls
.DLL命令 创建本地控件, 整数型, user32.dll, CreateWindowExA
.参数 附加样式, 整数型
.参数 类别, 文本型
.参数 标题, 文本型
.参数 样式, 整数型
.参数 x, 整数型
.参数 y, 整数型
.参数 宽度, 整数型
.参数 高度, 整数型
.参数 父窗口, 整数型
.参数 菜单, 整数型
.参数 实例, 整数型
.参数 附件, 整数型
.DLL命令 释放本地控件, 整数型, user32.dll, DestroyWindow
.参数 句柄, 整数型
.DLL命令 加入测试项, 整数型, user32.dll, SendMessageA
.参数 列表, 整数型
.参数 消息, 整数型
.参数 序号, 整数型
.参数 内容, 文本型
.DLL命令 选中测试项, 整数型, user32.dll, SendMessageA
.参数 列表, 整数型
.参数 消息, 整数型
.参数 序号, 整数型
.参数 保留, 整数型
`
// Hidden controls created by the test executable. Enumerate only descendants
// of this root, including OBJID_WINDOW's fourth entry (the client area).
const source=`.版本 2
.程序集 主程序集
.子程序 _启动子程序
.局部变量 键组, 整数型, , "2"
.局部变量 图, 类_位图操作
.局部变量 内容, 字节集
.局部变量 父, 整数型
.局部变量 子, 整数型
.局部变量 根, 类_Accessible
.局部变量 客户节点, 类_Accessible
.局部变量 编辑节点, 类_Accessible
.局部变量 另, 类_Accessible
.局部变量 全部, 类_Accessible, , "0"
.局部变量 左, 整数型
.局部变量 顶, 整数型
.局部变量 宽, 整数型
.局部变量 高, 整数型
.局部变量 根节点, 类_Accessible
.局部变量 信息, 精易_详细信息
.局部变量 元素, 精易_详细信息, , "0"
.如果真 (独立桌面 () != 1)
    返回 ()
.如果真结束
' 隔离桌面没有交互式输入法服务。只在测试线程禁用 IME，避免编辑框销毁时等待跨桌面消息。
测试禁用输入法 (0)
初始控件 ()
父 = 创建本地控件 (0, “STATIC”, “Test”, 0, 0, 0, 320, 240, 0, 0, 0, 0)
子 = 创建本地控件 (0, “EDIT”, “Item”, 1342177281, 8, 10, 120, 24, 父, 101, 0, 0)
标准输出 (, 根.创建自窗口句柄 (0), “|”, 根.创建自窗口句柄 (父), “|”, 根.取名称 (), “|”, 根.取角色 (), “|”, 根.取窗口句柄 () = 父, “|”, 根.取子元素总数 (), “|”)
标准输出 (, 根.取子元素 (4, 客户节点), “|”, 客户节点.取角色 (), “|”, 客户节点.取子元素总数 (), “|”)
标准输出 (, 客户节点.取子元素 (1, 编辑节点), “|”, 编辑节点.取窗口句柄 () = 子, “|”)
编辑节点.取位置 (左, 顶, 宽, 高)
标准输出 (, 宽, “|”, 高, “|”)
标准输出 (, 客户节点.枚举子元素 (全部), “|”, 全部[1].取窗口句柄 () = 子, “|”)
标准输出 (, 根.取焦点元素 (另), “|”, 根.取选择元素 (另), “|”, 根.导航 (7, , 另), “|”, 另.取角色 ())
标准输出 (, “|”, 另.取父元素 (根节点), “|”, 根节点.取窗口句柄 () = 父, “|”, 根.取父元素 (根节点), “|”, 编辑节点.取子元素 (4, 另), “|”, 另.取值 ())
标准输出 (, “|”, 客户节点.导航 (7, , 另), “|”, 另.取窗口句柄 () = 子)
标准输出 (, “|”, 根.导航 (7, 客户节点, 另), “|”, 另.取窗口句柄 () = 子)
标准输出 (, “|”, 根.导航 (5, , 另), “|”, 根.取子元素 (0, 另))
信息 = 自绘窗口_格式化信息 (客户节点)
标准输出 (, “|”, 信息.控件名称, “|”, 删全部空 (信息.控件类型) != “”, “|”, 信息.类型标识, “|”, 删全部空 (文本_取左边 (信息.控件状态, “,”)) != “”)
标准输出 (, “|”, 自绘窗口_解析 (父, “41|”, , , 元素), “|”, 取数组成员数 (元素), “|”, 元素[1].控件名称, “|”, 元素[1].类型标识)
标准输出 (, “|”, 自绘窗口_取信息 (父, 信息.控件名称, 文本_取左边 (信息.控件状态, “,”), 信息.控件类型, 5, ))
子 = 创建本地控件 (0, “LISTBOX”, “”, 1342177281, 8, 50, 120, 124, 父, 102, 0, 0)
加入测试项 (子, 384, 0, “Red”)
加入测试项 (子, 384, 0, “Blue”)
选中测试项 (子, 390, 1, 0)
标准输出 (, “|”, 编辑节点.创建自窗口句柄 (子), “|”, 编辑节点.取子元素 (4, 客户节点), “|”, 客户节点.取角色 (), “|”, 客户节点.取选择元素 (另), “|”, 另.取名称 (), “|”, 另.取ID ())
释放本地控件 (父)
标准输出 (, “|”, 根.取窗口句柄 ())
' The visible controls only exist on the isolated test desktop.
父 = 创建本地控件 (134217728, “STATIC”, “Test”, -1879048192, 8, 8, 320, 240, 0, 0, 0, 0)
子 = 创建本地控件 (0, “EDIT”, “Item”, 1342177280, 8, 8, 120, 24, 父, 101, 0, 0)
标准输出 (, “|”, 根.创建自屏幕坐标 (24, 24), “|”, 根.取窗口句柄 () = 子, “|”, 根.取值 () = “Item”)
标准输出 (, “|”, 根.命中测试 (24, 24, 另), “|”, 另.取窗口句柄 () = 子, “|”, 根.命中测试 (200, 100, 另))
子 = 创建本地控件 (0, “LISTBOX”, “”, 1342177281, 8, 60, 120, 124, 父, 102, 0, 0)
加入测试项 (子, 384, 0, “Green”)
标准输出 (, “|”, 根.创建自屏幕坐标 (24, 72), “|”, 根.取ID (), “|”, 根.取名称 () = “Green”)
标准输出 (, “|”, 根.命中测试 (24, 72, 另), “|”, 另.取名称 () = “Green”, “|”, 另.取ID ())
标准输出 (, “|”, 根.创建自屏幕坐标 (-999999, -999999), “|”, 根.取窗口句柄 ())
释放本地控件 (父)
父 = 创建本地控件 (128, “STATIC”, “”, -1879048186, 0, 0, 240, 180, 0, 0, 0, 0)
测试激活 (父)
标准输出 (, “|”, 系统_去掉屏保 (), “|”, 系统_恢复屏保 (), “|”, 图.从屏幕创建 (1, 1, 17, 9, 24), “|”, 图.取宽度 (), “|”, 图.取高度 (), “|”, 图.取某点颜色 (2, 1))
内容 = 图片_屏幕截图 (12, 8, 32)
标准输出 (, “|”, 取字节集长度 (内容), “|”, 图.从屏幕创建 (220, 0, 70, 30, 24), “|”, 图片_屏幕截图 (0, 0, ) = {})
子 = 创建本地控件 (0, “EDIT”, “”, 1342177280, 8, 8, 120, 24, 父, 105, 0, 0)
测试焦点 (子)
键组[1] = 17
键组[2] = 65
标准输出 (, “|”, 窗口_注册窗口热键 (子, 2, 65, 1, &快捷, 假), “|”, 键盘_组合按键1 (键组))
处理事件 ()
键组[2] = 256
标准输出 (, “|”, 键盘_组合按键1 (键组))
释放本地控件 (父)
.子程序 快捷
.参数 句柄, 整数型
.参数 甲, 整数型
.参数 乙, 整数型
标准输出 (, “快捷”)`

it('辅助功能的坐标方法保留其他类的同名实现',()=>{
  for(const name of ['创建自屏幕坐标','命中测试']){
    const original='.子程序 '+name+', 逻辑型\n返回 (假)\n'
    expect(adaptAccessible('其他',name,original)).toBe(original)
  }
})

for(const arch of ['x86','x64'] as const){
  it.skipIf(process.platform!=='win32'||!existsSync(original)||!existsSync(resolve('compiler','zig','zig.exe')))('精易 EC 只读当前线程自建窗口的 MSAA 子树 '+arch,()=>{
    const projectDir=mkdtempSync(join(tmpdir(),'ec-accessible-'))
    try{
      mkdirSync(join(projectDir,'modules'))
      copyFileSync(original,join(projectDir,'modules',filename))
      preparePrivateStation(projectDir,arch,'desktop')
      writeFileSync(join(projectDir,'接口.ell'),dll+'.DLL命令 独立桌面, 整数型, guard.dll, '+(arch==='x86'?'TestStation@0':'TestStation')+'\n')
      writeFileSync(join(projectDir,'主.eyc'),source)
      writeFileSync(join(projectDir,'主.epp'),[
        'OutputType=Console','File=EYC|主.eyc|1','File=ELL|接口.ell|1','Module=modules/'+filename,
      ].join('\n'))
      const result=buildNativeProject({projectDir,arch,modulesEnabled:true,mode:'compile'})
      expect(result.error).toBeUndefined()
      const image=readFileSync(result.outputFile!)
      expect(image.readUInt16LE(image.readUInt32LE(60)+4)).toBe(arch==='x86'?0x14c:0x8664)
      const run=spawnSync(join(projectDir,'run.exe'),[result.outputFile!],{cwd:projectDir,encoding:'utf8',windowsHide:true,timeout:18000})
      expect(run.status,run.error?.message || run.stderr || run.stdout).toBe(0)
      // The module also writes its match count to the debug console.
      expect(run.stdout.replace(/\* 共计取到1个信息\r?\n/,'')).toBe([
        '假|真|Test|9|真|7|真|41|1|真|真|120|24|1|真|假|假|真|2',
        '真|真|假|真|Item|真|真|真|真|假|假',
        'Test|真|41|真|真|1|Test|41|41',
        '真|真|33|真|Blue|2|0',
        '真|真|真|真|真|假|真|1|真|真|真|1|假|0',
        '真|真|真|17|9|16777215|438|假|真|真|4快捷|0',
      ].join('|'))
    }finally{
      rmSync(projectDir,{recursive:true,force:true})
    }
  },45000)
}
