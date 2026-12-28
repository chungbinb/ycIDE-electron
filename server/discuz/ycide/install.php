<?php
if (!defined('IN_DISCUZ') || !defined('IN_ADMINCP')) {
    exit('Access Denied');
}

// 保留升级前的设备登录，使用论坛自己的表前缀和字符集。
runquery(<<<'SQL'
CREATE TABLE IF NOT EXISTS cdb_ycide_session (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
  uid INT UNSIGNED NOT NULL,
  token_hash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  account_tag CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
  platform VARCHAR(12) NOT NULL,
  created_at INT UNSIGNED NOT NULL,
  last_seen INT UNSIGNED NOT NULL,
  expires_at INT UNSIGNED NOT NULL,
  PRIMARY KEY (id),
  UNIQUE KEY token_hash (token_hash),
  KEY uid_expires (uid, expires_at),
  KEY expires_at (expires_at)
) ENGINE=InnoDB;
SQL);
$finish = true;
