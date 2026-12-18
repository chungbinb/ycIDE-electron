// 多线程支持库Ex（ethread）Windows 原生实现。
// 全局命令走 Win32 线程/临界区/线程消息；线程池命令走 std::thread 任务队列。
#include "../include/yc_ethread.hpp"

#include <windows.h>

#include <algorithm>
#include <atomic>
#include <condition_variable>
#include <mutex>
#include <queue>
#include <thread>
#include <unordered_map>
#include <utility>
#include <vector>

namespace {

struct ThreadRecord {
    HANDLE handle = nullptr;
    DWORD threadId = 0;
};

std::mutex g_threadMutex;
std::unordered_map<int, ThreadRecord> g_threads;
int g_nextHandleId = 1;

int registerThread(HANDLE handle, DWORD threadId) {
    std::lock_guard<std::mutex> lock(g_threadMutex);
    int id = g_nextHandleId++;
    g_threads[id] = { handle, threadId };
    return id;
}

ThreadRecord* findThread(int handleId) {
    std::lock_guard<std::mutex> lock(g_threadMutex);
    auto it = g_threads.find(handleId);
    return it == g_threads.end() ? nullptr : &it->second;
}

bool closeThreadRecord(int handleId) {
    std::lock_guard<std::mutex> lock(g_threadMutex);
    auto it = g_threads.find(handleId);
    if (it == g_threads.end()) return false;
    if (it->second.handle) CloseHandle(it->second.handle);
    g_threads.erase(it);
    return true;
}

struct ThreadStartup {
    intptr_t callback = 0;
    long long data = 0;
};

DWORD WINAPI threadTrampoline(LPVOID raw) {
    std::unique_ptr<ThreadStartup> startup(static_cast<ThreadStartup*>(raw));
    if (!startup) return 0;
    auto callback = reinterpret_cast<void (*)(long long)>(startup->callback);
    if (callback) callback(startup->data);
    return 0;
}

struct MsgLoopStartup {
    intptr_t callback = 0;
};

DWORD WINAPI messageLoopTrampoline(LPVOID raw) {
    std::unique_ptr<MsgLoopStartup> startup(static_cast<MsgLoopStartup*>(raw));
    if (!startup) return 0;
    auto callback = reinterpret_cast<void (*)(int, int, int)>(startup->callback);
    MSG msg = {};
    while (GetMessageW(&msg, nullptr, 0, 0) > 0) {
        if (msg.message == WM_QUIT) break;
        if (callback) callback((int)msg.message, (int)msg.wParam, (int)msg.lParam);
    }
    return 0;
}

std::mutex g_sectionMutex;
std::unordered_map<int, CRITICAL_SECTION*> g_sections;
int g_nextSectionId = 1;

CRITICAL_SECTION* findSection(int id) {
    std::lock_guard<std::mutex> lock(g_sectionMutex);
    auto it = g_sections.find(id);
    return it == g_sections.end() ? nullptr : it->second;
}

} // namespace

extern "C" {

int ethread_CreateThread(intptr_t callback, long long paramData, int* outHandle) {
    auto startup = std::make_unique<ThreadStartup>();
    startup->callback = callback;
    startup->data = paramData;
    DWORD threadId = 0;
    HANDLE handle = CreateThread(nullptr, 0, threadTrampoline, startup.get(), 0, &threadId);
    if (!handle) return 0;
    startup.release();
    if (!outHandle) {
        // 未请求句柄时立即释放句柄，线程本身继续运行到结束。
        CloseHandle(handle);
        return 1;
    }
    *outHandle = registerThread(handle, threadId);
    return 1;
}

int ethread_CreateThreadEx(intptr_t callback, int flags, int* outHandle, long long userParam) {
    auto startup = std::make_unique<ThreadStartup>();
    startup->callback = callback;
    startup->data = userParam;
    DWORD threadId = 0;
    DWORD creationFlags = 0;
    if (flags & 0x4) creationFlags |= CREATE_SUSPENDED;
    HANDLE handle = CreateThread(nullptr, 0, threadTrampoline, startup.get(), creationFlags, &threadId);
    if (!handle) return 0;
    startup.release();
    if (!outHandle) {
        CloseHandle(handle);
        return (int)threadId;
    }
    *outHandle = registerThread(handle, threadId);
    return (int)threadId;
}

int ethread_CreateThreadMsgLoop(intptr_t callback) {
    auto startup = std::make_unique<MsgLoopStartup>();
    startup->callback = callback;
    DWORD threadId = 0;
    HANDLE handle = CreateThread(nullptr, 0, messageLoopTrampoline, startup.get(), 0, &threadId);
    if (!handle) return 0;
    startup.release();
    // 消息循环线程句柄由运行时持有，QuitThreadMsgLoop 只需线程 ID；句柄在此释放不影响消息投递。
    CloseHandle(handle);
    return (int)threadId;
}

int ethread_CreateCriticalSection() {
    auto section = new CRITICAL_SECTION();
    InitializeCriticalSection(section);
    std::lock_guard<std::mutex> lock(g_sectionMutex);
    int id = g_nextSectionId++;
    g_sections[id] = section;
    return id;
}

int ethread_DeleteCriticalSection(int id) {
    CRITICAL_SECTION* section = nullptr;
    {
        std::lock_guard<std::mutex> lock(g_sectionMutex);
        auto it = g_sections.find(id);
        if (it == g_sections.end()) return 0;
        section = it->second;
        g_sections.erase(it);
    }
    DeleteCriticalSection(section);
    delete section;
    return 1;
}

void ethread_EnterCriticalSection(int id) {
    if (CRITICAL_SECTION* section = findSection(id)) EnterCriticalSection(section);
}

void ethread_LeaveCriticalSection(int id) {
    if (CRITICAL_SECTION* section = findSection(id)) LeaveCriticalSection(section);
}

int ethread_WaitThread(int handleId, int timeout) {
    ThreadRecord* record = findThread(handleId);
    if (!record || !record->handle) return 0;
    DWORD wait = timeout < 0 ? INFINITE : (DWORD)timeout;
    return WaitForSingleObject(record->handle, wait) == WAIT_OBJECT_0 ? 1 : 0;
}

int ethread_TerminateThread(int handleId) {
    ThreadRecord* record = findThread(handleId);
    if (!record || !record->handle) return 0;
    return TerminateThread(record->handle, 0) ? 1 : 0;
}

int ethread_CloseThreadHandle(int handleId) {
    return closeThreadRecord(handleId) ? 1 : 0;
}

int ethread_WaitThreadEx(int handleId, int timeout, int processEvents) {
    ThreadRecord* record = findThread(handleId);
    if (!record || !record->handle) return -1;
    (void)processEvents; // MsgWaitForMultipleObjects 需要伴随 UI 事件泵，当前运行时无统一泵，退化为 WaitForSingleObject。
    DWORD wait = timeout < 0 ? INFINITE : (DWORD)timeout;
    DWORD result = WaitForSingleObject(record->handle, wait);
    if (result == WAIT_OBJECT_0) return 0;
    if (result == WAIT_TIMEOUT) return 258;
    return -1;
}

int ethread_SuspendThread(int handleId) {
    ThreadRecord* record = findThread(handleId);
    if (!record || !record->handle) return -1;
    DWORD previous = SuspendThread(record->handle);
    return previous == (DWORD)-1 ? -1 : (int)previous;
}

int ethread_ResumeThread(int handleId) {
    ThreadRecord* record = findThread(handleId);
    if (!record || !record->handle) return -1;
    DWORD previous = ResumeThread(record->handle);
    return previous == (DWORD)-1 ? -1 : (int)previous;
}

int ethread_OpenThread(int threadId) {
    HANDLE handle = OpenThread(THREAD_ALL_ACCESS, FALSE, (DWORD)threadId);
    if (!handle) return 0;
    return registerThread(handle, (DWORD)threadId);
}

int ethread_QuitThreadMsgLoop(int threadId) {
    return PostThreadMessageW((DWORD)threadId, WM_QUIT, 0, 0) ? 1 : 0;
}

int ethread_PostThreadMsg(int threadId, int message, int wParam, int lParam) {
    return PostThreadMessageW((DWORD)threadId, (UINT)message, (WPARAM)wParam, (LPARAM)lParam) ? 1 : 0;
}

} // extern "C"

namespace ythr {

struct ThreadPool::Impl {
    mutable std::mutex mutex;
    std::condition_variable cv;
    std::condition_variable idleCv;
    std::queue<std::pair<intptr_t, long long>> tasks;
    std::vector<std::thread> workers;
    int minThreads = 0;
    int maxThreads = 0;
    int active = 0;
    int suspendCount = 0;
    int state = 0;
    bool initialized = false;
    bool stopping = false;

    void workerLoop() {
        for (;;) {
            std::pair<intptr_t, long long> task;
            {
                std::unique_lock<std::mutex> lock(mutex);
                cv.wait(lock, [&] { return stopping || (!tasks.empty() && suspendCount == 0); });
                if (stopping && tasks.empty()) break;
                if (tasks.empty()) continue;
                task = tasks.front();
                tasks.pop();
                ++active;
            }

            auto callback = reinterpret_cast<void (*)(long long)>(task.first);
            if (callback) callback(task.second);

            {
                std::lock_guard<std::mutex> lock(mutex);
                --active;
                if (tasks.empty() && active == 0) idleCv.notify_all();
            }
        }
    }
};

ThreadPool::ThreadPool() : impl_(std::make_unique<Impl>()) {}
ThreadPool::~ThreadPool() { if (impl_) destroy(*this, 0); }
ThreadPool::ThreadPool(const ThreadPool& /*other*/) : impl_(std::make_unique<Impl>()) {}
ThreadPool& ThreadPool::operator=(const ThreadPool&) {
    impl_ = std::make_unique<Impl>();
    return *this;
}

bool init(ThreadPool& pool, int minThreads, int maxThreads) {
    ThreadPool::Impl& impl = *pool.impl_;
    std::lock_guard<std::mutex> lock(impl.mutex);
    if (impl.initialized || impl.stopping) return false;
    int hardware = std::max(1, (int)std::thread::hardware_concurrency());
    impl.maxThreads = maxThreads > 0 ? maxThreads : hardware;
    impl.minThreads = minThreads > 0 ? std::min(minThreads, impl.maxThreads) : 1;
    impl.state = 2;
    for (int i = 0; i < impl.minThreads; ++i) {
        impl.workers.emplace_back([&impl] { impl.workerLoop(); });
    }
    impl.initialized = true;
    impl.state = 0;
    return true;
}

bool addTask(ThreadPool& pool, intptr_t callback, long long arg) {
    ThreadPool::Impl& impl = *pool.impl_;
    {
        std::lock_guard<std::mutex> lock(impl.mutex);
        if (!impl.initialized || impl.stopping || !callback) return false;
        impl.tasks.push({ callback, arg });
    }
    impl.cv.notify_one();
    return true;
}

bool destroy(ThreadPool& pool, int /*mode*/) {
    ThreadPool::Impl& impl = *pool.impl_;
    {
        std::lock_guard<std::mutex> lock(impl.mutex);
        if (impl.stopping) return true;
        impl.stopping = true;
        impl.state = 3;
    }
    impl.cv.notify_all();
    for (auto& worker : impl.workers) {
        if (worker.joinable()) worker.join();
    }
    std::lock_guard<std::mutex> lock(impl.mutex);
    impl.workers.clear();
    impl.initialized = false;
    return true;
}

int vacant(const ThreadPool& pool) {
    const ThreadPool::Impl& impl = *pool.impl_;
    std::lock_guard<std::mutex> lock(impl.mutex);
    return std::max(0, (int)impl.workers.size() - impl.active);
}

int executeCount(const ThreadPool& pool) {
    const ThreadPool::Impl& impl = *pool.impl_;
    std::lock_guard<std::mutex> lock(impl.mutex);
    return impl.active;
}

int queueCount(const ThreadPool& pool) {
    const ThreadPool::Impl& impl = *pool.impl_;
    std::lock_guard<std::mutex> lock(impl.mutex);
    return (int)impl.tasks.size();
}

int size(const ThreadPool& pool) {
    const ThreadPool::Impl& impl = *pool.impl_;
    std::lock_guard<std::mutex> lock(impl.mutex);
    return (int)impl.workers.size();
}

int maxSize(const ThreadPool& pool) {
    const ThreadPool::Impl& impl = *pool.impl_;
    std::lock_guard<std::mutex> lock(impl.mutex);
    return impl.maxThreads;
}

int isVacant(const ThreadPool& pool) {
    const ThreadPool::Impl& impl = *pool.impl_;
    std::lock_guard<std::mutex> lock(impl.mutex);
    return impl.tasks.empty() && impl.active == 0 ? 1 : 0;
}

int state(const ThreadPool& pool) {
    const ThreadPool::Impl& impl = *pool.impl_;
    std::lock_guard<std::mutex> lock(impl.mutex);
    if (impl.stopping) return 3;
    if (impl.state == 2) return 2;
    if (!impl.tasks.empty() || impl.active > 0) return 1;
    return 0;
}

bool suspend(ThreadPool& pool) {
    ThreadPool::Impl& impl = *pool.impl_;
    {
        std::lock_guard<std::mutex> lock(impl.mutex);
        ++impl.suspendCount;
    }
    impl.cv.notify_all();
    return true;
}

bool resume(ThreadPool& pool) {
    ThreadPool::Impl& impl = *pool.impl_;
    {
        std::lock_guard<std::mutex> lock(impl.mutex);
        if (impl.suspendCount > 0) --impl.suspendCount;
    }
    impl.cv.notify_all();
    return true;
}

bool getInfo(const ThreadPool& pool, ThreadPoolInfo* info) {
    if (!info) return false;
    const int vacantCount = vacant(pool);
    const int execute = executeCount(pool);
    const int queue = queueCount(pool);
    const int poolSize = size(pool);
    const int maxCount = maxSize(pool);
    const int idle = isVacant(pool);
    const int stateValue = state(pool);
    info->空闲线程数 = info->Vacant = vacantCount;
    info->执行线程数 = info->ExecuteCount = execute;
    info->队列任务数 = info->QueueCount = queue;
    info->线程池容量 = info->Size = poolSize;
    info->线程池最大容量 = info->MaxSize = maxCount;
    info->是否空闲 = info->IsVacant = idle;
    info->状态 = info->State = stateValue;
    return true;
}

} // namespace ythr
