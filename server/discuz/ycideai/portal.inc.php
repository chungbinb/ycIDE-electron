<?php
if (!defined('IN_DISCUZ')) {
    exit('Access Denied');
}
require_once __DIR__.'/ticket.php';
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: private, no-store');
header('Referrer-Policy: origin');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action https://api.ycide.dev");
$ticket = '';
$error = '';
try {
    if (!YcideAITicket::available()) {
        throw new RuntimeException('missing');
    }
    if (empty($_G['uid'])) {
        $return = 'https://bbs.ycide.dev/plugin.php?id=ycideai:portal';
        header('Location: member.php?mod=logging&action=login&referer='.rawurlencode($return), true, 302);
        exit;
    }
    require_once dirname(__DIR__).'/ycide/auth.php';
    $ticket = YcideAITicket::issue((int)$_G['uid'], 'portal');
} catch (YcideProblem $problem) {
    $error = $problem->getCode() === 429 ? '打开次数过多，请稍后再试。' : '当前社区账号不可用。';
    http_response_code($problem->getCode());
} catch (Throwable $problem) {
    $error = '请检查站点 HTTPS、ycIDE 社区服务和 Redis 是否启用。';
    http_response_code(503);
}
?>
<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI 额度中心 · ycIDE 社区</title>
<link rel="stylesheet" href="source/plugin/ycide/account.css?v=1">
</head>
<body>
<main>
<header><span class="brand">ycIDE</span><span>社区账号</span></header>
<h1>AI 额度中心</h1>
<?php if ($ticket) { ?>
<p>将以 <strong><?=htmlspecialchars(html_entity_decode($_G['username'], ENT_QUOTES | ENT_HTML5, 'UTF-8'), ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8')?></strong>（UID <?=(int)$_G['uid']?>）进入 api.ycide.dev，查看用量和参与赠送活动。</p>
<p>仅使用社区模型时会扣减额度。使用自己的 API Key 由服务商直接计费。</p>
<form action="https://api.ycide.dev/console/login" method="post">
<input type="hidden" name="ticket" value="<?=$ticket?>">
<button type="submit">进入额度中心</button>
</form>
<p class="security">入口 2 分钟内有效，过期请刷新本页。</p>
<?php } else { ?><p><?=$error?></p><?php } ?>
</main>
</body>
</html>
<?php exit; ?>
