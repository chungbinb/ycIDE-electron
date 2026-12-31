// Compiled only into translation units that opt into V3 or use the recognized timer idiom.
export const timerHeader = '#include <intrin.h>\n'
export const v3Cpp = timerHeader + `
static inline long long yc_v3_counter(bool frequency) {
  LARGE_INTEGER result{};
  if(frequency) QueryPerformanceFrequency(&result);
  else QueryPerformanceCounter(&result);
  return result.QuadPart;
}
static inline const wchar_t* yc_v3_cpu(int kind) {
  if(kind==3) return sizeof(void*)==8?L"x64":L"x86";
  static thread_local wchar_t labels[2][49]{};
  int r[4]={}; char bytes[49]={};
  if(kind==2){
    __cpuid(r,0);
    memcpy(bytes,r+1,4);memcpy(bytes+4,r+3,4);memcpy(bytes+8,r+2,4);
  }else{
    __cpuid(r,0x80000000);
    if((unsigned)r[0]>=0x80000004u)for(int i=0;i<3;i++){
      __cpuid(r,0x80000002+i);memcpy(bytes+i*16,r,16);
    }
  }
  auto dest=labels[kind==2];
  for(int i=0;i<49;i++)dest[i]=(unsigned char)bytes[i];
  return dest;
}
template<class T> static inline auto yc_v3_swap(T v) {
  static_assert(std::is_integral_v<T> && !std::is_same_v<T,bool> && sizeof(T)>=2);
  if constexpr(sizeof(T)==8)return (long long)__builtin_bswap64((uint64_t)v);
  if constexpr(sizeof(T)==4)return (int)__builtin_bswap32((uint32_t)v);
  if constexpr(sizeof(T)==2)return (short)__builtin_bswap16((uint16_t)v);
}
`
