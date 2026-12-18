// shell 系统界面支持库原生实现探针：只验证安全的查询类命令（系统特殊目录）。
// 危险命令（关机/重启、删除到回收站、ShellExecute、浏览文件夹对话框）不在自动化探针中调用。
#include <cassert>
#include <cstring>

extern "C" {
const char* shell_GetSpecialFolderPath(int kind);
int shell_CreateLink(const char* lnk, const char* target, const char* remark,
                     const char* args, const char* workdir, int hotkey);
const char* shell_GetShortCut(const char* lnk);
}

int main() {
    // 临时目录(11) 与 Windows 安装目录(9) 都应返回非空路径。
    const char* tmp = shell_GetSpecialFolderPath(11);
    assert(tmp && *tmp);
    const char* win = shell_GetSpecialFolderPath(9);
    assert(win && *win);
    // 非法类型返回空文本。
    const char* bad = shell_GetSpecialFolderPath(999);
    assert(!bad || !*bad);

    // 创建快捷方式：传入真实 exe 目标与临时 lnk 路径，随后查询目标应可读回。
    // 使用系统 notepad 作为目标，避免依赖外部文件。
    const char* lnk = "ycide_shell_probe.lnk";
    int ok = shell_CreateLink(lnk, "C:\\Windows\\System32\\notepad.exe", "probe", "", "", 0);
    assert(ok == 1);
    const char* target = shell_GetShortCut(lnk);
    assert(target && std::strstr(target, "notepad") != nullptr);
    (void)tmp; (void)win; (void)bad; (void)ok; (void)target;
    return 0;
}
