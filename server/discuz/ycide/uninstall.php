<?php
if (!defined('IN_DISCUZ') || !defined('IN_ADMINCP')) {
    exit('Access Denied');
}

runquery('DROP TABLE IF EXISTS cdb_ycide_session;');
$finish = true;
