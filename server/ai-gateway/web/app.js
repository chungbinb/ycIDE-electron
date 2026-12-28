'use strict'
const $ = selector => document.querySelector(selector)
const text = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' })[c])
const number = n => Number(n).toLocaleString('zh-CN')
const time = t => new Date(t * 1000).toLocaleString('zh-CN', { timeZone: 'Asia/Shanghai', hour12: false })
const api = async (url, config = {}) => {
  const response = await fetch(url, { cache: 'no-store', redirect: 'error', ...config })
  if (response.status === 401) closeView('登录已过期，请从社区重新进入。')
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw Error(data.error?.message || '额度服务暂不可用，请稍后重试。')
  return data
}
let state, view = 'mine', lookup = '', winners = '', busy = false
function notice(message = '', alert = false) {
  $('#notice').textContent = message
  $('#notice').className = alert ? 'alert' : ''
}
function closeView(message) {
  $('#workspace').hidden = true
  $('#logout').hidden = true
  $('#entry').hidden = false
  $('#hint').textContent = message
  $('#page').replaceChildren()
  $('#identity').textContent = ''
  state = undefined
}
function historyList(entries, audit = false) {
  if (!entries?.length) return '<p class="empty">暂无记录</p>'
  return '<ul>' + entries.map(e => `<li><div>${text(e.note)}<small>${time(e.time)}${audit ? '　操作人 UID '+e.uid : ''}</small>
    ${e.requestId ? `<small>请求号　<code>${text(e.requestId)}</code></small>` : ''}</div>
    ${audit ? '' : `<b class="${e.delta > 0 ? 'positive' : ''}">${e.delta > 0 ? '+' : ''}${number(e.delta)}</b>`}</li>`).join('') + '</ul>'
}
function stats(b) {
  return `<div class="summary">
    <div><small>可用 Token</small><b>${number(b.available)}</b></div>
    <div><small>正在预留</small><b>${number(b.held)}</b></div>
    <div><small>累计已用</small><b>${number(b.used)}</b></div>
  </div>`
}
function mine() {
  const b = state.balance
  const status = b.blocked ? '账号已暂停' : b.enabled ? '平台已开放' : '平台暂未开放'
  return `<section class="panel">
    <div class="between"><h1>我的额度</h1><span class="tag ${b.blocked || !b.enabled ? 'off' : ''}">${status}</span></div>
    ${stats(b)}
    <p>选择「社区额度」模型时，按实际输入与输出 Token 合计扣减，未使用的预留会退回。自己填写的 API Key 直接连接服务商。</p>
    <div class="row"><button type="button" class="primary" data-view="campaigns">查看赠送活动</button>
    <small>社区模型　DeepSeek Flash${b.pro ? '、DeepSeek Pro' : ''}</small></div>
  </section>
  ${state.pending?.length ? `<section class="panel"><h2>预留明细</h2>
    <p>生成结束后自动结算。遇到待核对记录，请将请求号和 UID 提供给管理员。</p>
    <ul>${state.pending.map(r => `<li><div>${r.status === 'review' ? '待核对' : '正在生成'} · ${text(r.model)}
      <small>${time(r.time)}</small><small>请求号　<code>${text(r.requestId)}</code></small></div>
      <b>${number(r.reserved)}</b></li>`).join('')}</ul></section>` : ''}
  <section class="panel"><div class="between"><h2>额度流水</h2><small>最近 50 条 · Token</small></div>${historyList(state.ledger)}</section>`
}
function campaign(c) {
  const first = c.kind === 'first', ended = c.status !== 'open' || state.now >= c.ends
  const active = !ended && state.now >= c.starts
  const label = c.won ? (first ? '已领取' : '已中奖') : c.joined
    ? (c.status === 'finished' ? '未中奖' : '已报名，等待开奖')
    : ended ? '已结束' : !active ? '即将开始' : first ? '立即领取' : '参与抽奖'
  const canJoin = active && !c.joined && !state.balance.blocked
  return `<article class="panel">
    <div class="between"><h2>${text(c.title)}</h2><span class="tag">${first ? '先到先得' : '到期抽奖'}</span></div>
    <div class="row"><strong class="award">${number(c.amount)}</strong><small>Token / 人</small></div>
    <div class="between"><span>${first ? '已领取 '+c.winners : '已报名 '+c.participants} 人</span><small>名额 ${number(c.slots)} 人</small></div>
    ${first ? `<progress class="track" max="${c.slots}" value="${c.winners}"></progress>` : ''}
    <p>开始　${time(c.starts)}<br>${first ? '截止' : '开奖'}　${time(c.ends)}</p>
    <div class="row">
      <button class="primary" type="button" data-join="${c.id}" ${canJoin ? '' : 'disabled'}>${label}</button>
      ${state.admin && c.winners ? `<button data-winners="${c.id}">查看名单</button>` : ''}
      ${state.admin && active && (first || !c.participants) ? `<button class="danger" data-close="${c.id}">提前结束</button>` : ''}
    </div>
    ${state.admin && winners === String(c.id) ? `<p>获得额度的 UID　${(state.admin.winners || []).join('、') || '暂无'}</p>` : ''}
  </article>`
}
function campaigns() {
  return `<div class="between"><h1>赠送活动</h1>${state.admin ? '<button data-view="admin">创建活动</button>' : ''}</div>
    ${state.campaigns?.length ? `<div class="grid">${state.campaigns.map(campaign).join('')}</div>` :
      '<section class="panel"><p class="empty">当前没有可参加的活动</p></section>'}`
}
function field(label,name,value,min,max) {
  return `<label>${label}<input type="number" name="${name}" min="${min}" max="${max}" step="1" value="${value}" required></label>`
}
function accountPanel(a) {
  const w = a.account
  return `<section class="panel">
    <h2>按 UID 管理</h2><p>输入社区 UID 查询额度。调整前请核对 UID，尚未使用的账号余额显示为 0。</p>
    <form class="row" data-action="search"><input aria-label="查询社区 UID" name="uid" type="number" min="1" max="4294967295" required placeholder="社区 UID" value="${text(lookup)}"><button>查询</button></form>
    ${w ? `<div class="part"><div class="between"><h3>UID ${w.uid}</h3><span>${w.blocked ? '已暂停' : '正常'}</span></div>
    ${stats(w)}
    <form data-action="adjust">
      <div class="fields">${field('Token 变动，负数为扣减','delta','',-1000000000,1000000000)}
      <label>原因（用户可见）<input name="note" maxlength="140" required></label></div>
      <button class="primary">调整额度</button>
      <button class="danger" type="button" data-block="${w.uid}">${w.blocked ? '恢复账号' : '暂停账号'}</button>
    </form>
    <details><summary>该账号最近 50 条记录</summary>${historyList(a.history)}</details></div>` : ''}
  </section>`
}
function admin() {
  const a = state.admin, p = a.policy
  const reasons = { interrupted: '上游连接中断', missing_usage: '未收到用量', invalid_response: '上游响应异常',
    invalid_usage: '用量数据异常', timeout: '超时未结算' }
  return `<div class="between"><h1>后台管理</h1><small>今日已用 ${number(a.today)}　预留 ${number(a.held)}　上限 ${number(p.dailyCap)}</small></div>
  <section class="panel"><h2>社区模型</h2>
  <p>每天北京时间零点重置平台上限。个人余额保留。开启 Pro 后仍按实际 Token 计量，供应商费用可能不同。</p>
  <form data-action="policy">
    <div class="row">
    <label class="check"><input type="checkbox" name="enabled" ${p.enabled ? 'checked' : ''}>允许使用社区模型</label>
    <label class="check"><input type="checkbox" name="pro" ${p.pro ? 'checked' : ''}>同时开放 DeepSeek Pro</label>
    </div>
    <div class="fields">
      ${field('全站每日 Token 上限','dailyCap',p.dailyCap,1,1000000000000)}
      ${field('单次最大输出 Token','outputLimit',p.outputLimit,64,65536)}
      ${field('每个账号每分钟最多请求数','rpm',p.rpm,1,600)}
    </div>
    <button class="primary">保存设置</button>
  </form></section>
  ${accountPanel(a)}
  <section class="panel"><h2>创建赠送活动</h2><p>每个账号限参加一次。先到先得即时到账，抽奖到期后自动发放。已有报名的抽奖无法提前取消。</p>
  <form data-action="create">
    <div class="fields">
    <label>活动名称<input name="title" maxlength="70" required placeholder="例如　新版本体验"></label>
    <label>发放方式<select name="kind"><option value="first">先到先得</option><option value="lottery">到期抽奖</option></select></label>
    ${field('每人 Token','amount','',1,100000000)}
    ${field('名额（人）','slots','',1,1000)}
    <label>开始时间（留空立即开始）<input type="datetime-local" name="starts"></label>
    <label>截止或开奖时间（北京时间）<input type="datetime-local" name="ends" required></label>
    </div><button class="primary">发布活动</button>
  </form></section>
  <section class="panel"><h2>待核对请求</h2><p>上游未返回可靠用量时，预留会保留。核对后输入应扣的 Token 数，填 0 可全部退回。</p>
  ${(a.review || []).map(r=>`<form class="part" data-action="resolve" data-uid="${r.uid}" data-id="${text(r.requestId)}">
    <b>UID ${r.uid} · ${text(r.model)} · 预留 ${number(r.reserved)}</b>
    <p>${time(r.time)}　${text(reasons[r.reason] || r.reason)}<br><code>${text(r.requestId)}</code></p>
    <div class="fields">${field('应扣 Token','charge','',0,r.reserved)}
    <label>核对说明<input name="note" maxlength="140" required></label></div><button>完成核对</button>
  </form>`).join('') || '<p class="empty">暂无待核对请求</p>'}</section>
  <section class="panel"><h2>管理记录</h2>${historyList(a.changes,true)}</section>`
}

function render() {
  if (!state) return
  if (view === 'admin' && !state.admin) view = 'mine'
  $('#entry').hidden = true
  $('#workspace').hidden = false
  $('#logout').hidden = false
  $('#identity').textContent = state.user.username + ' · UID ' + state.user.uid
  $('nav [data-view="admin"]').hidden = !state.admin
  document.querySelectorAll('nav [data-view]').forEach(button => {
    button.setAttribute('aria-current', button.dataset.view === view ? 'page' : 'false')
  })
  $('#page').innerHTML = view === 'admin' ? admin() : view === 'campaigns' ? campaigns() : mine()
}
async function refresh() {
  const data = await api('info?' + new URLSearchParams({ uid: lookup, winners }))
  if (!data.user || !data.balance || !data.csrf) throw Error('额度服务返回异常，请检查站点配置。')
  if (state && state.user.uid !== data.user.uid) {
    closeView('当前登录账号已变更，请从社区重新进入。')
    return
  }
  state = data
  render()
}
async function execute(action, args = {}) {
  if (busy) return
  busy = true
  $('#workspace').inert = true
  notice('处理中…')
  let submitted = false
  try {
    if (action) {
      const body = JSON.stringify({ ...args, action, operation: crypto.randomUUID().replaceAll('-', '') })
      const result = await api('action', { method: 'POST', body,
        headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': state.csrf } })
      if (!result.ok) throw Error('提交结果不确定，请先刷新核对记录。')
      submitted = true
      if (action === 'logout') {
        closeView('已退出额度中心。论坛登录不受影响。')
        notice()
        return
      }
      if (action === 'create') view = 'campaigns'
    }
    await refresh()
    notice(submitted ? '操作成功，数据已更新。' : '')
  } catch (err) {
    if (submitted) {
      $('#page').replaceChildren()
      notice('操作已成功，重新读取数据失败，请点击刷新。', true)
    } else if (err instanceof TypeError) {
      notice(action ? '没有收到操作结果，请先刷新核对记录，避免重复提交。' : '网络连接失败，请稍后刷新。', true)
    } else notice(err.message, true)
  } finally {
    busy = false
    $('#workspace').inert = false
  }
}
document.addEventListener('click', event => {
  const button = event.target.closest('button')
  if (!button || busy || !state) return
  const d = button.dataset
  if (button.id === 'logout') return execute('logout')
  if (button.id === 'reload') return execute()
  if (d.view) {
    view = d.view
    notice()
    return render()
  }
  if (d.join) return execute('join', { id: Number(d.join) })
  if (d.winners) {
    winners = d.winners === winners ? '' : d.winners
    return execute()
  }
  if (d.close && confirm('确定提前结束该活动？已发放额度将保留。')) return execute('close', { id: Number(d.close) })
  if (d.block) {
    const { uid, blocked } = state.admin.account
    const note = prompt(`请输入${blocked ? '恢复' : '暂停'} UID ${uid} 使用社区 AI 的原因`)?.trim()
    if (note) return execute('block', { uid, blocked: !blocked, note })
  }
})
function shanghai(value) {
  return value ? Date.parse(value + ':00+08:00') / 1000 : 0
}
document.addEventListener('submit', event => {
  event.preventDefault()
  if (busy || !state?.admin) return
  const form = event.target
  const d = form.dataset
  const f = Object.fromEntries(new FormData(form))
  const note = f.note?.trim()
  if (d.action === 'search') {
    lookup = String(Number(f.uid))
    return execute()
  }
  if (d.action === 'adjust') {
    const uid = state.admin.account.uid, delta = Number(f.delta)
    if (!delta || !note) return notice('请填写非零变动数量和原因。', true)
    if (confirm(`确定为 UID ${uid} ${delta > 0 ? '增加' : '扣减'} ${number(Math.abs(delta))} Token？`))
      return execute('adjust', { uid, delta, note })
  }
  if (d.action === 'resolve' && note && confirm('确定按填写的数量结算此请求？')) {
    return execute('resolve', { uid: Number(d.uid), requestId: d.id, charge: Number(f.charge), note })
  }
  if (d.action === 'create') {
    const campaign = { title: f.title.trim(), kind: f.kind, starts: shanghai(f.starts),
      ends: shanghai(f.ends), amount: Number(f.amount), slots: Number(f.slots) }
    if (!campaign.title || campaign.ends <= Math.max(campaign.starts, state.now) ||
        campaign.ends > state.now + 366 * 86400 || (campaign.starts && campaign.starts < state.now - 120))
      return notice('请核对活动名称和起止时间。活动须在一年内结束。', true)
    if (confirm(`确定发布「${campaign.title}」？最多发放 ${number(campaign.amount * campaign.slots)} Token。`))
      return execute('create', { campaign })
  }
  if (d.action === 'policy') {
    const policy = { enabled: !!f.enabled, pro: !!f.pro, rpm: Number(f.rpm),
      dailyCap: Number(f.dailyCap), outputLimit: Number(f.outputLimit) }
    if (policy.enabled && !state.admin.policy.enabled && !confirm('确定开放社区 AI？有余额的用户将可以消耗平台的 DeepSeek 额度。')) return
    return execute('policy', { policy })
  }
})
if (new URLSearchParams(location.search).has('expired')) {
  closeView('本次授权已失效，请从社区重新进入。')
} else {
  execute()
}
