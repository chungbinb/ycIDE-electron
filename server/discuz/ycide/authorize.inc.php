<?php
if (!defined('IN_DISCUZ')) {
    exit('Access Denied');
}
require_once __DIR__.'/page.php';

try {
    $ticket = YcideAuth::field($_GET['ticket'] ?? null);
    $pending = YcideAuth::pending($ticket);
    $path = 'plugin.php?id=ycide:authorize&ticket='.$ticket;
    ycideRequireLogin($path);
    if ($_SERVER['REQUEST_METHOD'] === 'POST') {
        ycideCheckForm();
        $decision = $_POST['decision'] ?? '';
        if (!in_array($decision, ['approve', 'deny'], true)) {
            throw new YcideProblem('invalid_request', 400);
        }
        $callback = YcideAuth::decide($ticket, $decision === 'approve');
        header('Location: '.$callback, true, 303);
        exit;
    }
    $platform = YcideAuth::PLATFORMS[$pending['platform']];
    $match = ycideEscape($pending['match']);
    $uid = (int)$_G['uid'];
    ycidePage('登录 ycIDE 桌面版',
        '<p>将使用社区账号 <strong>'.ycideAccountName().'</strong>（UID '.$uid.'）登录这台 '.$platform.' 电脑。</p>'.
        '<div class="match"><span>请与 ycIDE 中的验证码核对</span><b>'.$match.'</b></div>'.
        '<p>授权后，桌面版可以读取你的用户名、头像和 UID，登录有效期为 30 天。</p>'.
        '<p class="security">如果不是你发起的登录，或验证码不一致，请取消。</p>'.
        '<form method="post" action="'.ycideEscape($path).'">'.
        '<input type="hidden" name="formhash" value="'.ycideEscape(formhash()).'">'.
        '<button type="submit" name="decision" value="approve">确认登录</button>'.
        '<button type="submit" name="decision" value="deny" class="secondary">取消</button></form>');
} catch (YcideProblem $error) {
    if ($error->getCode() === 403) {
        ycidePage('当前账号不可用', '<p>请检查论坛账号状态或联系社区管理员。</p>', 403);
    }
    if ($error->getCode() < 500) {
        ycidePage('登录请求已失效', '<p>本次授权已完成、已过期或链接无效。请返回 ycIDE 查看登录状态。</p>', 410);
    }
} catch (Throwable $error) {
    // 页面只显示操作指引，不暴露异常、数据库和缓存的连接信息。
}
ycidePage('暂时无法授权', '<p>请稍后返回 ycIDE 重新登录。</p>', 503);
