<?php
if (!defined('IN_DISCUZ')) {
    exit('Access Denied');
}
require_once __DIR__.'/ticket.php';
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
try {
    if (!YcideAITicket::available()) {
        throw new RuntimeException('unavailable');
    }
    require_once dirname(__DIR__).'/ycide/auth.php';
    $media = strtolower(trim(explode(';', $_SERVER['CONTENT_TYPE'] ?? '')[0]));
    if ($_SERVER['REQUEST_METHOD'] !== 'POST' || $media !== 'application/json' || !empty($_SERVER['HTTP_ORIGIN'])) {
        throw new YcideProblem('invalid_request', 400);
    }
    $raw = file_get_contents('php://input', false, null, 0, 2049);
    $data = strlen($raw) <= 2048 ? json_decode($raw, true, 5) : null;
    if (($data['action'] ?? null) === 'status') {
        if (!YcideAITicket::ready()) {
            throw new RuntimeException('unavailable');
        }
        $result = ['service' => 'ycideai'];
    } elseif (($data['action'] ?? null) === 'issue') {
        $current = YcideAuth::current(YcideAuth::field($data['token'] ?? null));
        $result = ['ticket' => YcideAITicket::issue($current['profile']['uid'], 'desktop')];
    } elseif (($data['action'] ?? null) === 'redeem' && is_string($data['scope'] ?? null)) {
        $result = YcideAITicket::redeem(YcideAuth::field($data['ticket'] ?? null), $data['scope']);
    } else {
        throw new YcideProblem('invalid_request', 400);
    }
    echo json_encode(['ok' => true] + $result, JSON_UNESCAPED_UNICODE | JSON_THROW_ON_ERROR);
} catch (YcideProblem $error) {
    http_response_code($error->getCode());
    echo json_encode(['ok' => false, 'error' => $error->getMessage()]);
} catch (Throwable $error) {
    http_response_code(503);
    echo '{"ok":false,"error":"service_unavailable"}';
}
exit;
