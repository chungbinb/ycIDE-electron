// Marshal the EC structure field by field. The taskbar interface, HICON copy,
// native image list and callback addresses never enter the module's integer slots.
function encode(button:string):string {
  const args=['掩码','ID','图片索引','图标','提示文本','按钮风格'].map(field=>button+'.'+field)
  return '__ycThumbEncode ('+args.join(', ')+')'
}

const ready=`.如果真 (_ycTaskId = 0)
    返回 (假)
.如果真结束`

export function taskbarMethod(name:string):string|undefined {
  switch(name){
    case '添加按钮':return `.局部变量 编码结果, 字节集
.局部变量 按钮数量, 整数型
.局部变量 按钮序号, 整数型
${ready}
按钮数量 = 取数组成员数 (参数_缩略图按钮组)
.如果真 (按钮数量 < 1 或 按钮数量 > 7)
    返回 (假)
.如果真结束
.计次循环首 (按钮数量, 按钮序号)
    编码结果 = 编码结果 + ${encode('参数_缩略图按钮组[按钮序号]')}
.计次循环尾 ()
返回 (__ycTaskSubmit (_ycTaskId, 参数_窗口句柄, 假, 编码结果))`
    case '修改按钮':return ready+'\n返回 (__ycTaskSubmit (_ycTaskId, 参数_窗口句柄, 真, '+encode('参数_缩略图按钮')+'))'
    case '置按钮图片组':return ready+'\n返回 (__ycTaskImages (_ycTaskId, 参数_窗口句柄, 参数_图片组))'
    case '事件_任务栏按钮被创建':return '__ycThumbCreated (参数_事件指针, 参数_窗口句柄)'
    case '事件_任务栏按钮被单击':return '__ycThumbClick (参数_事件指针, 参数_窗口句柄)'
  }
}
