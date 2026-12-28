export const mathCalls = {
  13: 'yccalc::matrix(13,{0},krnln_UBound((void*)&{0},2),&{1},krnln_UBound((void*)&{1},2))',
  15: 'yccalc::matrix(15,{0},krnln_UBound((void*)&{0},2),&{1},krnln_UBound((void*)&{1},2))',
  17: 'yccalc::matrix(17,{0},krnln_UBound((void*)&{0},2))',
  19: 'yccalc::matrix(19,{0},krnln_UBound((void*)&{0},2))',
  21: 'yccalc::eigen({0},krnln_UBound((void*)&{0},2),{1},{2},{3},{4})',
  22: 'yccalc::matrix(22,{0},krnln_UBound((void*)&{0},2),nullptr,0,{1})',
  24: 'yccalc::transform({0},{1},{2},0,0)',
  25: 'yccalc::transform({0},{1},{2},0,1)',
  26: 'yccalc::transform({0},{1},{2},{3},0)',
  27: 'yccalc::transform({0},{1},krnln_UBound((void*)&{0},2),-1,{2})',
  28: 'yccalc::spectrum({0},{1},{2})',
  29: 'yccalc::samples({0},{1},{2},{3})',
  30: 'yccalc::integrate({0},{1},{2},{3})',
  31: 'yccalc::ode({0},{1},{2},{3},{4},{5},{6},{7},{8})',
  32: 'yccalc::stats({0},krnln_UBound((void*)&{0},2),{1},{2},{3},{4},{5},{6},{7},{8},{9})',
  33: 'yccalc::solve({0},{1},{2},{3},{4})',
  35: 'yccalc::fit(false,{0},krnln_UBound((void*)&{0},2),{1},{2},{3},{4},{5},{6},{7},{8},{9})',
  36: 'yccalc::fit(true,{0},0,{1},{2},{3},{4},{5},{6},{7},{8},{9})',
  37: 'yccalc::spline({0},{1},{2})',
  38: 'yccalc::interpolate({0},{1},{2},{3})',
  46: 'yccalc::incomplete({0},{1},false)',
  47: 'yccalc::incomplete({0},{1},true)',
  49: 'yccalc::betaRatio({0},{1},{2})',
  50: 'yccalc::bessel(50,{0},{1},{2})',
  51: 'yccalc::bessel(51,{0},{1},{2})',
  52: 'yccalc::bessel(52,{0},{1},{2})',
  55: '({2}=0,yccalc::complexErf({0},{1}).real())',
  56: 'yccalc::complexErf({0},{1}).imag()',
  58: 'yccalc::orthogonal({0},0,0,{1},{2})',
  60: 'yccalc::orthogonal({0},{1},{2},{3},{4})',
  64: '({h}=yccalc::Decimal(),true)',
  65: '{h}.load({0},{1|true})',
  66: '{h}.save({0},{1|true})',
  67: '{h}.parse({0})',
  68: '{h}.str()',
  69: '{h}.number({0})',
  70: '{h}.type()',
  71: 'int({h}.str().size())',
  72: 'int({h}.trunc().digits.size())',
  73: '{h}.scale',
  74: '{h}.character({0})',
  75: '(unsigned char){h}.integer()',
  76: '(short){h}.integer()',
  77: '(int){h}.integer()',
  78: '{h}.integer()',
  79: 'float(std::wcstold({h}.str().c_str(),nullptr))',
  80: 'double(std::wcstold({h}.str().c_str(),nullptr))',
  81: '({0}={h},true)',
  82: '(!{h}.negative)',
  83: '({h}.scale>0)',
  84: '{h}.zero()',
  85: '({h}.compare({0})==0)',
  86: '({h}.compare({0})>0)',
  87: '({h}.compare({0})<0)',
  88: '({h}.compare({0})>=0)',
  89: '({h}.compare({0})<=0)',
  90: '{h}.trunc()',
  91: '{h}.add({h}.trunc().neg())',
  92: '{h}.add({0})',
  93: '{h}.add({0}.neg())',
  94: '{h}.mul({0})',
  95: '{h}.divide({0},{1|1})',
  96: '{h}.divide({0},0)',
  97: '{h}.add({h}.divide({0},0).mul({0}).neg())',
  98: '{h}.pow({0})',
  99: '({h}.negative?{h}.neg():{h})',
  100: '({h}={h}.neg(),true)',
  101: '{h}.rounded({0|0})',
  102: '({h}={h}.trunc(),true)',
  103: '({h}={h}.add({h}.trunc().neg()),true)',
  104: '{h}.trim()',
  105: '{h}.trig(105,{0|3})',
  106: '{h}.trig(106,{0|3})',
  107: '{h}.trig(107,{0|3})',
  108: '{h}.trig(108,{0|3})',
  109: 'yccalc::integral({0},{1},{2},{3},{4})',
}

export function prepareMath(info, manifest) {
  // 原清单把多重回归标记为隐藏类型，却公开了它的方法。
  if (!info.dataTypes.some(t => t.name === '多重回归')) {
    info.dataTypes.push({ name: '多重回归', englishName: 'MultipleRegression', isWindowUnit: false })
  }
  for (const c of manifest.commands) {
    if ([79, 80, 98].includes(c.commandIndex)) c.isHidden = false
    if (c.commandIndex === 98) {
      c.summary = '计算整数次方，零次方返回 1。负指数按至少 32 位小数求倒数。非整数、指数超范围、零的负次方或精度超限时返回无效大数，导出文本为 NaN。'
      c.params[0].description = '指定 -4096 至 4096 范围内的整数指数，允许小数部分全为零。'
    }
    if (c.commandIndex === 30 || c.commandIndex === 31) {
      c.params.push({ name: '函数表达式', type: '文本型', optional: false,
        description: '用 x 表示自变量，微分方程还可以使用 y。如 x^2 或 x+y。' })
      c.summary += '。本实现通过末尾的函数表达式提供被积函数或导数。'
    }
    if (c.commandIndex === 81) c.params[0].isVariable = true
  }
}
