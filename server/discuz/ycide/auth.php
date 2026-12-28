<?php
if (!defined('IN_DISCUZ')) {
    exit('Access Denied');
}

// 该插件只签发 ycIDE 设备会话，不返回 Discuz 的登录 Cookie 或密码。
final class YcideProblem extends RuntimeException {}

final class YcideAuth {
    const LOGIN_TTL = 300;
    const CODE_TTL = 60;
    const SESSION_TTL = 30 * 86400;
    const PLATFORMS = ['windows' => 'Windows', 'mac' => 'macOS', 'linux' => 'Linux'];

    private static function redis(): Redis {
        global $_G;
        $driver = new memory_driver_redis();
        $driver->init($_G['config']['memory']['redis'] ?? []);
        if (!$driver->enable) {
            throw new YcideProblem('service_unavailable', 503);
        }
        return $driver->obj;
    }

    private static function key(string $type, string $value): string {
        global $_G;
        return $_G['config']['memory']['prefix'].'ycide:v1:'.$type.':'.hash('sha256', $value);
    }

    private static function encode(string $bytes): string {
        return rtrim(strtr(base64_encode($bytes), '+/', '-_'), '=');
    }

    public static function field($value): string {
        if (!is_string($value) || !preg_match('/\A[A-Za-z0-9_-]{43}\z/', $value)) {
            throw new YcideProblem('invalid_request', 400);
        }
        return $value;
    }

    private static function put(string $type, array $data, int $ttl): string {
        $id = self::encode(random_bytes(32));
        $value = json_encode($data, JSON_THROW_ON_ERROR);
        if (!self::redis()->setEx(self::key($type, $id), $ttl, $value)) {
            throw new YcideProblem('service_unavailable', 503);
        }
        return $id;
    }

    private static function read(string $type, string $id): array {
        $value = self::redis()->get(self::key($type, $id));
        if (!$value) {
            throw new YcideProblem('expired_request', 410);
        }
        return json_decode($value, true, 8, JSON_THROW_ON_ERROR);
    }

    // 校验后再原子删除，只有第一个删除成功的请求可以继续。
    private static function consume(string $type, string $id): void {
        if (self::redis()->del(self::key($type, $id)) !== 1) {
            throw new YcideProblem('expired_request', 410);
        }
    }

    public static function prepare(array $data): array {
        $port = $data['port'] ?? null;
        $platform = $data['platform'] ?? null;
        if (!is_int($port) || $port < 1024 || $port > 65535 ||
            !is_string($platform) || !isset(self::PLATFORMS[$platform])) {
            throw new YcideProblem('invalid_request', 400);
        }
        $challenge = self::field($data['challenge'] ?? null);
        $state = self::field($data['state'] ?? null);
        $redis = self::redis();
        $key = self::key('limit', $_SERVER['REMOTE_ADDR'] ?? '');
        $attempts = $redis->incr($key);
        if ($attempts === 1 || $redis->ttl($key) < 0) {
            $redis->expire($key, 60);
        }
        if ($attempts > 30) {
            throw new YcideProblem('rate_limited', 429);
        }
        $match = strtoupper(bin2hex(random_bytes(3)));
        $ticket = self::put('login', compact('port', 'platform', 'challenge', 'state', 'match'), self::LOGIN_TTL);
        return ['ticket' => $ticket, 'match' => $match];
    }

    public static function pending(string $ticket): array {
        return self::read('login', $ticket);
    }

    private static function member(int $uid): array {
        $member = $uid > 0 ? getuserbyuid($uid) : [];
        if (!$member || empty($member['uid']) || !empty($member['freeze']) ||
            (int)$member['status'] === -1 || in_array((int)$member['groupid'], [4, 5, 6, 7, 8], true)) {
            throw new YcideProblem('account_unavailable', 403);
        }
        return $member;
    }

    // 修改社区密码、删除账号或轮换站点 authkey 后，已有设备须重新登录。
    private static function accountTag(array $member): string {
        global $_G;
        $data = $member['uid']."\n".$member['regdate']."\n".$member['password'];
        return hash_hmac('sha256', $data, $_G['config']['security']['authkey']);
    }

    private static function profile(array $member, int $expires): array {
        $uid = (int)$member['uid'];
        return [
            'uid' => $uid,
            'username' => html_entity_decode($member['username'], ENT_QUOTES | ENT_HTML5, 'UTF-8'),
            'avatar' => (string)avatar($uid, 'middle', true),
            'expiresAt' => $expires,
        ];
    }

    // 只接受当前论坛会话中的 UID。回调地址由服务端拼装，不能指定主机或路径。
    public static function decide(string $ticket, bool $approve): string {
        global $_G;
        $login = self::pending($ticket);
        $uid = (int)$_G['uid'];
        $member = $approve ? self::member($uid) : null;
        self::consume('login', $ticket);
        $callback = 'http://127.0.0.1:'.$login['port'].'/ycide/callback?state='.$login['state'];
        if (!$approve) {
            return $callback.'&error=access_denied';
        }
        $code = self::put('code', [
            'uid' => $uid,
            'tag' => self::accountTag($member),
            'state' => $login['state'],
            'challenge' => $login['challenge'],
            'platform' => $login['platform'],
        ], self::CODE_TTL);
        return $callback.'&code='.$code;
    }

    public static function exchange(array $data): array {
        $code = self::field($data['code'] ?? null);
        $state = self::field($data['state'] ?? null);
        $verifier = self::field($data['verifier'] ?? null);
        $grant = self::read('code', $code);
        if (!hash_equals($grant['state'], $state) ||
            !hash_equals($grant['challenge'], self::encode(hash('sha256', $verifier, true)))) {
            throw new YcideProblem('invalid_grant', 400);
        }
        self::consume('code', $code);
        $member = self::member($grant['uid']);
        if (!hash_equals($grant['tag'], self::accountTag($member))) {
            throw new YcideProblem('account_unavailable', 403);
        }
        $now = time();
        $expires = $now + self::SESSION_TTL;
        $token = self::encode(random_bytes(32));
        $profile = self::profile($member, $expires);
        DB::query('DELETE FROM %t WHERE expires_at <= %d LIMIT 100', ['ycide_session', $now]);
        DB::insert('ycide_session', [
            'uid' => $grant['uid'],
            'token_hash' => hash('sha256', $token),
            'account_tag' => $grant['tag'],
            'platform' => $grant['platform'],
            'created_at' => $now,
            'last_seen' => $now,
            'expires_at' => $expires,
        ]);
        return ['token' => $token, 'profile' => $profile];
    }

    public static function current(string $token): array {
        $row = DB::fetch_first('SELECT * FROM %t WHERE token_hash=%s AND expires_at>%d',
            ['ycide_session', hash('sha256', $token), time()]);
        if (!$row) {
            throw new YcideProblem('invalid_session', 401);
        }
        try {
            $member = self::member((int)$row['uid']);
            if (!hash_equals($row['account_tag'], self::accountTag($member))) {
                throw new YcideProblem('invalid_session', 401);
            }
        } catch (YcideProblem $e) {
            self::logout($token);
            throw $e;
        }
        if (time() - $row['last_seen'] >= 300) {
            DB::update('ycide_session', ['last_seen' => time()], ['id' => $row['id']]);
        }
        return ['profile' => self::profile($member, (int)$row['expires_at'])];
    }

    public static function logout(string $token): array {
        DB::delete('ycide_session', ['token_hash' => hash('sha256', $token)]);
        return ['revoked' => true];
    }

    public static function devices(int $uid): array {
        return DB::fetch_all('SELECT id,platform,created_at,last_seen,expires_at FROM %t WHERE uid=%d AND expires_at>%d ORDER BY last_seen DESC,id DESC',
            ['ycide_session', $uid, time()]);
    }

    public static function revoke(int $uid, int $id): void {
        DB::delete('ycide_session', ['uid' => $uid, 'id' => $id]);
    }
}
