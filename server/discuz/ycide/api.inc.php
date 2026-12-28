<?php
if (!defined('IN_DISCUZ')) {
    exit('Access Denied');
}

require_once __DIR__.'/auth.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');

// 桌面端只发送 JSON 请求。设备凭据不放进查询串，不接受浏览器 Cookie 作为 API 凭据。
try {
    if (empty($_G['isHTTPS']) && !in_array($_SERVER['REMOTE_ADDR'], ['127.0.0.1', '::1'], true)) {
        throw new YcideProblem('https_required', 403);
    }
    if ($_SERVER['REQUEST_METHOD'] !== 'POST') {
        header('Allow: POST');
        throw new YcideProblem('post_required', 405);
    }
    $media = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
    if ($media !== 'application/json' || !empty($_SERVER['HTTP_ORIGIN'])) {
        throw new YcideProblem('invalid_request', 400);
    }
    $raw = file_get_contents('php://input', false, null, 0, 4097);
    $data = strlen($raw) <= 4096 ? json_decode($raw, true, 5) : null;
    if (!is_array($data)) {
        throw new YcideProblem('invalid_request', 400);
    }
    $result = match ($data['action'] ?? '') {
        'prepare' => YcideAuth::prepare($data),
        'exchange' => YcideAuth::exchange($data),
        'profile' => YcideAuth::current(YcideAuth::field($data['token'] ?? null)),
        'logout' => YcideAuth::logout(YcideAuth::field($data['token'] ?? null)),
        default => throw new YcideProblem('invalid_request', 400),
    };
    echo json_encode(['ok' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (YcideProblem $problem) {
    http_response_code($problem->getCode());
    echo json_encode(['ok' => false, 'error' => $problem->getMessage()]);
} catch (Throwable $error) {
    http_response_code(503);
    echo '{"ok":false,"error":"service_unavailable"}';
}
exit;
