// Keep Jingyi's object / parent + child-id representation. The runtime owns
// the underlying COM references and limits navigation to the initial HWND.
function relative(out:string,mode:number|'hit',arg='0',guard=''){
  const call=mode==='hit'?'__ycAccHit (容器, 参数_左边, 参数_顶边)':
    `__ycAccRelative (容器, ${mode}, ${arg}, m_id)`
  return `.局部变量 节点, 变体型
.局部变量 容器, 对象
${guard}
.如果 (m_id = 0)
    容器 = m_self
.否则
    容器 = m_parent
.如果结束
节点 = ${call}
.判断开始
.判断 (节点.取类型 () = 1)
    ${out}.创建自ID (到整数 (节点.取数值 ()), 容器)
.判断 (节点.取类型 () = 5)
    ${out}.创建自对象 (节点.取对象 ())
.默认
    返回 (假)
.判断结束
返回 (取反 (${out}.是否空 ()))`
}
const methods:Record<string,string>={
  创建自屏幕坐标:`m_parent = __ycAccOpen (0)
m_self = __ycAccPoint (参数_X, 参数_Y)
m_id = __ycAccPointChild (m_self)
.如果真 (m_id != 0)
    m_parent = m_self
    m_self = __ycAccOpen (0)
    返回 (真)
.如果真结束
返回 (取反 (m_self.是否为空 ()))`,
  命中测试:relative('参数_元素','hit'),
  创建自窗口句柄:`m_id = 0
m_parent = __ycAccOpen (0)
m_self = __ycAccOpen (参数_窗口句柄)
返回 (取反 (m_self.是否为空 ()))`,
  创建自对象:`m_id = 0
m_parent = __ycAccOpen (0)
.如果真 (__ycAccWindow (参数_对象) = 0)
    m_self = __ycAccOpen (0)
    返回 ()
.如果真结束
m_self = 参数_对象`,
  创建自ID:`m_id = 0
m_self = __ycAccOpen (0)
.如果真 (参数_ID <= 0 或 __ycAccWindow (参数_父对象) = 0)
    m_parent = __ycAccOpen (0)
    返回 ()
.如果真结束
m_id = 参数_ID
m_parent = 参数_父对象`,
  取窗口句柄:`.如果真 (m_id != 0)
    返回 (__ycAccWindow (m_parent))
.如果真结束
返回 (__ycAccWindow (m_self))`,
  取子元素:relative('参数_子元素',1,'参数_索引',`.如果真 (m_id != 0)
    返回 (假)
.如果真结束`),
  枚举子元素:`.局部变量 子元素, 类_Accessible
.局部变量 总数, 整数型
.局部变量 索引, 整数型
清除数组 (参数_子元素组)
总数 = 取子元素总数 ()
.计次循环首 (总数, 索引)
    .如果真 (取子元素 (索引, 子元素))
        加入成员 (参数_子元素组, 子元素)
    .如果真结束
.计次循环尾 ()
返回 (取数组成员数 (参数_子元素组))`,
  取焦点元素:relative('参数_焦点元素',2),
  取选择元素:relative('参数_选择元素',3),
  取角色文本:'返回 (__ycAccLabel (假, 取角色 ()))',
  取状态文本:'返回 (__ycAccLabel (真, 取状态 ()))',
  导航:relative('参数_返回元素',4,'参数_标志',`.如果真 (是否为空 (参数_开始元素) = 假)
    返回 (参数_开始元素.导航 (参数_标志, , 参数_返回元素))
.如果真结束`),
  取位置:`.局部变量 区域, 字节集
.如果 (m_id = 0)
    区域 = __ycAccBounds (m_self, 0)
.否则
    区域 = __ycAccBounds (m_parent, m_id)
.如果结束
.如果真 (取字节集长度 (区域) = 16)
    参数_左边 = 取字节集数据 (区域, #整数型, 1)
    参数_顶边 = 取字节集数据 (区域, #整数型, 5)
    参数_宽度 = 取字节集数据 (区域, #整数型, 9)
    参数_高度 = 取字节集数据 (区域, #整数型, 13)
.如果真结束`,
}
export function adaptAccessible(owner:string,name:string,part:string){
  if(owner!=='类_Accessible')return part
  const code=methods[name]
  const signature=part.match(/^\.子程序 [^\n]+\n(?:\.参数 [^\n]+\n)*/)?.[0]
  return signature&&typeof code==='string'?signature+code+'\n':part
}
