// EC controls use 32-bit HWND values, never an address. All operations also
// validate the real window class, process and GUI thread inside the bridge.
function op(id:number,a='0',b='0',value='0'){
  return '__ycLvOp (集_目标句柄, '+[id,a,b,value].join(', ')+')'
}
const get=(id:number,a?:string,b?:string)=>'返回 ('+op(id,a,b)+')'
const methods:Record<string,string>={
  _初始化:'集_目标句柄 = 0\n集_外部控件 = 假',
  _置外部操作:'集_目标句柄 = 0\n集_外部控件 = 真',
  _销毁外部操作:'集_外部控件 = 假',
  _销毁:'集_目标句柄 = 0',
  初始化:`集_目标句柄 = 0
.如果真 (集_外部控件 或 $2 或 ($3 != “” 且 到小写 ($3) != “syslistview32”))
返回 (假)
.如果真结束
.如果真 (__ycLvOp ($1, 0, 0, 0, 0) != 1)
返回 (假)
.如果真结束
集_目标句柄 = $1
返回 (真)`,
  取标题:'返回 (__ycLvTitle (集_目标句柄, 假, $1, $2, $3))',
  置标题:'__ycLvSetTitle (集_目标句柄, 假, $1, $2, $3)',
  取列标题:'返回 (__ycLvTitle (集_目标句柄, 真, $1, 0, 260))',
  置列标题:'返回 (__ycLvSetTitle (集_目标句柄, 真, $1, 0, $2))',
  插入表项:'返回 (__ycLvInsert (集_目标句柄, 选择 (是否为空 ($1), -1, $1), $2, 选择 (是否为空 ($3), -1, $3), 选择 (是否为空 ($4), -1, $4), $5, $6))',
  插入列:'返回 (__ycLvColumn (集_目标句柄, 选择 (是否为空 ($1), -1, $1), $2, 选择 (是否为空 ($3), 50, $3), $4, 选择 (是否为空 ($5), -1, $5), $6))',
  查找表项:'返回 (__ycLvFind (集_目标句柄, $2, $1, 是否为空 ($3) 或 $3, $4, 假, 0))',
  查找表项数值:'返回 (__ycLvFind (集_目标句柄, $1, “”, 假, $3, 真, $2))',
  取表项数:get(1),
  取列数:get(2),
  取已选择表项数:get(3),
  是否被选择:'返回 ('+op(4,'$1')+' = 1)',
  取列宽:get(5,'$1'),
  取当前状态图片:get(6,'$1'),
  取图片:get(7,'$1','$2'),
  取缩进数目:get(8,'$1'),
  取表项数值:get(9,'$1'),
  置图片:op(10,'$1','$2','选择 (是否为空 ($3), -1, $3)'),
  置状态图片:op(11,'$1','0','选择 (是否为空 ($2), -1, $2)'),
  置缩进数目:op(12,'$1','0','$2'),
  置表项数值:op(13,'$1','0','$2'),
  选择表项:op(14,'$1','0','1'),
  取消表项选择:op(14,'$1'),
  删除表项:op(15,'$1'),
  全部删除:op(16),
  保证显示:op(17,'$1'),
  排列图标:op(18),
  置列宽:op(19,'$1','0','选择 (是否为空 ($2), -1, $2)'),
  删除列:op(20,'$1'),
  取列对齐方式:get(21,'$1'),
  取列图片:get(22,'$1'),
  图片是否居右:'返回 ('+op(23,'$1')+' = 1)',
  置列图片:op(24,'$1','0','选择 (是否为空 ($2), -1, $2)'),
  进入编辑:op(25,'$1'),
  取文本颜色:get(26),
  置文本颜色:op(27,'$1'),
  刷新显示:op(28),
  取第一项索引:get(29),
  取可显示数量:get(30),
  取文本背景颜色:get(31),
  置文本背景颜色:op(32,'$1'),
  取背景颜色:get(33),
  置背景颜色:op(34,'$1'),
  取类型:get(35),
  置类型:op(36,'$1'),
  取鼠标指针所在的索引:get(37),
  取项目行距:get(38),
  取编辑框句柄:get(39),
  单一选择:'返回 ('+op(40,'选择 (是否为空 ($1), -1, 选择 ($1, 1, 0))')+' = 1)',
  取现行选中项:get(41),
  置现行选中项:op(42,'$1'),
  取表项间距:`.局部变量 间距, 整数型
间距 = ${op(38,'选择 ($3, 1, 0)')}
$1 = 位与 (间距, 65535)
$2 = 位与 (右移 (间距, 16), 65535)`,
  取表项位置:`.局部变量 坐标, 字节集
坐标 = __ycLvPoint (集_目标句柄, $1)
.如果真 (取字节集长度 (坐标) != 8)
返回 (0)
.如果真结束
$2.X = 取字节集数据 (坐标, #整数型, 1)
$2.Y = 取字节集数据 (坐标, #整数型, 5)
返回 (1)`
}

export function adaptListView(owner:string,name:string,part:string){
  if(owner!=='外部超级列表框')return part
  const declaration=/^\.子程序 [^\n]+(?:\n\.参数 [^\n]+)*/.exec(part)?.[0]
  if(!declaration)return part
  const args=declaration.split('\n').map(line=>line.slice(4).split(',')[0].trim())
  const body=methods[name]
  if(typeof body!=='string')return part
  return declaration+'\n'+body.replace(/\$(\d+)/g,(_,n)=>args[Number(n)])+'\n'
}

export function listViewUnavailable(owner:string,name:string):string|undefined{
  if(owner!=='外部超级列表框')return
  if(name==='取背景图片'||name==='置背景图片')return '本地列表视图暂不支持背景图片传递'
  if(['取项目数据','高速插入表项','读超级列表框项目数据','列排序','快速排序'].includes(name))
    return '本地列表视图暂不支持带动态列数组的列表框信息结构'
}
