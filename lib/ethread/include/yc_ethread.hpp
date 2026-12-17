#pragma once
#include <cstddef>
#include <cstdint>
#include <memory>

namespace ythr {

// 「线程池信息」的 C++ 值类型。中文成员供易语言侧访问，英文成员便于 C++ 侧/探针读取。
struct ThreadPoolInfo {
    int 空闲线程数 = 0;
    int 执行线程数 = 0;
    int 队列任务数 = 0;
    int 线程池容量 = 0;
    int 线程池最大容量 = 0;
    int 是否空闲 = 1;
    int 状态 = 0;

    int Vacant = 0;
    int ExecuteCount = 0;
    int QueueCount = 0;
    int Size = 0;
    int MaxSize = 0;
    int IsVacant = 1;
    int State = 0;
};

template<class T> inline T* out(T& value) { return &value; }
inline std::nullptr_t out(std::nullptr_t) { return nullptr; }

// 「线程池」的 C++ 值类型。真实实现放在 windows.cpp 的 Impl 中，避免头文件暴露线程同步细节。
class ThreadPool {
public:
    ThreadPool();
    ~ThreadPool();
    ThreadPool(const ThreadPool& other);
    ThreadPool& operator=(const ThreadPool& other);
private:
    struct Impl;
    std::unique_ptr<Impl> impl_;
    friend bool init(ThreadPool&, int, int);
    friend bool addTask(ThreadPool&, intptr_t, long long);
    friend bool destroy(ThreadPool&, int);
    friend int vacant(const ThreadPool&);
    friend int executeCount(const ThreadPool&);
    friend int queueCount(const ThreadPool&);
    friend int size(const ThreadPool&);
    friend int maxSize(const ThreadPool&);
    friend int isVacant(const ThreadPool&);
    friend int state(const ThreadPool&);
    friend bool suspend(ThreadPool&);
    friend bool resume(ThreadPool&);
    friend bool getInfo(const ThreadPool&, ThreadPoolInfo*);
};

inline void construct(ThreadPool&) {}
inline void release(ThreadPool&) {}
inline void copy(ThreadPool&) {}

bool init(ThreadPool& pool, int minThreads, int maxThreads);
bool addTask(ThreadPool& pool, intptr_t callback, long long arg);
bool destroy(ThreadPool& pool, int mode);
int vacant(const ThreadPool& pool);
int executeCount(const ThreadPool& pool);
int queueCount(const ThreadPool& pool);
int size(const ThreadPool& pool);
int maxSize(const ThreadPool& pool);
int isVacant(const ThreadPool& pool);
int state(const ThreadPool& pool);
bool suspend(ThreadPool& pool);
bool resume(ThreadPool& pool);
bool getInfo(const ThreadPool& pool, ThreadPoolInfo* info);

} // namespace ythr

extern "C" {
// 定制表达式符号：回调以函数指针位模式传入，输出句柄按 int* 写回。
int ethread_CreateThread(intptr_t callback, long long paramData, int* outHandle);
int ethread_CreateThreadEx(intptr_t callback, int flags, int* outHandle, long long userParam);
int ethread_CreateThreadMsgLoop(intptr_t callback);

// 通用签名符号。
int ethread_CreateCriticalSection();
int ethread_DeleteCriticalSection(int id);
void ethread_EnterCriticalSection(int id);
void ethread_LeaveCriticalSection(int id);
int ethread_WaitThread(int handle, int timeout);
int ethread_TerminateThread(int handle);
int ethread_CloseThreadHandle(int handle);
int ethread_WaitThreadEx(int handle, int timeout, int processEvents);
int ethread_SuspendThread(int handle);
int ethread_ResumeThread(int handle);
int ethread_OpenThread(int threadId);
int ethread_QuitThreadMsgLoop(int threadId);
int ethread_PostThreadMsg(int threadId, int message, int wParam, int lParam);
}
