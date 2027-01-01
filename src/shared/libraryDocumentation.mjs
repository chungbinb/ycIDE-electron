// 统计可见 API，接口保留在分母中并单列。标点、复述名字和仅有命令等级不算说明。
export function documented(description,name) {
  const text = String(description || '').trim().replace(/^【仅接口】/,'')
    .replace(/本命令为(?:初|中|高)级(?:对象成员)?命令。?/g,'').replace(/[\p{Z}\p{P}\s]/gu,'')
  return /[\p{L}\p{N}]/u.test(text) && !/^(备用命令|暂空|系统核心常量|无|暂无|待补充|TODO)$/i.test(text) &&
    text!==String(name||'').replace(/[\p{Z}\p{P}\s]/gu,'')
}
