<?php
if (!defined('IN_DISCUZ')) {
    exit('Access Denied');
}

final class YcideAITicket {
    public static function available(): bool {
        global $_G;
        return !empty($_G['isHTTPS']) && in_array('ycide', $_G['setting']['plugins']['available'] ?? [], true)
            && is_file(dirname(__DIR__).'/ycide/auth.php');
    }

    private static function db(): Redis {
        global $_G;
        $driver = new memory_driver_redis();
        $driver->init($_G['config']['memory']['redis'] ?? []);
        if (empty($driver->enable)) {
            throw new RuntimeException('redis');
        }
        return $driver->obj;
    }

    private static function key(string $scope, string $token): string {
        global $_G;
        return $_G['config']['memory']['prefix'].'ycideai:v1:'.$scope.':'.hash('sha256', $token);
    }

    public static function ready(): bool {
        return self::db()->ping() !== false;
    }

    private static function member(int $uid): array {
        $member = $uid > 0 ? getuserbyuid($uid) : [];
        if (!$member || empty($member['uid']) || !empty($member['freeze']) ||
            (int)$member['status'] === -1 || in_array((int)$member['groupid'], [4, 5, 6, 7, 8], true)) {
            throw new YcideProblem('account_unavailable', 403);
        }
        return $member;
    }

    private static function tag(array $user): string {
        global $_G;
        return hash_hmac('sha256', $user['uid']."\n".$user['regdate']."\n".$user['password'], $_G['config']['security']['authkey']);
    }

    // 桌面授权和网页入口使用独立命名空间，不允许桌面请求取得后台权限。
    public static function issue(int $uid, string $scope): string {
        $user = self::member($uid);
        $db = self::db();
        $limit = self::key('rate', (string)$uid);
        $count = $db->incr($limit);
        if ($count === 1 || $db->ttl($limit) < 0) {
            $db->expire($limit, 60);
        }
        if ($count > 180) {
            throw new YcideProblem('rate_limited', 429);
        }
        $ticket = rtrim(strtr(base64_encode(random_bytes(32)), '+/', '-_'), '=');
        $record = json_encode(['uid' => $uid, 'tag' => self::tag($user)], JSON_THROW_ON_ERROR);
        if (!$db->setEx(self::key($scope, $ticket), $scope === 'portal' ? 120 : 60, $record)) {
            throw new RuntimeException('redis');
        }
        return $ticket;
    }

    public static function redeem(string $ticket, string $scope): array {
        if (!in_array($scope, ['desktop', 'portal'], true)) {
            throw new YcideProblem('invalid_request', 400);
        }
        $db = self::db();
        $key = self::key($scope, $ticket);
        $value = $db->get($key);
        if (!$value || $db->del($key) !== 1) {
            throw new YcideProblem('expired_ticket', 410);
        }
        $stored = json_decode($value, true, 5, JSON_THROW_ON_ERROR);
        $user = self::member($stored['uid']);
        if (!hash_equals($stored['tag'], self::tag($user))) {
            throw new YcideProblem('expired_ticket', 410);
        }
        return ['scope' => $scope, 'user' => [
            'uid' => (int)$user['uid'],
            'username' => html_entity_decode($user['username'], ENT_QUOTES | ENT_HTML5, 'UTF-8'),
            'admin' => $scope === 'portal' && (int)$user['adminid'] === 1,
        ]];
    }
}
