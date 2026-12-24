// Only used after the Jingyi version check. Integer spellings of project
// callbacks are normalized here so neither backend truncates a code pointer.
export function adaptJob(name:string,part:string){
  let header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  if(!header)return part
  switch(name){
    case '取指针地址_子程序指针':
    case '程序_取子程序地址':
      return header.split('\n')[0]+'\n.参数 _yc目标, 子程序指针\n.参数 _yc个数, 整数型\n返回 (__ycRemember (_yc目标, _yc个数))\n'
    case '线程_创建许可证':return header+`.局部变量 结果, 线程许可证
结果.锁信号量 = __ycSectionCreate ()
返回 (结果)
`
    case '线程_进入许可区':return header+'__ycSectionEnter (进入许可证.锁信号量)\n'
    case '线程_退出许可区':return header+'__ycSectionLeave (进入许可证.锁信号量)\n'
    case '线程_删除许可证':return header+`.如果 (是否为空 (进入许可证))
    __ycSectionDrop (0, 真)
.否则
    __ycSectionDrop (进入许可证.锁信号量, 假)
.如果结束
`
    case '线程_等待':return header+'返回 (__ycJobWait (线程句柄, 超时))\n'
    case '程序_取参数个数':return header.replace('参_被扫描函数指针','_yc静态参数个数')+'返回 (_yc静态参数个数)\n'
  }
  if(!/^(线程_启动(?:[12]|多参_(?:整数型|文本型)|_(?:4字节|8字节|文本型))?|程序_执行整数子程序1|程序_Call|调用子程序_|调用子程序_数组)$/.test(name))return part
  const proc=header.match(/^\.参数 ([^,]+),/m)?.[1]
  if(!proc)return part
  header=header.replace(/^(\.参数 [^,]+), (?:整数型|子程序指针)/m,'$1, 子程序指针')
  const names=(n:number)=>Array.from({length:n},(_,i)=>'参数'+(i+1)).join(', ')
  if(name==='程序_执行整数子程序1')return header+'返回 (__ycCallInt (子程序, 参数一, 参数二, 参数三))\n'
  if(name==='程序_Call')return header+'返回 (__ycCallFive ('+proc+', '+names(5)+'))\n'
  if(name==='调用子程序_')return header+'返回 (__ycCallMany ('+proc+', '+names(15)+'))\n'
  if(name==='调用子程序_数组'){
    const items=Array.from({length:15},(_,i)=>'实参['+(i+1)+']').join(', ')
    return header+`.局部变量 实参, 整数型, , "15"
.局部变量 序号, 整数型
.如果真 (是否为C调用 或 取数组成员数 (参数数组) > 15)
    返回 (0)
.如果真结束
.计次循环首 (取数组成员数 (参数数组), 序号)
    实参[序号] = 参数数组[序号]
.计次循环尾 ()
返回 (__ycCallMany (${proc}, ${items}))
`
  }
  // This private argument is supplied by bindCall, never by user code.
  header=header.replace(/^(\.参数 [^\n]*\n)/m,'$1.参数 _yc回调参数数, 整数型\n')
    .replace(/, 通用型, 参考 可空/g,', 通用型, 可空')
  const ten=name.startsWith('线程_启动_')
  const multi=name.startsWith('线程_启动多参_')
  const args=ten?names(10):multi?name.endsWith('文本型')?'整数1, 文本1, 文本2, 文本3, 文本4':names(5):'要传去子程序的参数'
  const suspended=ten?'创建后是否挂起线程':'假'
  return header+`.局部变量 工作句柄, 整数型
工作句柄 = __ycLaunch (${proc}, _yc回调参数数, ${suspended}, ${args})
线程ID = __ycJobId (工作句柄)
`+(name==='线程_启动2'?`线程句柄 = 工作句柄
.如果真 (是否为空 (线程句柄) 且 工作句柄 != 0)
    线程_关闭句柄 (工作句柄)
.如果真结束
返回 (工作句柄 != 0)
`:'返回 (工作句柄)\n')
}

export function adaptJobClass(owner:string,name:string,part:string){
  if(owner!=='类_时钟'&&owner!=='类_线程池')return part
  const header=part.match(/^\.子程序 [^\n]*\n(?:\.参数 [^\n]*\n)*/)?.[0]
  if(!header)return part
  if(owner==='类_时钟'){
    switch(name){
      case '创建':return header+`__ycCloseQueue (hTimer, -1)
集_时钟周期 = 选择 (是否为空 (时钟周期), 1000, 时钟周期)
hTimer = __ycPeriodic (子程序, 集_时钟周期, 时钟参数)
.如果真 (hTimer = 0)
    集_时钟周期 = 0
.如果真结束
返回 (hTimer != 0)
`
      case '置周期':return header+`.如果真 (时钟周期 = 集_时钟周期)
    返回 (真)
.如果真结束
.如果真 (__ycChangePeriod (hTimer, 时钟周期))
    集_时钟周期 = 时钟周期
    返回 (真)
.如果真结束
返回 (假)
`
      case '销毁':return header+'返回 (置周期 (0))\n'
      case '_销毁':return header+'__ycCloseQueue (hTimer, -1)\n'
    }
  }else{
    switch(name){
      case '启动':return header+`.如果真 (线程池_状态)
    返回 (假)
.如果真结束
成员_线程池IOCP = __ycWorkers (处理函数, 线程数, 超时返回)
线程池_状态 = 成员_线程池IOCP != 0
返回 (线程池_状态)
`
      case '加入工作':return header+'返回 (__ycSubmit (成员_线程池IOCP, 任务参数))\n'
      case '关闭':return header+`.如果真 (取反 (线程池_状态) 或 执行函数 != 0)
    返回 (假)
.如果真结束
线程池_状态 = 假
返回 (__ycCloseQueue (成员_线程池IOCP, 选择 (是否为空 (等待时间), 5000, 等待时间)))
`
      case '_销毁':return header+'__ycCloseQueue (成员_线程池IOCP, -1)\n'
    }
  }
  return part
}
