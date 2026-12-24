// Jingyi 10.3.5 keeps a BITMAPINFO and pixels in one byte array. Its old
// RtlMoveMemory and lstrcpyn calls pass buffer addresses as 32-bit integers.
// Keep the DIB in a managed byte array and only send GDI handles to the class.
const attach = `位图句柄 = __ycBitmapCreate (位图数据)
.如果真 (位图句柄 = 0)
    释放旧位图 ()
    返回 (假)
.如果真结束
场景句柄 = CreateCompatibleDC (屏幕设备句柄)
旧位图句柄 = SelectObject (场景句柄, 位图句柄)
.如果真 (旧位图句柄 = 0)
    释放旧位图 ()
    返回 (假)
.如果真结束`

const refresh = `.局部变量 当前数据, 字节集
.如果真 (位图句柄 = 0)
    返回 ()
.如果真结束
SelectObject (场景句柄, 旧位图句柄)
当前数据 = __ycBitmapData (位图句柄, 位图数据)
SelectObject (场景句柄, 位图句柄)
.如果真 (当前数据 != {})
    位图数据 = 当前数据
    场景被更新 = 假
.如果真结束`

// With an uncompressed BITMAPINFOHEADER the palette (if any) starts at
// offset 40. Derive the stride from the depth and check it before allocating.
const newDib = `.参数 宽, 整数型
.参数 高, 整数型
.参数 深, 整数型
.参数 保留, 长整数型, 可空
.局部变量 调色表, 字节集
.局部变量 每行, 整数型
.如果真 (宽 < 1 或 高 < 1 或 深 < 1)
    返回 (假)
.如果真结束
.判断开始
.判断 (深 = 1)
    调色表 = 颜色表_1位深
.判断 (深 = 4)
    调色表 = 颜色表_4位深
.判断 (深 = 8)
    调色表 = 颜色表_8位深
.默认
    .如果真 (深 != 16 且 深 != 24 且 深 != 32)
        返回 (假)
    .如果真结束
.判断结束
.如果真 (宽 > 2147483616 ÷ 深)
    返回 (假)
.如果真结束
每行 = 扫描行对齐 (宽 * 深)
.如果真 (高 > (2147483593 - 取字节集长度 (调色表)) ÷ 每行)
    返回 (假)
.如果真结束
位图数据 = {40, 0, 0, 0} + 到字节集 (宽) + 到字节集 (高) + {1, 0} + 取字节集左边 (到字节集 (深), 2) + 取空白字节集 (24) + 调色表 + 取空白字节集 (每行 * 高)
返回 (真)`

const loadDib = `释放旧位图 ()
.如果真 (取字节集长度 (位图文件数据) < 54)
    返回 (假)
.如果真结束
.如果真 (取字节集左边 (位图文件数据, 2) != {66, 77})
    返回 (假)
.如果真结束
位图数据 = 取字节集右边 (位图文件数据, 取字节集长度 (位图文件数据) - 14)
.如果真 (取字节集数据 (位图文件数据, #整数型, 11) != 54 + 取颜色表大小 ())
    位图数据 = {}
    返回 (假)
.如果真结束
${attach}
返回 (真)`

// The codec and image list are held by the native adapter. Internal IDs
// remain usable for another instance of the class without narrowing a GDI+
// pointer or storing an IStream address in an integer.
function imageMethod(name:string) {
  switch(name){
    case '_初始化':return 'm_pBitmap = 0'
    case '_销毁':return '销毁 ()'
    case '销毁':return `.如果真 (m_pBitmap != 0)
    __ycImageCall (0, m_pBitmap, 0, 0, 0, 0)
    m_pBitmap = 0
.如果真结束`
    case '载入图像':return '销毁 ()\nm_pBitmap = __ycImageOpen (1, 图像数据)\n返回 (m_pBitmap != 0)'
    case '载入文件':return '返回 (载入图像 (读入文件 (文件名)))'
    case '取图片宽度':return '返回 (__ycImageCall (1, m_pBitmap, 0, 0, 0, 0))'
    case '取图片高度':return '返回 (__ycImageCall (2, m_pBitmap, 0, 0, 0, 0))'
    case '取图片尺寸':return '图片宽度 = 取图片宽度 ()\n图片高度 = 取图片高度 ()'
    case '置背景颜色':return 'm_pBrush = 选择 (背景颜色 < 0, 0, 位与 (背景颜色, 16777215) + 1)'
    case '转换到字节集':
      return '返回 (__ycImageSave (1, m_pBitmap, 转换格式, 选择 (是否为空 (JPG图片质量), 100, JPG图片质量), m_pBrush))'
    case '转换到文件':
      return `.局部变量 结果, 字节集
结果 = 转换到字节集 (转换格式, 选择 (是否为空 (JPG图片质量), 100, JPG图片质量))
.如果真 (结果 = {} 或 文件名 = “”)
    返回 (假)
.如果真结束
返回 (写到文件 (文件名, 结果))`
  }
}

function listMethod(name:string) {
  const call=(op:number, a='0', b='0')=>'__ycImageCall ('+op+', 集_图片组句柄, '+a+', '+b+', 0, 0)'
  switch(name){
    case '销毁图片组':return '.局部变量 成功, 整数型\n成功 = '+call(0)+'\n集_图片组句柄 = 0\n返回 (成功)'
    case '创建图片组':return `销毁图片组 ()
集_图片组句柄 = __ycImageCall (10, 0, 选择 (是否为空 (参_宽度), 32, 参_宽度), 选择 (是否为空 (参_高度), 32, 参_高度), 选择 (是否为空 (参_位深), 32, 参_位深), 选择 (是否为空 (图片组背景颜色), 16777215, 图片组背景颜色))
返回 (导出图片组 ())`
    case '取图片组尺寸':return '参_宽度 = '+call(12)+'\n参_高度 = '+call(13)+'\n返回 (参_宽度 > 0 且 参_高度 > 0)'
    case '取图片组图标数':return '返回 ('+call(14)+')'
    case '删除图标':return '返回 ('+call(11,'参_索引位置')+' != 0)'
    case '清空':return '返回 ('+call(11,'-1')+' != 0)'
    case '置图片组图标尺寸':return '返回 ('+call(15,'参_宽度','参_高度')+' != 0)'
    case '置图片组图标数':return '返回 ('+call(16,'图标数量')+' != 0)'
    case '取图片组背景颜色':return '返回 ('+call(17)+')'
    case '置图片组背景颜色':return '返回 ('+call(18,'背景颜色值')+' != 0)'
    case '替换图标':return '返回 ('+call(19,'替换位置索引','图标句柄')+' != 0)'
    case '替换位图':return '返回 ('+call(20,'替换位置索引','位图句柄')+')'
    case '置图片组句柄':return '集_图片组句柄 = 选择 (__ycImageCall (21, 句柄, 0, 0, 0, 0) != 0, 句柄, 0)'
    case '加入位图_从句柄':return '返回 ('+call(22,'位图句柄')+')'
    case '加入图标_从句柄':return '返回 ('+call(23,'图标句柄')+')'
    case '加入位图_从文件':return `.局部变量 位图, 整数型
.局部变量 索引, 整数型
位图 = 取图片句柄_从文件 (位图文件路径)
索引 = 加入位图_从句柄 (位图)
DeleteObject (位图)
返回 (索引)`
    case '加入图标_从文件':return '返回 (加入图标_从句柄 (取图标句柄_从文件 (图标文件路径)))'
    case '导出图片组':return `.局部变量 内容, 字节集
内容 = __ycImageSave (2, 集_图片组句柄, 0, 0, 0)
.如果真 (内容 = {})
    返回 ({})
.如果真结束
返回 ({77, 73, 84, 76, 0, 0, 0, 255} + 内容)`
    case '导入图片组':return `.局部变量 新组, 整数型
.如果真 (取字节集左边 (图片组字节集, 4) != {77, 73, 84, 76})
    返回 (假)
.如果真结束
新组 = __ycImageOpen (2, 取字节集中间 (图片组字节集, 9, 取字节集长度 (图片组字节集) - 8))
.如果真 (新组 = 0)
    返回 (假)
.如果真结束
销毁图片组 ()
集_图片组句柄 = 新组
返回 (真)`
  }
}

export function adaptImage(name:string,part:string):string {
  const signature=part.match(/^\.子程序 [^\n]+\n(?:\.参数 [^\n]+\n)*/)?.[0]
  if(!signature)return part
  switch(name){
    case '图片_屏幕截图':
      return signature+`.局部变量 图, 类_位图操作
.如果真 (屏幕宽度 <= 0 或 屏幕高度 <= 0)
    返回 ({})
.如果真结束
.如果真 (图.从屏幕创建 (0, 0, 屏幕宽度, 屏幕高度, 图片位数))
    返回 (图.取出位图数据 ())
.如果真结束
返回 ({})
`
    case 'GetImageFileToBitmap':
      return signature+'返回 (GetImageToBitmap (读入文件 (__ycImagePath (wszFileName))))\n'
    case 'GetImageToBitmap':
      return signature+'返回 (__ycLoadBitmap (imageData))\n'
    case 'CopyBitmap':
      return signature+'返回 (__ycCropBitmap (hBitmap, x, y, 选择 (是否为空 (cx), -1, cx), 选择 (是否为空 (cy), -1, cy)))\n'
    case 'SaveBitmapToImage':
      return signature+'返回 (__ycSaveBitmap (hBitmap))\n'
    case '图片_取宽度':
    case '图片_取高度':
      return signature+`.局部变量 图像, 类_图像格式转换类
.如果真 (图像.载入图像 (参_图片数据) = 假)
    .如果真 (取字节集长度 (参_图片数据) > 32767)
        返回 (0)
    .如果真结束
    .如果真 (图像.载入文件 (到文本 (参_图片数据)) = 假)
        返回 (0)
    .如果真结束
.如果真结束
返回 (图像.取图片${name==='图片_取宽度'?'宽':'高'}度 ())
`
    case '图片_转换':
      return signature+`.局部变量 结果, 字节集
.如果真 (转换格式 < 1 或 转换格式 > 5)
    返回 (假)
.如果真结束
结果 = 图片_转换Ex (图像数据, 转换格式, 保存路径, 含透明色)
返回数据 = 结果
返回 (结果 != {})
`
    case '图片_转换Ex':
      return signature+`.局部变量 图像, 类_图像格式转换类
.局部变量 后缀, 文本型
.局部变量 结果, 字节集
.如果真 (图像.载入图像 (图像数据) = 假)
    返回 ({})
.如果真结束
.如果真 (含透明色)
    图像.置背景颜色 (16777215)
.如果真结束
.判断开始
.判断 (转换格式 = 1)
    后缀 = “.bmp”
.判断 (转换格式 = 2)
    后缀 = “.jpg”
.判断 (转换格式 = 3)
    后缀 = “.gif”
.判断 (转换格式 = 4)
    后缀 = “.tiff”
.默认
    后缀 = “.png”
    转换格式 = 5
.判断结束
结果 = 图像.转换到字节集 (转换格式, 75)
.如果真 (结果 != {} 且 删首尾空 (保存路径) != “”)
    .如果真 (到小写 (取文本右边 (保存路径, 取文本长度 (后缀))) != 后缀)
        保存路径 = 保存路径 + 后缀
    .如果真结束
    写到文件 (保存路径, 结果)
.如果真结束
返回 (结果)
`
    case '图片_缩放_透明':
      return signature+'返回 (__ycImageScale (参_图片, 参_宽度, 参_高度))\n'
    case '创建图标自字节集':
      return signature+'返回 (__ycImageIcon (参数_字节集, 参数_索引, 参数_宽度, 参数_高度))\n'
  }
  return part
}

// Preserve the EC's x-first ordering and eight-connected non-white regions.
// Its pointer-based recursive walk is replaced with a bounded work queue.
const splitDots=`.局部变量 颜色, 整数型, , "0"
.局部变量 横, 整数型, , "0"
.局部变量 纵, 整数型, , "0"
.局部变量 标记, 逻辑型, , "0"
.局部变量 区块, 点阵
.局部变量 宽, 整数型
.局部变量 高, 整数型
.局部变量 位数, 整数型
.局部变量 起点, 整数型
.局部变量 头长, 整数型
.局部变量 行长, 整数型
.局部变量 x, 整数型
.局部变量 y, 整数型
.局部变量 i, 整数型
.局部变量 j, 整数型
.局部变量 首, 整数型
.局部变量 尾, 整数型
.局部变量 左, 整数型
.局部变量 右, 整数型
.局部变量 上, 整数型
.局部变量 下, 整数型
清除数组 (点阵数组)
.如果真 (取字节集长度 (位图) < 54)
返回 (0)
.如果真结束
宽 = 取字节集数据 (位图, #整数型, 19)
高 = 取字节集数据 (位图, #整数型, 23)
.如果真 (宽 <= 0 或 高 <= 0)
返回 (0)
.如果真结束
.如果真 (宽 > 16777216 ÷ 高)
返回 (0)
.如果真结束
位数 = 取字节集数据 (位图, #短整数型, 29)
起点 = 取字节集数据 (位图, #整数型, 11)
头长 = 取字节集数据 (位图, #整数型, 15)
.如果真 (位数 < 1 或 位数 > 32 或 起点 < 54 或 起点 > 取字节集长度 (位图) 或 头长 < 40 或 头长 > 起点 - 14)
返回 (0)
.如果真结束
行长 = 右移 (宽 * 位数 + 31, 5) * 4
.如果真 (行长 > (取字节集长度 (位图) - 起点) ÷ 高)
返回 (0)
.如果真结束
.如果真 (取位图颜色表 (位图, 颜色) = 0)
返回 (0)
.如果真结束
重定义数组 (横, 假, 宽 * 高)
重定义数组 (纵, 假, 宽 * 高)
重定义数组 (标记, 假, 宽, 高)
.计次循环首 (宽, x)
.计次循环首 (高, y)
.如果真 (颜色[x][y] != 16777215 且 标记[x][y] = 假)
横[1] = x
纵[1] = y
标记[x][y] = 真
首 = 1
尾 = 1
左 = x
右 = x
上 = y
下 = y
.判断循环首 (首 <= 尾)
.变量循环首 (横[首] - 1, 横[首] + 1, 1, i)
.变量循环首 (纵[首] - 1, 纵[首] + 1, 1, j)
.如果真 (i >= 1 且 i <= 宽 且 j >= 1 且 j <= 高)
.如果真 (颜色[i][j] != 16777215 且 标记[i][j] = 假)
标记[i][j] = 真
尾 = 尾 + 1
横[尾] = i
纵[尾] = j
左 = 选择 (i < 左, i, 左)
右 = 选择 (i > 右, i, 右)
上 = 选择 (j < 上, j, 上)
下 = 选择 (j > 下, j, 下)
.如果真结束
.如果真结束
.变量循环尾 ()
.变量循环尾 ()
首 = 首 + 1
.判断循环尾 ()
重定义数组 (区块.点, 假, 右 - 左 + 1, 下 - 上 + 1)
.计次循环首 (取数组成员数 (区块.点), i)
区块.点[i] = 16777215
.计次循环尾 ()
.计次循环首 (尾, i)
区块.点[横[i] - 左 + 1][纵[i] - 上 + 1] = 颜色[横[i]][纵[i]]
.计次循环尾 ()
加入成员 (点阵数组, 区块)
.如果真结束
.计次循环尾 ()
.计次循环尾 ()
返回 (取数组成员数 (点阵数组))
`

const clientDib=`释放旧位图 ()
.如果真 (从数据创建2 (__ycPaintClient (窗口句柄, 左边, 顶边, 宽度, 高度)) = 假)
    返回 (假)
.如果真结束
.如果真 (位深度 != 0 且 位深度 != 24)
    .如果真 (转换位深度 (位深度) = 假)
        释放旧位图 ()
        返回 (假)
    .如果真结束
.如果真结束
返回 (真)
`

// Both modes use the caller's own WM_PRINTCLIENT rendering. The EC returns
// screen coordinates for foreground image/text matches, client coordinates
// in background mode and range-relative coordinates for a color match.
function clientSearch(name:string){
  if(name==='取色')return `.局部变量 取样, 类_位图操作
.如果真 (取样.从窗口创建 (窗口句柄, 水平位置, 垂直位置, 1, 1, 24) = 假)
    返回 (-1)
.如果真结束
返回 (取样.取某点颜色 (0, 0))
`
  if(!['找图_从句柄','找色','找字'].includes(name))return
  const head=`.局部变量 结果, 精易_坐标
.局部变量 原点, 精易_坐标
.局部变量 图, 类_位图操作
.局部变量 宽, 整数型
.局部变量 高, 整数型
.局部变量 索引, 整数型
`+(name==='找图_从句柄'?'.局部变量 目标, 类_位图操作\n':'')+`结果.横 = -1
结果.纵 = -1
.如果真 (寻找范围.左边 < 0 或 寻找范围.顶边 < 0 或 寻找范围.右边 < 寻找范围.左边 或 寻找范围.底边 < 寻找范围.顶边)
    返回 (结果)
.如果真结束
宽 = 寻找范围.右边 - 寻找范围.左边
高 = 寻找范围.底边 - 寻找范围.顶边
.如果真 (图.从窗口创建 (窗口句柄, 寻找范围.左边, 寻找范围.顶边, 宽, 高, 8) = 假)
    返回 (结果)
.如果真结束
宽 = 图.取宽度2 ()
高 = 图.取高度2 ()
`
  if(name==='找色')return head+`索引 = __ycFindColor (图.取出颜色数据 (), 宽, 高, 取字节集数据 (到可用颜色2 (要查找的颜色值), #字节型, ), 误差值)
.如果真 (索引 >= 0)
    结果.横 = 索引 % 宽
    结果.纵 = 高 - 1 - 索引 \\ 宽
.如果真结束
返回 (结果)
`
  const search=name==='找字'?`.如果真 (LF内容 = “”)
    返回 (结果)
.如果真结束
.如果真 (LF大小 = 0)
    LF大小 = 9
.如果真结束
.如果真 (LF字体名称 = “”)
    LF字体名称 = “宋体”
.如果真结束
结果 = 找字_从字节集 (图.取出位图数据 (), 误差值, 吻合值)
`:`.如果真 (目标.从数据创建 (目标图片) = 假)
    返回 (结果)
.如果真结束
.如果真 (目标.转换位深度 (8) = 假)
    返回 (结果)
.如果真结束
索引 = __ycFindPattern (图.取出颜色数据 (), 宽, 高, 目标.取出颜色数据 (), 目标.取宽度2 (), 目标.取高度2 ())
.如果真 (索引 >= 0)
    结果.横 = 索引 % 宽 + 目标.取宽度2 () \\ 2
    结果.纵 = 高 - 1 - 索引 \\ 宽 - 目标.取高度2 () \\ 2
.如果真结束
`
  return head+search+`.如果真 (结果.横 >= 0)
    .如果真 (是否在后台 = 假)
        ClientToScreen (窗口句柄, 原点)
    .如果真结束
    结果.横 = 结果.横 + 寻找范围.左边 + 原点.横
    结果.纵 = 结果.纵 + 寻找范围.顶边 + 原点.纵
.如果真结束
返回 (结果)
`
}

export function adaptBitmap(owner:string,part:string):string {
  const name=/^\.子程序 ([^,\n]+)/.exec(part)?.[1]
  const header=part.split('\n')[0]
  const signature=part.match(/^\.子程序 [^\n]+\n(?:\.参数 [^\n]+\n)*/)?.[0]
  if(!name||!signature) return part
  if(owner==='类_识图'){
    if(name==='找字_初始化'){
      // An omitted Automation font is a null optional object. Use the EC's
      // documented default without invoking any properties on a null object.
      return part.replace('LF大小 = 文字的字体.字体大小',`.如果真 (是否为空 (文字的字体))
    LF大小 = 9
    LF加粗 = 400
    LF斜体 = 假
    LF下划线 = 假
    LF删除线 = 假
    LF字体名称 = “宋体”
    返回 ()
.如果真结束
LF大小 = 文字的字体.字体大小`)
    }
    const body=clientSearch(name)
    return body?signature+body:part
  }
  if(owner==='类_位图处理'&&name==='位图分割2')return signature+splitDots
  if(owner==='类_图像格式转换类'||owner==='类_图片组操作类'){
    const body=owner==='类_图像格式转换类'?imageMethod(name):listMethod(name)
    return body?signature+body+'\n':part
  }
  if(owner==='类_像素组'&&name==='像素组_缩放图片_无损'){
    return part.replace(/RGB_整数 \((\w+), (\w+), (\w+)\)/g,
      '(位与 ($1, 255) + 左移 (位与 ($2, 255), 8) + 左移 (位与 ($3, 255), 16))')
  }
  if(owner==='类_位图处理'&&name==='位图去杂点'){
    // The EC stores the eight (mask,dx,dy) rows as a single byte literal.
    // Decode the signed entries into ordinary 1-based array assignments.
    return part.replace(/^写到内存 \(\{([\d, ]+)\}, lstrcpynA_整数数组 \((\w+), \2, 0\), 96\)$/m,
      (line,bytes:string,target:string)=>{
        const values=Buffer.from(bytes.split(',').map(Number))
        if(values.length!==96)return line
        return Array.from({length:24},(_,i)=>
          target+'['+(Math.floor(i/3)+1)+']['+(i%3+1)+'] = '+values.readInt32LE(i*4)).join('\n')
      })
  }
  if(owner==='类_位图处理'&&name==='位图转换位数'){
    return part.replace(/^( *)连续赋值 \((四舍五入 \(\w+, \)), (\w+)\[1\], \3\[2\], \3\[3\]\)$/m,
      '$1$3[1] = $2\n$1$3[2] = $3[1]\n$1$3[3] = $3[1]')
  }
  if(owner==='类_位图处理'&&name==='颜色表构建位图'){
    return part.replace(/取字节集数据 \(指针到字节集 \(lstrcpynA_整数数组 \(颜色表, 颜色表, 0\) - ([84]), 4\), 3, \)/g,
      (_,offset:string)=>'取数组下标 (颜色表, '+(offset==='8'?1:2)+')')
  }
  if(owner!=='类_位图操作') return part
  switch(name){
    case '创建空位图':
      return header+'\n'+newDib+'\n'
    case '创建空白位图':
      return signature+`释放旧位图 ()
.如果真 (创建空位图 (宽度, 高度, 位深度, ) = 假)
    返回 (假)
.如果真结束
${attach}
返回 (真)
`
    case '更新位图':
      return signature+refresh+'\n'
    case '从数据创建':
    case '从数据创建2':
      return signature+loadDib+'\n'
    case '从文件创建':
      return signature+'返回 (从数据创建2 (读入文件 (文件名)))\n'
    case '取指针':
    case '取颜色点阵地址':
    case '取颜色表指针':{
      const offset=name==='取指针'?'0':name==='取颜色表指针'?'40':'40 + 取颜色表大小 ()'
      const guard=name==='取颜色表指针'?' 或 取位深度 () >= 16':''
      return signature+`.局部变量 地址, 整数型
.如果真 (取字节集长度 (位图数据) < 40${guard})
    返回 (0)
.如果真结束
更新位图 ()
地址 = __ycBuffer (位图数据)
.如果真 (地址 = 0)
    返回 (0)
.如果真结束
返回 (地址 + ${offset})
`
    }
    case '从屏幕创建':
      return signature+clientDib.replace('__ycPaintClient (窗口句柄, ', '__ycPaintArea (')
    case '从窗口创建':
      return signature+clientDib
    case '从场景创建':
      return signature+`.局部变量 宽, 整数型
.局部变量 高, 整数型
宽 = 区域.右边 - 区域.左边
高 = 区域.底边 - 区域.顶边
.如果真 (DC场景句柄 = 0 或 DC场景句柄 = 场景句柄)
    返回 (假)
.如果真结束
.如果真 (创建空白位图 (宽, 高, 位深度) = 假)
    返回 (假)
.如果真结束
.如果真 (BitBlt (场景句柄, 0, 0, 宽, 高, DC场景句柄, 区域.左边, 区域.顶边, #SRCCOPY) = 假)
    释放旧位图 ()
    返回 (假)
.如果真结束
更新位图 ()
返回 (真)
`
    case '从位图句柄创建': {
      const bitmapType=part.match(/^\.局部变量 [^,]+, ([^,\n]+)/m)?.[1]
      const dimensions=part.match(/创建空位图 \(\w+\.([\w]+), \w+\.([\w]+), 选择 \(位深度 = 0, \w+\.([\w]+)/)
      if(!bitmapType||!dimensions) return part
      return signature+`.局部变量 源位图, ${bitmapType}
.局部变量 源场景, 整数型
.局部变量 旧句柄, 整数型
.局部变量 范围, 精易_矩形
.局部变量 结果, 逻辑型
.如果真 (GetObjectA (已知的位图句柄, 24, 源位图) = 0)
    返回 (假)
.如果真结束
范围.右边 = 源位图.${dimensions[1]}
范围.底边 = 源位图.${dimensions[2]}
源场景 = CreateCompatibleDC (屏幕设备句柄)
旧句柄 = SelectObject (源场景, 已知的位图句柄)
.如果真 (旧句柄 != 0)
    结果 = 从场景创建 (源场景, 范围, 选择 (位深度 = 0, 源位图.${dimensions[3]}, 位深度))
    SelectObject (源场景, 旧句柄)
.如果真结束
DeleteDC (源场景)
返回 (结果)
`
    }
    case '从剪辑板创建':
      // The clipboard owns this HBITMAP. Copy it before closing the clipboard.
      return signature+`.局部变量 结果, 逻辑型
.如果真 (OpenClipboard (0) = 0)
    返回 (假)
.如果真结束
结果 = 从位图句柄创建 (GetClipboardData (2), 位深度)
CloseClipboard ()
返回 (结果)
`
    case '转换位深度':
      return signature+`.局部变量 原数据, 字节集
.局部变量 新图, 整数型
.局部变量 新场景, 整数型
.局部变量 备用, 整数型
.如果真 (位图句柄 = 0)
    返回 (假)
.如果真结束
原数据 = 位图数据
.如果真 (创建空位图 (取宽度 (), 取高度 (), 新的位深度, ) = 假)
    返回 (假)
.如果真结束
新图 = __ycBitmapCreate (位图数据)
新场景 = CreateCompatibleDC (屏幕设备句柄)
备用 = SelectObject (新场景, 新图)
.如果真 (备用 = 0 或 BitBlt (新场景, 0, 0, 取宽度 (), 取高度 (), 场景句柄, 0, 0, #SRCCOPY) = 假)
    SelectObject (新场景, 备用)
    DeleteDC (新场景)
    DeleteObject (新图)
    位图数据 = 原数据
    返回 (假)
.如果真结束
SelectObject (场景句柄, 旧位图句柄)
DeleteDC (场景句柄)
DeleteObject (位图句柄)
场景句柄 = 新场景
位图句柄 = 新图
旧位图句柄 = 备用
更新位图 ()
返回 (真)
`
    case '取位深度':
      return signature+'返回 (取字节集数据 (位图数据, #短整数型, 15))\n'
    case '取行字节数':
      return signature+'返回 (扫描行对齐 (取宽度 () * 取位深度 ()))\n'
    case '取出位图数据':
      return signature+`.如果真 (位图句柄 = 0)
    返回 ({})
.如果真结束
更新位图 ()
返回 ({66, 77} + 到字节集 (取字节集长度 (位图数据) + 14) + {0, 0, 0, 0} + 到字节集 (54 + 取颜色表大小 ()) + 位图数据)
`
    case '取出颜色数据':
      return signature+'更新位图 ()\n返回 (取字节集中间 (位图数据, 41 + 取颜色表大小 (), 取颜色点阵大小 ()))\n'
    case '取某点颜色':
      return signature+'返回 (GetPixel (场景句柄, 横坐标, 纵坐标))\n'
  }
  return part
}
