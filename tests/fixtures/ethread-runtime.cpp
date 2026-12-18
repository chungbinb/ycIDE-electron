// ethread 原生实现探针：验证临界区、线程创建/等待、线程池任务与取信息 ABI。
#include "../../lib/ethread/include/yc_ethread.hpp"

#include <atomic>
#include <cassert>
#include <chrono>
#include <thread>

namespace {
std::atomic<int> g_calls{ 0 };
void addValue(long long value) { g_calls.fetch_add((int)value); }
}

int main() {
    // 临界区
    int section = ethread_CreateCriticalSection();
    assert(section != 0);
    ethread_EnterCriticalSection(section);
    ethread_LeaveCriticalSection(section);
    assert(ethread_DeleteCriticalSection(section) == 1);
    assert(ethread_DeleteCriticalSection(section) == 0);

    // 线程创建 / 等待 / 关闭
    int handle = 0;
    assert(ethread_CreateThread((intptr_t)&addValue, 3, &handle) == 1);
    assert(handle != 0);
    assert(ethread_WaitThread(handle, 5000) == 1);
    assert(g_calls.load() == 3);
    assert(ethread_CloseThreadHandle(handle) == 1);
    assert(ethread_WaitThread(handle, 0) == 0);

    // 线程池任务与信息回读
    ythr::ThreadPool pool;
    assert(ythr::init(pool, 1, 2));
    assert(ythr::addTask(pool, (intptr_t)&addValue, 4));
    ythr::ThreadPoolInfo info{};
    assert(ythr::getInfo(pool, &info));
    for (int i = 0; i < 200 && (info.队列任务数 + info.执行线程数) > 0; ++i) {
        std::this_thread::sleep_for(std::chrono::milliseconds(5));
        assert(ythr::getInfo(pool, &info));
    }
    assert(g_calls.load() == 7);
    assert(info.线程池容量 >= 1);
    assert(info.线程池最大容量 == 2);
    assert(ythr::destroy(pool, 0));
    return 0;
}
