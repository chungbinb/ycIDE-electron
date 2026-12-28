// 构建时注入，用户机器的环境变量不能把内测安装切换到正式通道。
declare const __YCIDE_CHANNEL__: string
export const releaseChannel = typeof __YCIDE_CHANNEL__ !== 'undefined' && __YCIDE_CHANNEL__ === 'stable'
  ? 'stable' : 'internal'
export const releaseLabel = releaseChannel === 'internal' ? '内测版' : '正式版'
