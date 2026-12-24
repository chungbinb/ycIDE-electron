type Parameter='text'|'int'|'bool'|'bytes'|'array'|'paths'|'out'
type Result='int'|'object'|'bool'|'bytes'
export const dialogIntrinsics=new Map<string,{op:number,result:Result,params:Parameter[]}>([
  ['__ycOpenWith',{op:12051,result:'bool',params:['int','bytes']}],
  ['__ycFiles',{op:12052,result:'int',params:['bool','bool','bool','bytes','int','bytes','int','array','bytes','int','out']}],
  ['__ycChooseFont',{op:12053,result:'object',params:['text','int','int','bool','bool','bool','bool']}],
  ['__ycBrowse',{op:12054,result:'bytes',params:['bytes','bool','bytes','bool','bool','int']}],
  ['__ycLocate',{op:12055,result:'bool',params:['bytes','paths']}],
  ['__ycAssociatedApp',{op:12056,result:'bytes',params:['bytes','bool','out']}],
  ['__ycVirtualFolder',{op:12057,result:'bool',params:['int']}],
  ['__ycReadLink',{op:12058,result:'bool',params:['bytes','array','out','out']}],
  ['__ycPublishTasks',{op:12551,result:'bool',params:['paths']}],
  ['__ycCenterNextMessage',{op:12552,result:'bool',params:['int']}],
  ['__ycCancelCenterMessage',{op:12553,result:'bool',params:['int']}],
  ['__ycCopyMenu',{op:12554,result:'bool',params:['bytes','bytes']}],
])

// The verified module exports WIN32_FIND_DATAW with nested FILETIME members.
// Its 592-byte layout is the same on both Windows architectures.
function readLinkBody(){
  const times=['ftCreationTime','ftLastAccessTime','ftLastWriteTime']
  const names=['dwFileAttributes',...times.flatMap(n=>[n+'._StructMem_0x012A1E',n+'._StructMem_0x012A1F']),
    'nFileSizeHigh','nFileSizeLow','dwReserved0','dwReserved1']
  const outputs=['命令行','图标路径','起始位置','备注','快捷键','运行方式']
  const values=['信息[2]','信息[3]','信息[4]','信息[5]','热键值','显示方式']
  return `.局部变量 信息, 字节集, , "0"
.局部变量 热键值, 整数型
.局部变量 显示方式, 整数型
.局部变量 位置, 整数型
.局部变量 属性, 字节集
.如果真 (__ycReadLink (lnk路径, 信息, 热键值, 显示方式) = 假)
    返回 ({})
.如果真结束
${outputs.map((n,i)=>'.如果真 (是否为空 ('+n+') = 假)\n    '+n+' = '+values[i]+'\n.如果真结束').join('\n')}
.如果真 (是否为空 (文件的信息) = 假)
    属性 = 信息[6]
${names.map((n,i)=>'    文件的信息.'+n+' = 取字节集数据 (属性, #整数型, '+(4*i+1)+')').join('\n')}
    .计次循环首 (520, 位置)
        文件的信息.cFileName[位置] = 取字节集数据 (属性, #字节型, 44 + 位置)
    .计次循环尾 ()
    .计次循环首 (28, 位置)
        文件的信息.cAlternateFileName[位置] = 取字节集数据 (属性, #字节型, 564 + 位置)
    .计次循环尾 ()
.如果真结束
返回 (信息[1])`
}

// Called only for the verified Jingyi module. COM interfaces and Windows
// handles stay in the native bridge.
export function adaptDialog(part:string, owner:string, name:string):string {
  if(owner==='类_通用对话框'){
    const header=part.match(/^\.子程序 [^\n]+\n(?:\.参数 [^\n]+\n)*/)?.[0]
    if(header&&name==='SetOpenFileNameWHook')return header+'_ycPresetEnabled = 真\n返回 (_ycPresetEnabled)\n'
    if(header&&name==='RemoveOpenFileNameWHook')return header+'_ycPresetEnabled = 假\n'
    // The module completes the open request at CDN_INITDONE with wszFilePath.
    // Only the instance that enabled this behavior can consume its own preset.
    if(name==='打开文件'||name==='多选文件'){
      part=part.replace(/^(?!\.)(?=\S)/m,'.如果真 (_ycPresetEnabled)\n    返回 (__ycPresetPath (wszFilePath))\n.如果真结束\n')
    }
  }
  // The A form of OPENFILENAME uses ANSI buffers with embedded separators.
  // Keep the module's byte-level filter/list operations until it asks for text.
  if((!owner&&['对话框_打开文件','对话框_另存文件','对话框_打开文件多选框'].includes(name))||
    (owner==='类_通用对话框'&&['打开文件','保存文件','多选文件'].includes(name))){
    return part.replace(/到字节集 \(/g,'__ycAnsi (').replace(/到文本 \(/g,'__ycDialogText (')
  }
  let body=''
  if(!owner&&name==='SetMessageBoxHook')body='返回 (__ycCenterNextMessage (hwndParent))'
  if(!owner&&name==='RemoveMessageBoxHook')body='返回 (__ycCancelCenterMessage (hwndParent))'
  if(!owner&&name==='系统_遍历右键菜单并执行W')body='返回 (__ycCopyMenu (文件路径, 欲执行的菜单))'
  if(!owner&&name==='程序_自定义列表项目W'){
    body=`.局部变量 列表, 字节集, , "0"
.局部变量 序号, 整数型
.计次循环首 (取数组成员数 (任务列表项目), 序号)
    加入成员 (列表, 任务列表项目[序号].目标)
    加入成员 (列表, 任务列表项目[序号].命令行)
    加入成员 (列表, 任务列表项目[序号].图标路径)
    加入成员 (列表, 任务列表项目[序号].起始位置)
    加入成员 (列表, 任务列表项目[序号].标题)
.计次循环尾 ()
返回 (__ycPublishTasks (列表))`
  }
  if(owner==='类_通用对话框'&&name==='选择字体'&&part.includes('ChooseFontA (')){
    body='返回 (__ycChooseFont (字体名称, 字体大小, 字体颜色, 加粗, 倾斜, 删除线, 下划线))'
  }else if(!owner&&name==='对话框_打开方式W'&&part.includes('SHOpenWithDialog (')){
    body='返回 (__ycOpenWith (父窗口的句柄, 文件路径))'
  }else if(!owner&&name==='系统_取桌面快捷方式W'&&part.includes('.参数 文件的信息, WIN32_FIND_DATAW,')){
    // The binary marks managed output parameters as optional without the
    // scalar pass-by-reference flag. Preserve writeback for these outputs.
    part=part.replace(/^(\.参数 (?:文件的信息|命令行|图标路径|起始位置|备注), [^,]+, )可空/gm,'$1参考 可空')
    body=readLinkBody()
  }else if(!owner&&name==='目录_浏览W'&&part.includes('SHBrowseForFolderW (')){
    body='返回 (__ycBrowse (标题, 显示文件, 初始目录, 地址栏, 新样式, 父窗口句柄))'
  }else if(!owner&&name==='文件_定位多个W'&&part.includes('SHOpenFolderAndSelectItems (')){
    body='返回 (__ycLocate (所在文件夹, 欲定位的文件或文件夹))'
  }else if(!owner&&name==='文件_取关联W'&&part.includes('.参数 hKey, 整数型, 参考 可空')){
    body=`.局部变量 关联键, 整数型
.局部变量 关联路径, 字节集
关联路径 = __ycAssociatedApp (文件扩展名, 是否为空 (hKey) = 假, 关联键)
.如果真 (是否为空 (hKey) = 假)
    hKey = 关联键
.如果真结束
返回 (关联路径)`
  }else if(!owner&&name==='目录_打开虚拟文件夹'&&part.includes('SHGetSpecialFolderLocation (')){
    body='返回 (__ycVirtualFolder (csidl))'
  }else if(!owner&&name==='OpenWindowsDlg'&&part.includes('.参数 GetDisplayName, 字节集, 参考 数组')){
    body=`.局部变量 选中编码, 整数型
.局部变量 数量, 整数型
选中编码 = -1
数量 = __ycFiles (isMultiSelect, IsSave, IsPickFolder, FilterSpec, FilterSpecIndex, SetTitle, hWnd, GetDisplayName, InitialFolder, SetCodingOption, 选中编码)
.如果真 (是否为空 (GetCodingItem) = 假 且 选中编码 >= 0)
    GetCodingItem = 选中编码
.如果真结束
返回 (数量)`
  }
  if(!body)return part
  const header=part.split('\n').filter(line=>/^\.(子程序|参数) /.test(line))
  return header.join('\n')+'\n'+body+'\n'
}
