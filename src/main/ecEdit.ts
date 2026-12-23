export function adaptEdit(owner:string,name:string,part:string):string {
  if(owner!=='类_编辑框透明'&&owner!=='类_编辑框菜单')return part
  const signature=part.match(/^\.子程序 [^\n]+\n(?:\.参数 [^\n]+\n)*/)?.[0]
  if(!signature)return part
  if(owner==='类_编辑框菜单'){
    switch(name){
      case '添加编辑框':return signature+'New_call = __ycEditMenuAttach (New_call, 参_编辑框句柄, 参_插入位置, 参_菜单标题)\n'
      case '添加子菜单':return signature+'__ycEditMenuAdd (New_call, 参_编辑框句柄, 参_菜单消息.名称, 参_菜单消息.是否插入, 到整数 (参_菜单消息.事件))\n'
      case '重置菜单':return signature+'__ycEditMenuClear (New_call, 参_编辑框句柄, 0)\n'
      case '移除编辑框':return signature+'__ycEditMenuClear (New_call, 参_编辑框句柄, 1)\n'
      case '移除全部':return signature+'__ycEditMenuClear (New_call, 0, 2)\nNew_call = 0\n'
    }
    return part
  }
  switch(name){
    case '初始化':
      return signature+'集_子类化_编辑框 = __ycEditTransparent (集_子类化_编辑框, 参_窗口句柄, 参_编辑框.取窗口句柄 (), 参_字体颜色)\n'
    case '_销毁':case '销毁':
      return signature+'集_子类化_编辑框 = __ycEditTransparent (集_子类化_编辑框, 0, 0, 0)\n'
  }
  return part
}
