import { mathCalls, prepareMath } from './ecalc.mjs'

const stores = {
  23: 'int({h}.data.size())', 24: 'ycfast::decode({h}.part({0|1},{1|-1}))',
  25: '{h}.assign(ycfast::text({0}))', 26: '({h}.data.clear(),true)',
  27: '{h}.append(ycfast::text({0}))', 28: '{h}.replace({0},0,ycfast::text({1}))',
  29: '{h}.replace({0},{1},"")',
  34: '{h}.find(ycfast::text({0}),{1|1},false,{2|true})',
  35: '{h}.find(ycfast::text({0}),{1|-1},true,{2|true})',
  36: '{h}.replace({0},{1},ycfast::text({2|L""}))',
  37: '{h}.substitute(ycfast::text({0}),ycfast::text({1|L""}),{2|1},{3|-1},{4|true})',
  38: 'yc_ary_from_text({h}.splitText({0|L","},{1|-1}))',
  70: '{h}.buffer({0|-1})', 71: '{h}.finishText()', 72: '{h}.limits({0|-1},{1|-1})', 73: '{h}.growth({0})',
  98: 'yc_ary_from_bin({h}.splitBytes(ycfast::binary({0|ycfast::Bytes(1)}),{1|-1}))',
  130: '{h}.buffer({0|-1})', 131: '{h}.release({0})', 132: '{h}.limits({0|-1},{1|-1})', 133: '{h}.growth({0})',
  45: '{h}.changeCase({0|1},{1|-1},true)', 46: '{h}.changeCase({0|1},{1|-1},false)',
  47: '{h}.assign(ycfast::width({h}.data,true))', 48: '{h}.assign(ycfast::width({h}.data,false))',
  49: '{h}.trim(1)', 50: '{h}.trim(2)', 51: '{h}.trim(3)', 52: '{h}.trim(4)',
  66: '{h}.file({0},false)', 67: '{h}.file({0},true)',
  84: '{h}.bytes({0|1},{1|-1})', 90: '{h}.at({0})',
  94: '{h}.find(ycfast::binary({0}),{1|1},false,true)',
  95: '{h}.find(ycfast::binary({0}),{1|-1},true,true)',
  97: '{h}.substitute(ycfast::binary({0}),ycfast::binary({1|L""}),{2|1},{3|-1},true)',
}
for (const index of [23,25,26,27,28,29,36,66,67]) stores[index+60] = stores[index].replaceAll('::text','::binary')

const configs = {
  enetintercept: {
    description: '离线操作 IPv4 地址和网络数据，文本按 UTF-8 编解码。不安装驱动，不拦截流量。',
    types: { 调用者信息: 'ycnetdata::Caller', 网络服务安装: 'ycnetdata::Provider', 网截: 'ycnetdata::Provider', 网络数据: 'ycnetdata::Data', 网址信息: 'ycnetdata::Address' },
    calls: {
      3: '{h}.name', 4: '{h}.pid', 5: '{h}.tid',
      29: '(ycnetdata::providerVersion()>0)', 34: 'ycnetdata::providerVersion()',
      9: '{h}.family', 10: '{h}.setFamily({0})', 18: 'int({h}.bytes.size())',
      19: '{h}.allocate({0})', 20: '{h}.fromText({0})', 21: '{h}.assign({0})',
      22: '{h}.allocate(0)', 23: '{h}.read({0},{1})', 24: '{h}.text()', 25: '{h}.bytes',
      35: '{h}.get({0},{1},{2},{3},{4})', 36: '{h}.set({0},{1},{2},{3},{4})',
    },
  },
  downlib: {
    description: '支持 HTTP(S) 下载、被动 FTP 下载和上传、目录管理。仅支持无回调任务及本库断点格式，不支持 MMS/RTSP。',
    types: { FTP辅助对象: 'ycdown::Ftp', 任务参数: 'ycdown::Config', 下载对象: 'ycdown::Task', FTP上传对象: 'ycdown::Task' },
    calls: {
      0: 'ycdown::setup({0|20480},{1|0},{2|0})', 1: 'ycdown::retry({0|5000})', 2: 'ycdown::totalRate()',
      19: '{h}.start({0},false)', 20: '{h}.stop(&{0})', 21: '{h}.start({0},false,&{1})',
      22: '{h}.adjust(1)', 23: '{h}.adjust(-1)', 24: '{h}.limit({0})', 25: '{h}.metric(0)',
      26: '{h}.metric(1)', 27: '{h}.snapshot({0})', 28: '{h}.metric(2)', 29: '{h}.metric(3)',
      30: '{h}.threads({0})', 31: 'ycdown::item({0},{1},{2|0})', 32: '{h}.path()', 33: '{h}.rename({0})',
      40: '{h}.start({0},true)', 41: '{h}.stop()', 42: '{h}.limit({0})', 43: '{h}.metric(0)',
      44: '{h}.metric(1)', 45: '{h}.metric(2)', 46: '{h}.rename({0|L""})', 47: '{h}.metric(3)',
      62: '{h}.list({0|L""},ycdown::out({1|nullptr}),ycdown::out({2|nullptr}),ycdown::out({3|nullptr}),ycdown::out({4|nullptr}),yc_ary_from_text)',
      64: '{h}.command({0},ycdown::textOut({1|nullptr}))',
      54: '{h}.connect({0|L""},{1|L""},{2|L""},{3|21},bool({4|0}),{5|2000})',
      55: '{h}.close()', 56: '{h}.removeFile({0})', 57: '{h}.renameFile({0},{1})',
      58: '{h}.mkdir({0})', 59: '{h}.rmdir({0})', 60: '{h}.change({0})',
      61: '{h}.current()', 63: '{h}.renameFile({0},{1})',
    },
  },
  commobj: {
    description: '快速文本按 GBK 字节计数，快速字节集按原始字节操作。支持查找、替换、文件读写。',
    types: { 快速文本对象: 'ycfast::Store', 快速字节集对象: 'ycfast::Store' },
    calls: stores,
  },
  ecalc: {
    description: '提供复数、实矩阵、傅立叶变换、微积分、统计拟合、特殊函数及十进制大数计算。',
    types: { 复数运算: 'yccalc::Complex', 其他计算: 'yccalc::Functions', 大数: 'yccalc::Decimal',
      ...Object.fromEntries('矩阵运算 傅立叶变换 微积分 概要统计 联立方程 多重回归 曲线拟合 算式解析'.split(' ').map(name => [name, 'yccalc::Numeric'])) },
    calls: {
      ...mathCalls,
      2: '({0}+{1})', 3: '({0}-{1})', 4: '({0}*{1})', 5: '({0}/{1})',
      6: 'std::exp({0})', 7: 'std::abs({0})', 8: 'std::arg({0})',
      9: '{h}.real()', 10: '{h}.imag()', 11: '({h}.real({0}),true)', 12: '({h}.imag({0}),true)',
      39: 'std::tanh(double({0}))', 40: 'std::cosh(double({0}))', 41: 'std::sinh(double({0}))',
      42: '(1.0/std::cosh(double({0})))', 43: 'std::atanh(double({0}))',
      44: '{h}.gammaValue({0},{1})', 45: 'std::lgamma(double({0}))', 48: '{h}.beta({0},{1},{2})',
      53: '({1}=0,std::erf(double({0})))', 54: '({1}=0,std::erfc(double({0})))',
      57: '{h}.evaluate(57,{0},0,{1},{2})', 59: '{h}.evaluate(59,{0},{1},{2},{3})',
      61: '{h}.evaluate(61,{0},0,{1},{2})',
    },
  },
  twain: {
    description: '静态图像使用 WIA，视频使用 VFW 默认设备，单帧在 BMP 和 PNG 之间转换，不兼容 WMV9 数据。',
    types: { 视频设备: 'ycvideo::Video', 数码设备: 'ycvideo::Scanner' },
    calls: {
      0: 'select({0},{1|-1})', 1: 'acquire({0},{pictureEvent:图片传送完毕})', 2: 'save({0})', 3: 'init()',
      9: 'record({0},{1|L""},{2|66},{3|false},{4|true},{5|true},{6|-1},{pictureEvent:收到一帧数据后})',
      13: 'ycvideo::convert({0},true)', 14: 'ycvideo::convert({0},false)', 15: 'display({0})',
      4: 'dialog(4)', 5: 'dialog(5)', 6: 'dialog(6)', 7: 'preview({0},{1|-1})',
      8: 'overlay({0})', 10: 'dialog(10)', 11: 'save({0})', 12: 'stop()',
    },
  },
}
export const partialIds = Object.keys(configs)
export function configurePartial(id, files) {
  const config = configs[id]
  if (!config) return
  const info = files[id + '.library.json']
  const manifest = files[id + '.commands.ycmd.json']
  if (id === 'ecalc') prepareMath(info, manifest)
  const plugin = files['plugin.json']
  if (manifest.commands.some(c => !c.isHidden && !config.calls[c.commandIndex])) {
    plugin.displayName = manifest.libraryDisplayName += '（部分实现）'
  }
  plugin.description = info.description = config.description
  for (const t of info.dataTypes) {
    if (config.types[t.name]) t.nativeType = config.types[t.name]
  }
  const controlMethodBindings = [], commandBindings = []
  // 新公开的大数方法追加到原有大数方法之后，不改变命令表原始槽号。
  const order = c => [79, 80, 98].includes(c.commandIndex) ? 109 : c.commandIndex
  const commands = id === 'ecalc' ? [...manifest.commands].sort((a, b) => order(a) - order(b)) : manifest.commands
  for (const c of commands) {
    let call = config.calls[c.commandIndex]
    if (!call || c.isHidden) { c.interfaceOnly = true; continue }
    if (!c.ownerTypeName) {
      commandBindings.push({ command: c.displayName, nativeCall: call })
      continue
    }
    if (id === 'downlib' && c.commandIndex === 62) {
      for (const p of c.params.slice(1)) p.isArray = true
    }
    if (id === 'downlib' && [19, 21].includes(c.commandIndex)) c.summary = '异步 HTTP(S) 或 FTP 下载。HTTP 分段依赖服务器支持 Range。仅接受无回调配置。'
    if (!config.types[c.ownerTypeName]) throw Error('命令所属类型不匹配 ' + c.commandId)
    if (id === 'enetintercept' && c.commandIndex === 23) c.summary = '从 0 开始读取字节，越界返回假且保留输出变量。'
    if (id === 'downlib' && c.commandIndex === 54) c.summary = '使用被动 FTP 连接，日志回调仅支持省略或传 0。'
    if (id === 'twain' && c.commandIndex === 7) c.summary = '在独立窗口预览默认 VFW 视频设备，取消预览时释放设备。'
    if (id === 'commobj' && c.displayName === '取缓冲区') c.returnType = '长整数型'
    if (id === 'twain') {
      if (c.commandIndex === 13) c.summary = '使用 Windows WIC 将 BMP 压缩为 PNG，不使用 WMV9。'
      if (c.commandIndex === 14) c.summary = '使用 Windows WIC 将 PNG 解码为 24 位 BMP。'
      if (!call.startsWith('ycvideo::')) call = (c.commandIndex < 4 ? 'ycvideo::scanner' : 'ycvideo::object') + '({receiver}).' + call
    }
    if (c.returnType === '文本型') call = 'YC_TEXT(' + call + ')'
    controlMethodBindings.push({ unit: c.ownerTypeName, member: c.displayName,
      memberEnglishName: c.commandId.split('.')[1], call })
  }
  files[id + '.compile-protocol.json'] = { version: '1.0', controlMethodBindings, ...(commandBindings.length ? { commandBindings } : {}) }
}
