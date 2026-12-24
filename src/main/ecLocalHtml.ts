// Only substituted for the verified Jingyi release. No COM address is ever
// stored in an integer. The runtime checks document provenance on each read.
function ready(source:boolean){
  return `.局部变量 开始时间, 整数型
.局部变量 文档, 对象
.局部变量 内容, 文本型
.如果 (是否为空 (网页文档对象))
    .如果真 (初始化 (浏览器窗口句柄) = 假)
        返回 (假)
    .如果真结束
    文档 = 集_网页文档
.否则
    文档 = 网页文档对象
.如果结束
.如果真 (欲判断的关键字 = “” 或 __ycHtmlLocal (文档) = 假)
    返回 (假)
.如果真结束
.如果真 (是否为空 (超时返回))
    超时返回 = 5000
.如果真结束
开始时间 = 取启动时间 ()
.判断循环首 (真)
    内容 = __ycHtmlContent (文档, ${source?'真':'假'})
    .如果真 (寻找文本 (内容, 欲判断的关键字, , ${source?'是否区分大小写':'假'}) != -1)
        返回 (真)
    .如果真结束
    .如果真 (取启动时间 () - 开始时间 >= 超时返回)
        返回 (假)
    .如果真结束
    处理事件 ()
    延时 (10)
.判断循环尾 ()
返回 (假)`
}

const output=[
  ['网页地址','URL'],['控件类型','tagName'],['元素标题','innerText'],
  ['元素名称','name'],['元素ID','id'],['链接地址','href'],['引用代码','outerHTML'],
]
const methods:Record<string,string>={
  初始化:`集_窗口句柄 = 0
.如果真 (网页_取网页文档对象 (浏览器句柄, 集_网页文档) = 假)
    返回 (假)
.如果真结束
集_窗口句柄 = 浏览器句柄
返回 (真)`,
  网页_取网页文档对象:`文档对象 = __ycHtmlDoc (浏览器句柄)
返回 (文档对象.是否为空 () = 假)`,
  网页_取文本:'返回 (__ycHtmlContent (集_网页文档, 假))',
  网页_取源码:'返回 (__ycHtmlContent (集_网页文档, 真))',
  网页_取坐标元素:`.局部变量 元素, 对象
.局部变量 文档, 对象
元素 = __ycHtmlPoint (集_窗口句柄, 横坐标, 纵坐标)
.如果真 (元素.是否为空 ())
    返回 (元素)
.如果真结束
文档 = 元素.读对象型属性 (“ownerDocument”, )
${output.map(([name,key])=>`.如果真 (是否为空 (${name}) = 假)
    ${name} = ${key==='URL'?'文档':'元素'}.读文本属性 (“${key}”, )
.如果真结束`).join('\n')}
返回 (元素)`,
  就绪判断_文本关键字:ready(false),
  就绪判断_源码关键字:ready(true),
}

export function adaptLocalHtml(owner:string,name:string,part:string){
  if(!owner&&name==='网页_置浏览器代理'){
    const header=part.match(/^\.子程序 [^\n]+\n\.参数 代理IP, 文本型[^\n]*\n/)?.[0]
    // Avoid resetting a session that already uses this exact endpoint.
    return header?header+`.如果真 (__ycSessionProxyInfo () != 代理IP)
    __ycSessionProxy (代理IP)
.如果真结束
`:part
  }
  if(owner!=='普通填表'||typeof methods[name]!=='string')return part
  let header=part.match(/^\.子程序 [^\n]+\n(?:\.参数 [^\n]+\n)*/)?.[0]
  if(!header)return part
  // The module describes all seven text arguments as output variables.
  // Preserve their optionality and explicitly write back supplied slots.
  if(name==='网页_取坐标元素')header=header.replace(/, 文本型, 可空/g,', 文本型, 参考 可空')
  return header+methods[name]+'\n'
}
