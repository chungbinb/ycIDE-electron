<?php
if (!defined('IN_DISCUZ')) {
    exit('Access Denied');
}

require_once __DIR__.'/auth.php';
header('Content-Type: text/html; charset=utf-8');
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
header('X-Frame-Options: DENY');
header("Content-Security-Policy: default-src 'none'; style-src 'self'; img-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self' http://127.0.0.1:*");
header('Referrer-Policy: no-referrer');

function ycideEscape(string $value): string {
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function ycidePage(string $title, string $body, int $status = 200): void {
    http_response_code($status);
    $title = ycideEscape($title);
    echo '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">',
         '<meta name="viewport" content="width=device-width, initial-scale=1">',
         '<title>', $title, ' · ycIDE</title>',
         '<link rel="stylesheet" href="source/plugin/ycide/account.css?v=1"></head><body>',
         '<main><header><span class="brand">ycIDE</span><span>社区账号</span></header>',
         '<h1>', $title, '</h1>', $body, '</main></body></html>';
    exit;
}

function ycideRequireLogin(string $path): void {
    global $_G;
    if (empty($_G['uid'])) {
        if ($_SERVER['REQUEST_METHOD'] !== 'GET') {
            ycidePage('需要重新登录', '<p>社区登录已失效，请从 ycIDE 重新发起授权。</p>', 401);
        }
        header('Location: member.php?mod=logging&action=login&referer='.rawurlencode($_G['siteurl'].$path), true, 302);
        exit;
    }
}

function ycideCheckForm(): void {
    $formHash = $_POST['formhash'] ?? null;
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' || !is_string($formHash) ||
        !hash_equals(formhash(), $formHash) || ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? 'same-origin') === 'cross-site') {
        ycidePage('页面已过期', '<p>请刷新页面后重试。</p>', 403);
    }
}

function ycideAccountName(): string {
    global $_G;
    return ycideEscape(html_entity_decode($_G['username'], ENT_QUOTES | ENT_HTML5, 'UTF-8'));
}
