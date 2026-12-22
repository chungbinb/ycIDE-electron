// x86 only. Never transfer SDK pointers, executable callbacks or handles across processes.

#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <io.h>
#include <fcntl.h>
#include <bcrypt.h>

#pragma pack(push,1)
typedef struct { union {int i; double d; char* s; int64_t l;}; uint32_t type; } Value;
#pragma pack(pop)
typedef void (__cdecl *Call)(Value*,int,Value*);
typedef int (WINAPI *Notify)(int,int,int);
enum { integer=0x80000301u,boolType=0x80000002u,text=0x80000004u,binary=0x80000005u,real=0x80000601u };
static int WINAPI callback(int msg,int a,int b){
  switch(msg){
    case 2024:return (int)malloc(a);
    case 2025:free((void*)a);return 0;
    case 2026:return (int)realloc((void*)a,b);
    case 2027:fprintf(stderr,"krnln: %s\n",(char*)a);exit(4);
    case 2028:exit(0);
    default:return 0;
  }
}
static int verified(HANDLE h,int dp1) {
  static const BYTE dp1Digest[]={0xAB,0xEB,0xBB,0x09,0x81,0xD3,0xD5,0x1E,0xB6,0x3A,0xBC,0xFA,0x68,0xBE,0x98,0xDA,0x0C,0xAE,0x4E,0x6E,0x3B,0x14,0x3D,0xD4,0x31,0xFC,0x84,0x5D,0x14,0x57,0xDB,0xD2};
  const DWORD size=dp1?131072:1671168;
  static const BYTE expected[]={0xde,0x5f,0x6f,0x21,0xf0,0x6e,0x31,0x1d,0x67,0x36,0xd0,0x8e,0xce,0x9f,0x02,0x85,0x38,0xb6,0xf9,0xc1,0x36,0x6a,0x21,0x9b,0x77,0x31,0xb3,0x93,0xcd,0x1a,0x38,0x0f};
  DWORD n=0;
  if(GetFileSize(h,NULL)!=size)return 0;
  BYTE* data=malloc(size); BYTE digest[32]; BCRYPT_ALG_HANDLE algo;
  int ok=data&&ReadFile(h,data,size,&n,NULL)&&n==size&&!BCryptOpenAlgorithmProvider(&algo,BCRYPT_SHA256_ALGORITHM,NULL,0);
  if(ok){
    ok=!BCryptHash(algo,NULL,0,data,n,digest,sizeof digest)&&!memcmp(dp1?dp1Digest:expected,digest,sizeof digest);
    BCryptCloseAlgorithmProvider(algo,0);
  }
  free(data);return ok;
}
static HMODULE loadLibraryFile(int dp1){
  wchar_t path[32768]; DWORD len=GetEnvironmentVariableW(dp1?L"YCIDE_DP1_FNE":L"YCIDE_KRNLN_FNE",path,32768);
  if(len>=32768)return NULL;
  for(wchar_t drive=L'C';drive<=L'Z';++drive){
    if(!len){
      wchar_t root[]={drive,':','\\',0};
      if(GetDriveTypeW(root)!=DRIVE_FIXED)continue;
      wcscpy(path,dp1?L"C:\\Program Files (x86)\\e\\lib\\dp1.fne":L"C:\\Program Files (x86)\\e\\lib\\krnln.fne");path[0]=drive;
    }
    if(path[1]!=L':' || path[2]!=L'\\')return NULL;
    HANDLE h=CreateFileW(path,GENERIC_READ,FILE_SHARE_READ,NULL,OPEN_EXISTING,0,NULL);
    if(h!=INVALID_HANDLE_VALUE){
      HMODULE lib=verified(h,dp1)?LoadLibraryExW(path,NULL,LOAD_LIBRARY_SEARCH_SYSTEM32):NULL;
      CloseHandle(h);if(lib)return lib;
    }
    if(len)break;
  }
  return NULL;
}
static void get(void* dst,size_t n){if(fread(dst,1,n,stdin)!=n)exit(2);}
static void put(const void* src,size_t n){if(fwrite(src,1,n,stdout)!=n)exit(2);}
static int allowed(unsigned op){
  return (op>=336&&op<=412&&op!=399&&(op<370||op>375)&&op!=379)||
    op==566||op==158||(op>=160&&op<=170)||(op>=172&&op<=175)||(op>=418&&op<=421)||
    op==567||op==568||op==570||(op>=658&&op<=661);
}
// The array-returning SDK entry needs the original IDE's array runtime.
// Remember the opened WENX paths and decode only the bounded field directory.
typedef struct {char db[MAX_PATH],name[MAX_PATH],path[MAX_PATH];} IndexPath;
static IndexPath indexes[256];
static unsigned cursor;
static void rememberIndex(Call* commands,const char* path){
  if(!path||!*path)return;
  Value db={0};commands[346](&db,0,NULL);
  if(!db.s)return;
  char full[MAX_PATH],*file=NULL;
  DWORD n=GetFullPathNameA(path,MAX_PATH,full,&file);
  if(n&&n<MAX_PATH&&file&&strlen(db.s)<MAX_PATH){
    IndexPath* slot=&indexes[cursor++%256];
    strcpy(slot->db,db.s);strcpy(slot->path,full);strcpy(slot->name,file);
    char* dot=strrchr(slot->name,'.');
    if(dot)*dot=0;
    else if(n+4<MAX_PATH)strcat(slot->path,".edx");
  }
  free(db.s);
}
static void indexFields(Call* commands,Value* arg){
  unsigned tag=0x20000004,count=0,bytes=4;char fields[256][17];
  Value total={0},name={0},db={0};
  commands[359](&total,0,NULL);
  if(arg->i>0&&arg->i<=total.i){
    commands[360](&name,1,arg);commands[346](&db,0,NULL);
    for(unsigned i=0;db.s&&name.s&&i<256&&i<cursor;i++){
      IndexPath* item=&indexes[(cursor-1-i)%256];
      if(_stricmp(item->db,db.s)||_stricmp(item->name,name.s))continue;
      HANDLE h=CreateFileA(item->path,GENERIC_READ,FILE_SHARE_READ|FILE_SHARE_WRITE,NULL,OPEN_EXISTING,0,NULL);
      if(h==INVALID_HANDLE_VALUE)break;
      unsigned header[13];DWORD read=0;
      if(ReadFile(h,header,sizeof(header),&read,NULL)&&read==sizeof(header)&&header[0]==0x584e4557&&
         header[12]<=256&&ReadFile(h,fields,17*header[12],&read,NULL)&&read==17*header[12]){
        count=header[12];
        for(unsigned j=0;j<count;j++)bytes+=4+strnlen(fields[j],17);
      }
      CloseHandle(h);break;
    }
    free(db.s);free(name.s);
  }
  put(&tag,4);put(&bytes,4);put(&count,4);
  for(unsigned i=0;i<count;i++){
    unsigned n=strnlen(fields[i],17);put(&n,4);if(n)put(fields[i],n);
  }
  fflush(stdout);
}
int main(void){
  SetErrorMode(SEM_FAILCRITICALERRORS|SEM_NOGPFAULTERRORBOX);
  _setmode(0,_O_BINARY);_setmode(1,_O_BINARY);
  HMODULE h=loadLibraryFile(0);
  if(!h){fprintf(stderr,"Install Easy Language krnln.fne 5.7#64 or set YCIDE_KRNLN_FNE\n");return 3;}
  typedef int* (WINAPI *GetInfo)(void);
  GetInfo info=(GetInfo)GetProcAddress(h,"GetNewInf");
  int* meta=info?info():NULL;
  if(!meta||meta[25]!=688||meta[4]!=64)return 3;
  Notify notify=(Notify)meta[30]; Call* commands=(Call*)meta[27];
  notify(1,(int)callback,0);
  int* signatureMeta=NULL;
  uint32_t op;
  while(fread(&op,4,1,stdin)==1){
    unsigned n;get(&n,4);
    int* current=meta;
    if(op==1005||op==1006){
      if(!signatureMeta){
        HMODULE dp1=loadLibraryFile(1);
        GetInfo getInfo=dp1?(GetInfo)GetProcAddress(dp1,"GetNewInf"):NULL;
        signatureMeta=getInfo?getInfo():NULL;
        if(!signatureMeta||signatureMeta[25]!=7){fprintf(stderr,"Verified dp1.fne required for signature commands\n");return 3;}
        if(signatureMeta[30])((Notify)signatureMeta[30])(1,(int)callback,0);
      }
      current=signatureMeta;
      op-=1000;
    }else if(!allowed(op))return 2;
    if(n>256)return 2;
    int* cmd=(int*)current[26]+9*op;
    unsigned count=cmd[7];
    if(((cmd[3]&0x400000)&&op!=361)||n<count||(n>count&&!(cmd[3]&0x200000)))return 2;
    Value args[256]={0},ret={0};
    void* owned[256]={0};
    for(unsigned j=0;j<n;j++){
      unsigned k=j<count?j:count-1;
      int* spec=(int*)cmd[8]+6*k;
      unsigned type,size;get(&type,4);get(&size,4);
      if(size>64*1024*1024)return 2;
      if(!type){if(size||!(spec[5]&3))return 2;continue;}
      if(spec[3]!=0x80000000u && spec[3]!=type)return 2;
      args[j].type=type;
      if(type==65570&&op==339&&j==1){
        typedef struct {char* name;int type,len;char buffer[17];} Field;
        unsigned total;
        if(size<4)return 2;
        get(&total,4);size-=4;
        if(!total||total>1024)return 2;
        unsigned* desc=calloc(1,8+total*(4+sizeof(Field)));
        if(!desc)return 2;
        owned[j]=args[j].s=(char*)desc;
        desc[0]=1;desc[1]=total;
        Field* fields=(Field*)(desc+2+total);
        for(unsigned i=0;i<total;i++){
          Field* f=fields+i;
          unsigned len;
          if(size<12)return 2;
          get(&f->type,4);get(&f->len,4);get(&len,4);size-=12;
          if(!len||len>16||len>size||f->type<1||f->type>11||f->len<0)return 2;
          get(f->buffer,len);size-=len;
          f->name=f->buffer;desc[i+2]=(unsigned)f;
        }
        if(size)return 2;
      }else if(type==text||type==binary){
        char* p=calloc(1,size+9);if(!p)return 2;
        owned[j]=args[j].s=p;
        if(type==binary){((int*)p)[0]=1;((int*)p)[1]=size;p+=8;}
        get(p,size);
      }else if((type==integer||type==boolType||type==0x80000101u||type==0x80000201u||type==0x80000501u)&&size==4)get(&args[j].i,4);
      else if((type==real||type==0x80000003u||type==0x80000401u)&&size==8)get(&args[j].d,8);
      else return 2;
    }
    ret.type=cmd[4];
    if(op==361){indexFields(commands,args);continue;}
    ((Call*)current[27])[op](&ret,n,args);
    if(ret.i&&op==355)rememberIndex(commands,args[0].s);
    if(ret.i&&(op==340||op==341))for(unsigned i=6;i<n;i++)rememberIndex(commands,args[i].s);
    unsigned type=cmd[4]==0x80000000u?ret.type:(unsigned)cmd[4];
    char* data=(char*)&ret;unsigned size=4;
    if(type==text){data=ret.s;size=data?strlen(data):0;}
    else if(type==binary){size=ret.s?((unsigned*)ret.s)[1]:0;data=ret.s?ret.s+8:NULL;}
    else if(type==real||type==0x80000003u||type==0x80000401u)size=8;
    else if(type!=integer&&type!=boolType&&type!=0&&type!=0x80000101u&&type!=0x80000201u&&type!=0x80000501u)return 2;
    put(&type,4);put(&size,4);if(size)put(data,size);fflush(stdout);
    if((type==text||type==binary)&&ret.s){
      int alias=0;
      for(unsigned i=0;i<n;i++)if(owned[i]==ret.s)alias=1;
      if(!alias)free(ret.s);
    }
    for(unsigned i=0;i<n;i++)free(owned[i]);
  }
  if(signatureMeta&&signatureMeta[30])((Notify)signatureMeta[30])(6,0,0);
  notify(6,0,0);
  return 0;
}
