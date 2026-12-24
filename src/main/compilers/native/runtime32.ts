// C ABI used by the i686 lowering pass. The IR uses four-byte slot indices
// and reserves two slots for managed values, even on 32-bit targets.
export const runtime32 = String.raw`
#define UNICODE
#define _UNICODE
#define COBJMACROS
#include <windows.h>
#include <commctrl.h>
#include <stdio.h>
#include <stdint.h>
#include <math.h>
#include <stdlib.h>
#include <string.h>
typedef intptr_t W;
typedef struct {W raw; int tag,reserved;} Arg;
#pragma pack(push,4)
typedef struct {void *data; int n,cap,borrow,cols,depth;} Arr;
typedef struct {void *(*alloc)(int);void (*release)(void*);void (*resize)(Arr*,int,int,int);} Hooks;
#pragma pack(pop)
typedef W (*Invoke)(int,Arg*,Hooks*);
_Static_assert(sizeof(Arg)==sizeof(W)+8,"i686 bridge ABI");
#define bad() do{fprintf(stderr,"ycIDE x86 runtime error at line %d\n",__LINE__);ExitProcess(70);}while(0)
// Values exchanged with the x64 PE backend must use the same CRT heap.
#if defined(_WIN64) && defined(YC_DLL)
static void* (__cdecl *payloadAlloc)(size_t,size_t);
static void (__cdecl *payloadFree)(void*);
#else
#define payloadAlloc calloc
#define payloadFree free
#endif
static void* mem(int n){
 if(n<0||n>INT_MAX-16)bad();
 // Match the native x64 allocator's 16-byte prefix. Both ABIs store
 // the reference count and length in the two words before the payload.
 int *p=payloadAlloc(1,(size_t)n+2*sizeof(W)+2);if(!p)bad();
 p+=2*sizeof(W)/sizeof(int);p[-2]=1;p[-1]=n;return p;
}
static int len(W p){return p?((int*)p)[-1]:0;}
static W retain(W p){if(p&&((int*)p)[-2]!=-1)InterlockedIncrement((LONG*)p-2);return p;}
static void release(void*p){
 if(p&&((int*)p)[-2]!=-1&&!InterlockedDecrement((LONG*)p-2)){
  if(((int*)p)[-1]==-1)(*(void(**)(void*))p)(p);
  payloadFree((W*)p-2);
 }
}
static void assign(W *p,W v){release((void*)*p);*p=v;}
static void resize(Arr*a,int n,int keep,int size){
 if(!a||a->borrow||a->cap<0||n<0||n>INT_MAX/size)bad();
 int same=keep?min(n,a->n):0;
 // A width of 8 identifies managed elements in the shared hooks protocol.
 // In the PE32 adapter the payload is a packed vector of 32-bit pointers.
 if(size==8){for(int i=same;i<a->n;i++)release(((void**)a->data)[i]);size=sizeof(W);}
 if(n>a->cap||!n){
  int cap=n?n+min(n/2, (INT_MAX/size)-n):0;
  void *b=cap?calloc(cap,size):0;if(cap&&!b)bad();
  if(same)memcpy(b,a->data,same*size);free(a->data);a->data=b;a->cap=cap;
 }
 if(n>same)memset((char*)a->data+same*size,0,(n-same)*size);
 a->n=n;
}
static Hooks hooks={mem,release,resize};
static void* element(Arr*a,int i,int stride){
 if(i<1||i>a->n)bad();return (char*)a->data+(i-1)*(stride==1?sizeof(int):sizeof(W));
}
static W bytes(const void *s,int n){void*p=mem(n);if(n)memcpy(p,s,n);return (W)p;}
static W str(const char*s){return bytes(s,strlen(s));}
static W fromWide(const wchar_t*s){
 int n=WideCharToMultiByte(CP_UTF8,0,s,-1,NULL,0,NULL,NULL);
 char*p=mem(n?n-1:0);WideCharToMultiByte(CP_UTF8,0,s,-1,p,n,NULL,NULL);return (W)p;
}
static wchar_t *wide(W s){
 int n=max(0,len(s));wchar_t*p=calloc(n+1,2);if(!p)bad();
 if(n)MultiByteToWideChar(CP_UTF8,0,(char*)s,n,p,n);return p;
}
static W text(HWND h){int n=GetWindowTextLengthW(h)+1;wchar_t*p=calloc(n,2);GetWindowTextW(h,p,n);W r=fromWide(p);free(p);return r;}
static void setText(HWND h,W s){wchar_t*p=wide(s);SetWindowTextW(h,p);free(p);release((void*)s);}
static W directory(void){wchar_t p[32768]={0};GetModuleFileNameW(NULL,p,32768);wchar_t*q=wcsrchr(p,'\\');if(q)*q=0;return fromWide(p);}
static void *dllString(W s,int unicode){
 if(!s)return NULL;
 wchar_t*p=wide(s);if(unicode)return p;
 int n=WideCharToMultiByte(CP_ACP,0,p,-1,NULL,0,NULL,NULL);
 char*dest=calloc(max(n,len(s)+1),1);WideCharToMultiByte(CP_ACP,0,p,-1,dest,n,NULL,NULL);free(p);return dest;
}
static W readString(void*p,int unicode){
 if(!p)return 0;if(unicode)return fromWide(p);
 int n=MultiByteToWideChar(CP_ACP,0,p,-1,NULL,0);wchar_t*b=calloc(n+1,2);
 MultiByteToWideChar(CP_ACP,0,p,-1,b,n);W r=fromWide(b);free(b);return r;
}
static W cnConvert(W s,int mode){
 if(mode<1||mode>7)return 0;
 wchar_t*src=wide(s);
 if(mode==1||mode==3||mode==4||mode==5){
 DWORD flags=(mode==1||mode==4)?LCMAP_TRADITIONAL_CHINESE:LCMAP_SIMPLIFIED_CHINESE;
 int n=LCMapStringW(0x804,flags,src,-1,0,0);wchar_t*dst=calloc(n+1,2);
 LCMapStringW(0x804,flags,src,-1,dst,n);free(src);src=dst;
 }
 W result=fromWide(src);free(src);return result;
}
static W readNumber(W p,int index,W cursor,int width){
 if(cursor)index=*(int*)cursor;int i=max(1,index)-1,n=len(p);W r=0;
 if(width==8){
   long long value=0;
   if(i<=n-8)memcpy(&value,(char*)p+i,8);
   if(cursor)*(int*)cursor=i<n-8?i+9:-1;
   return bytes(&value,8);
 }
 if(i<=n-width){
   const char*q=(const char*)p+i;
   if(width==4){int32_t value;memcpy(&value,q,4);r=value;}
   else if(width==2){int16_t value;memcpy(&value,q,2);r=value;}
   else r=*(const unsigned char*)q;
 }
 if(cursor)*(int*)cursor=i<n-width?i+width+1:-1;
 return r;
}
static W theme(int mode){
 if((unsigned)mode>3)return 0;
 HMODULE m=LoadLibraryExW(L"uxtheme.dll",0,LOAD_LIBRARY_SEARCH_SYSTEM32);if(!m)return 0;
 void(WINAPI*f)(DWORD)=(void*)GetProcAddress(m,"SetThemeAppProperties");
 if(f)f(mode?2:0);FreeLibrary(m);return f!=0;
}
static W fileOp(int op,W s,W data){
 wchar_t*p=wide(s);W r=0;
 if(op==0)r=GetFileAttributesW(p)!=INVALID_FILE_ATTRIBUTES;
 else if(op==1)r=DeleteFileW(p);
 else{
 FILE*f=_wfopen(p,op==2?L"rb":L"wb");
 if(f){if(op==2){fseek(f,0,SEEK_END);long n=ftell(f);rewind(f);if(n>=0){r=(W)mem(n);((int*)r)[-1]=fread((void*)r,1,n,f);}}
 else r=fwrite((void*)data,1,len(data),f)==len(data);fclose(f);}
 }
 free(p);return r;
}
static W cat(W a,W b){
 int n=len(a),m=len(b);if(n<0||m<0||n>INT_MAX-m)bad();char*p=mem(n+m);
 if(n)memcpy(p,(void*)a,n);if(m)memcpy(p+n,(void*)b,m);return (W)p;
}
static W part(W a,int start,int n,int right,int binary){
 if(binary){int l=len(a);start=right?max(0,l-n):max(0,start-1);return bytes((char*)a+start,max(0,min(n,l-start)));}
 wchar_t*p=wide(a);int l=wcslen(p);start=right?max(0,l-n):max(0,start-1);start=min(l,start);
 p[start+min(max(n,0),l-start)]=0;W r=fromWide(p+start);free(p);return r;
}
static W decode(W a){
 int n=len(a);if(!n)return str("");
 const char* end=memchr((const char*)a,0,n);
 if(end)n=(int)(end-(const char*)a);
 if(!n)return str("");
 int cp=MultiByteToWideChar(CP_UTF8,MB_ERR_INVALID_CHARS,(char*)a,n,0,0)?CP_UTF8:936;
 wchar_t*p=calloc(n+1,2);MultiByteToWideChar(cp,0,(char*)a,n,p,n);W r=fromWide(p);free(p);return r;
}
static W num(double x){return bytes(&x,8);}
static W lng(long long x){return bytes(&x,8);}
static long long integer(W p){return len(p)==8?*(long long*)p:0;}
static double real(W p){return len(p)==8?*(double*)p:0;}
static W format(long double v,int floating){
 char b[96];if(floating)snprintf(b,sizeof b,"%.15g",(double)v);else snprintf(b,sizeof b,"%lld",(long long)v);return str(b);
}
static W mathop(W a,W b,int op,int fp,int cmp){
 long double x=fp?(long double)real(a):(long double)integer(a),y=fp?(long double)real(b):(long double)integer(b);
 if(cmp)return op==0?x==y:op==1?x!=y:op==2?x<y:op==3?x<=y:op==4?x>y:x>=y;
 if(!fp){long long l=integer(a),r=integer(b);if(op>=3&&!r)bad();return lng(op==0?l+r:op==1?l-r:op==2?l*r:op==3?l/r:l%r);}
 return num(op==0?x+y:op==1?x-y:op==2?x*y:op==3?x/y:fmod(x,y));
}
static W divide(W a,W b,int mod){if(!b)bad();return mod?(long long)a%b:(long long)a/b;}
static HMODULE currentModule;
static HMODULE module(const wchar_t*name){
 wchar_t path[32768]={0};GetModuleFileNameW(currentModule,path,32768);wchar_t*p=wcsrchr(path,'\\');
 if(!p||wcslen(name)+1>=32768-(p-path))return NULL;wcscpy(p+1,name);
 HMODULE m=LoadLibraryW(path);if(!m){fprintf(stderr,"DLL %ls error %ld\n",name,GetLastError());}return m;
}
static W invoke(Invoke f,int op,int n,Arg*a,unsigned mask){
 if(!f)bad();
 // A bridge may replace a boxed receiver with its borrowed HWND in the argument frame.
 // Release the owned inputs, never the rewritten native handles.
 void* owned[32];
 for(int i=0;i<n&&i<32;i++)if(mask&(1u<<i))owned[i]=(void*)a[i].raw;
 a[0].reserved=n;
 W v=f(op,a,&hooks);
 for(int i=0;i<n&&i<32;i++)if(mask&(1u<<i))release(owned[i]);
 return v;
}
static HWND widget(HWND h,int id){return id<0?h:GetDlgItem(h,id);}
static int live;
static void pump(HWND modal){
 MSG m;while(live&&(!modal||IsWindow(modal))&&GetMessageW(&m,0,0,0)>0){TranslateMessage(&m);DispatchMessageW(&m);}
}
`
