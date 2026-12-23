import { selectedIndices } from './ecControlSelection'

// The legacy class used remote memory even when targeting its own control.
// Resolve live, zero-based indices in the native adapter on each operation.
// Only a SysTreeView32 owned by the current process AND UI thread is accepted.
const queries: Record<string,number> = {
  取项目数:1, 取可显示数量:2, 取文本颜色:3, 取连线颜色:4,
  取第一项索引:19, 取现行选中项:20, 取背景色:47, 取项目间隔:49,
}
const indexed: Record<string,number> = {
  取上一个同级项目:23, 取下一个同级项目:24, 取缩进层次:25, 取图片:26, 取选中图片:27,
  取项目数值:28, 保证显示:29, 扩展:30, 收缩:31, 删除项目:32, 置现行选中项:33,
  是否有子项目:35, 是否选中:36, 取父项目:43, 索引取句柄:45, 是否已扩展:50,
}
const byHandle: Record<string,number> = {
  取缩进层次_句柄:25, 取图片_句柄:26, 取项目数值_句柄:28, 保证显示_句柄:29, 排序_句柄:34,
}
function action(op:number,index='0',value='0',text='“”'){
  return '__ycTree (m_hWnd, '+op+', '+index+', '+value+', '+text+')'
}
function flag(key:string){
  return '选择 (是否为空 ('+key+') 或 '+key+', 1, 0)'
}
function body(name:string):string|undefined{
  if(Object.prototype.hasOwnProperty.call(queries,name))return action(queries[name])
  if(Object.prototype.hasOwnProperty.call(indexed,name))return action(indexed[name],'项目索引')
  const via='__ycTreeIndex (m_hWnd, 项目句柄)'
  if(Object.prototype.hasOwnProperty.call(byHandle,name))return action(byHandle[name],via)
  switch(name){
    case '_初始化': case '_销毁':return 'm_hWnd = 0'
    case '取全部选中项':return selectedIndices('取项目数 ()','是否选中 (序号 - 1, )')
    case '初始化':
      return `m_hWnd = 0
.如果真 (是否操作外部控件)
    返回 (假)
.如果真结束
.如果真 (__ycTree (树型框句柄, 0, 0, 0, 树型框类名) = 0)
    返回 (假)
.如果真结束
m_hWnd = 树型框句柄
返回 (真)`
    case '置外部操作':return '.如果真 (是否操作外部控件)\n    m_hWnd = 0\n.如果真结束'
    case '更新缓存':
      return `.局部变量 序号, 整数型
重定义数组 (m_hItems, 假, 取项目数 ())
.计次循环首 (取数组成员数 (m_hItems), 序号)
    m_hItems[序号] = __ycTreeHandle (m_hWnd, 序号 - 1)
.计次循环尾 ()`
    case '取项目句柄数组':return '更新缓存 ()\n句柄组 = m_hItems\n返回 (取数组成员数 (句柄组))'
    case '加入项目W':
      return '__ycTreeInsert (m_hWnd, 父项目句柄, 项目文本, 图片索引, 选中图片索引, 项目数值, 是否加粗)'
    case '加入项目':
      return `.局部变量 父, 长整数型
.局部变量 项, 长整数型
.局部变量 序号, 整数型
.如果真 (是否为空 (父项目索引) = 假 且 父项目索引 >= 0)
    父 = __ycTreeHandle (m_hWnd, 父项目索引)
    .如果真 (父 = 0)
        返回 (-1)
    .如果真结束
.如果真结束
.如果 (是否为空 (项目数据1))
    .如果真 (是否为空 (项目数据2))
        返回 (-1)
    .如果真结束
    .计次循环首 (取数组成员数 (项目数据2), 序号)
        项 = __ycTreeInsertText (m_hWnd, 父, 项目数据2[序号].项目文本, 项目数据2[序号].图片索引, 项目数据2[序号].选中图片索引, 项目数据2[序号].项目数值, 项目数据2[序号].是否加粗, 加入方式)
        .如果真 (项 = 0)
            返回 (-1)
        .如果真结束
        项目数据2[序号].项目句柄 = 项
    .计次循环尾 ()
.否则
    项 = __ycTreeInsertText (m_hWnd, 父, 项目数据1.项目文本, 项目数据1.图片索引, 项目数据1.选中图片索引, 项目数据1.项目数值, 项目数据1.是否加粗, 加入方式)
    .如果真 (项 = 0)
        返回 (-1)
    .如果真结束
.如果结束
.如果真 (加入完成后是否排序)
    排序 (真, )
.如果真结束
.如果真 (是否为空 (项目数据1))
    返回 (0)
.如果真结束
返回 (__ycTreeIndex (m_hWnd, 项))`
    case '遍历句柄_子项目':
      return `.局部变量 父, 整数型
.局部变量 序号, 整数型
.局部变量 数据, 项目数据
清除数组 (项目数据)
父 = 句柄取索引 (父项目句柄)
.如果真 (父 < 0 且 父项目句柄 != 0)
    返回 (0)
.如果真结束
.计次循环首 (取项目数 (), 序号)
    .如果真 (取父项目 (序号 - 1) = 父)
        数据.项目文本 = 取项目文本 (序号 - 1)
        数据.项目句柄 = __ycTreeHandle (m_hWnd, 序号 - 1)
        .如果真 (是否提取项目数值)
            数据.项目数值 = 取项目数值 (序号 - 1)
        .如果真结束
        加入成员 (项目数据, 数据)
    .如果真结束
.计次循环尾 ()
返回 (取数组成员数 (项目数据))`
    case '取项目文本':return '__ycTreeText (m_hWnd, 项目索引)'
    case '取项目文本W':return '__ycTreeWide (m_hWnd, 项目索引)'
    case '取项目文本_句柄':return '__ycTreeText (m_hWnd, '+via+')'
    case '取项目文本_句柄W':return '__ycTreeWide (m_hWnd, '+via+')'
    case '置项目文本':return action(42,'项目索引','0','欲置入的项目文本')
    case '置项目文本W':return '__ycTreeSetWide (m_hWnd, 项目索引, 欲置入的项目文本)'
    case '清空':return action(8)
    case '强制刷新':return action(7)
    case '扩展全部':return action(14,'0','选择 (不扩展第一项, 1, 0)')
    case '收缩全部':return action(15)
    case '取子项目数':return action(35,'选择 (是否为空 (项目索引), 取现行选中项 (), 项目索引)')
    case '取父项目文本':return '__ycTreeText (m_hWnd, 取父项目 (项目索引))'
    case '置背景色':return action(46,'0','背景颜色')
    case '置项目间隔':return action(48,'0','选择 (是否为空 (间隔距离), 16, 间隔距离)')
    case '置文本颜色':return action(5,'0','文本颜色')
    case '置连线颜色':return action(6,'0','连线颜色')
    case '使用复选框':return action(9,'0','1')
    case '使用热点跟踪':return action(10,'0','1')
    case '禁止滚动条':return action(11,'0',flag('禁止'))
    case '禁止水平滚动条':return action(12,'0',flag('禁止'))
    case '使用整行选择':return action(13,'0',flag('是否使用'))
    case '选中项目':return action(37,'项目索引',flag('是否选中'))
    case '加粗':return action(38,'项目索引','1')
    case '加粗_句柄':return action(38,action(44,'0','项目索引'),'1')
    case '取消加粗':return action(38,'项目索引')
    case '置图片':return action(39,'项目索引','图片索引')
    case '置选中图片':return action(40,'项目索引','图片索引')
    case '置项目数值':return action(41,'项目索引','欲置入的项目数值')
    case '句柄取索引':return action(44,'0','欲查找句柄')
    case '置现行选中项_句柄':return action(33,action(44,'0','项目句柄'))
    case '查找项目数值':return action(22,'0','项目数值')
    case '双击项目':return action(51,via)
    case '查找项目_外部':
      return `.局部变量 序号, 整数型
.局部变量 选项值, 整数型
.局部变量 搜索进度文本, 文本型
.如果真 (结果树型框句柄 = m_hWnd 或 __ycTree (结果树型框句柄, 0, 0, 0, “”) = 0)
    返回 (0)
.如果真结束
.如果真 (是否为空 (搜索状态回调Call) = 假)
    .计次循环首 (取项目数 (), 序号)
        .如果真 (取父项目 (序号 - 1) >= 0 且 取子项目数 (序号 - 1) > 0)
            搜索进度文本 = “正在搜索[” + 取项目文本 (序号 - 1) + “]...”
            __ycTreeReport (搜索状态回调Call, 搜索进度文本, 0)
        .如果真结束
    .计次循环尾 ()
.如果真结束
选项值 = 选择 (查找结果是否扩展, 1, 0) + 选择 (是否同步图标, 2, 0) + 选择 (搜索时禁止重绘, 4, 0)
返回 (__ycTree (m_hWnd, 52, 结果树型框句柄, 选项值, 欲查找的文本))`
    case '查找项目':
      return `.局部变量 位置, 整数型
位置 = ${action(21,'0','选择 (精确查找, 1, 0)','项目文本')}
项目句柄 = 索引取句柄 (位置)
返回 (位置)`
    case '排序':
      return `.局部变量 序号, 整数型
.如果真 (排序1级缩进)
    ${action(16)}
.如果真结束
.计次循环首 (取项目数 (), 序号)
    .如果真 (取缩进层次 (序号 - 1) >= 排序指定层次)
        ${action(34,'序号 - 1')}
    .如果真结束
.计次循环尾 ()`
  }
}

export function treeUnavailable(owner:string,name:string):string|undefined{
  if(owner!=='外部树型框'||name==='取所有父项目'||body(name)!==undefined)return
  return '树型框仅支持当前进程、当前线程的标准控件操作'
}

export function adaptTree(owner:string,name:string,part:string):string{
  if(owner!=='外部树型框')return part
  const signature=part.match(/^\.子程序 [^\n]+\n(?:\.参数 [^\n]+\n)*/)?.[0]
  let code=body(name)
  if(!signature||!code)return part
  const type=signature.split('\n')[0].split(',')[1]?.trim()
  if(type&&!code.includes('\n'))code='返回 ('+code+(type==='逻辑型'?' != 0':'')+')'
  return signature.replace('搜索状态回调Call, 整数型','搜索状态回调Call, 子程序指针')+code+'\n'
}
