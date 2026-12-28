<?php
if (!defined('IN_DISCUZ')) {
    exit('Access Denied');
}
require_once __DIR__.'/page.php';
$path = 'plugin.php?id=ycide:devices';
ycideRequireLogin($path);
$uid = (int)$_G['uid'];
if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    ycideCheckForm();
    $device = filter_input(INPUT_POST, 'device', FILTER_VALIDATE_INT);
    if ($device > 0) {
        YcideAuth::revoke($uid, $device);
    }
    header('Location: '.$path, true, 303);
    exit;
}

$html = '<p>'.ycideAccountName().'（UID '.$uid.'）</p>'.
        '<p>撤销后，这台设备下次连接社区时需要重新登录。浏览器中的社区登录不受影响。</p>';
$devices = YcideAuth::devices($uid);
if (!$devices) {
    $html .= '<p class="match">没有已授权的设备</p>';
}
foreach ($devices as $device) {
    $id = (int)$device['id'];
    $platform = YcideAuth::PLATFORMS[$device['platform']] ?? '桌面版';
    $html .= '<form method="post" class="device" action="'.$path.'">'.
        '<div><strong>ycIDE · '.$platform.' #'.$id.'</strong>'.
        '<small>授权于 '.dgmdate($device['created_at'], 'Y-m-d H:i').'</small>'.
        '<small>最近使用 '.dgmdate($device['last_seen'], 'Y-m-d H:i').'</small></div>'.
        '<input type="hidden" name="formhash" value="'.ycideEscape(formhash()).'">'.
        '<button class="secondary" type="submit" name="device" value="'.$id.'">撤销授权</button></form>';
}
ycidePage('已授权的设备', $html);
