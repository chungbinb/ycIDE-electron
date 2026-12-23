export function adaptEdit(owner:string,name:string,part:string):string {
  if(owner!=='类_编辑框透明')return part
  const signature=part.match(/^\.子程序 [^\n]+\n(?:\.参数 [^\n]+\n)*/)?.[0]
  if(!signature)return part
  switch(name){
    case '初始化':
      return signature+'集_子类化_编辑框 = __ycEditTransparent (集_子类化_编辑框, 参_窗口句柄, 参_编辑框.取窗口句柄 (), 参_字体颜色)\n'
    case '_销毁':case '销毁':
      return signature+'集_子类化_编辑框 = __ycEditTransparent (集_子类化_编辑框, 0, 0, 0)\n'
  }
  return part
}
