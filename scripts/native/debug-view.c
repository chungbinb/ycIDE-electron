// In-process inspection for ycIDE native debug builds. All pointers are supplied
// by compiler-generated frame descriptors, never by the debugger client.
#include <windows.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>

typedef unsigned char byte_t;
static void *pointer(const void *p) {
    void *v;
    memcpy(&v, p, sizeof v);
    return v;
}
static int integer(const void *p) {
    int v;
    memcpy(&v, p, 4);
    return v;
}
static int managed(char kind) { return kind!='i' && kind!='b'; }
static void display(const byte_t *slot, char kind) {
    if (kind=='i') { printf("%d",integer(slot)); return; }
    if (kind=='b') { printf("%s",integer(slot)?"真":"假"); return; }
    byte_t *data = pointer(slot);
    int length = data ? integer(data-4) : 0;
    if (kind=='o') { printf("%s", data?"已绑定":"空"); return; }
    if (kind=='x') {
        static const char hex[]="0123456789ABCDEF";
        char chunk[3072];
        int used=0;
        for (int i=0;i<length;i++) {
            if (i) chunk[used++]=' ';
            chunk[used++]=hex[data[i]>>4];
            chunk[used++]=hex[data[i]&15];
            if (used>=(int)sizeof chunk-2) { fwrite(chunk,1,used,stdout); used=0; }
        }
        if (used) fwrite(chunk,1,used,stdout);
        return;
    }
    if (kind=='t') {
        if (length>0) printf("%.*s", (int)strcspn((char*)data,"\r\n"), (char*)data);
    } else if (kind=='l') {
        long long n=0;
        if (length==8) memcpy(&n,data,8);
        printf("%lld",n);
    } else {
        double d=0;
        if (length==8) memcpy(&d,data,8);
        printf("%.15g",d);
    }
}

// Use the executable's heap and its managed-value header on both architectures.
static void *(__cdecl *allocate)(size_t,size_t);
static void (__cdecl *dispose)(void*);
static void *box(int size) {
    if (size<0) return NULL;
    const int header=32; // yc_memory.hpp, ABI v1
    byte_t *base=HeapAlloc(GetProcessHeap(),HEAP_ZERO_MEMORY,(size_t)header+size+2);
    if (!base) return NULL;
    ((uint32_t*)base)[0]=0x424d4359;
    ((uint16_t*)base)[2]=1;
    base[6]=1;
    ((int*)base)[2]=size;
    byte_t *p=base+header;
    ((int*)p)[-2]=1;
    ((int*)p)[-1]=size;
    return p;
}
static void drop(void *value) {
    byte_t *p=value;
    if (!p || integer(p-8)==-1 || InterlockedDecrement((LONG*)(p-8))) return;
    if (integer(p-4)==-1) ((void (__cdecl *)(void*))pointer(p))(p);
    HeapFree(GetProcessHeap(),0,p-32);
}
static int assign(byte_t *slot, char kind, const byte_t *bytes, int size) {
    if (!managed(kind)) {
        if (size!=4 || (kind=='b' && (unsigned)integer(bytes)>1)) return 0;
        memcpy(slot,bytes,4);
        return 1;
    }
    if (kind=='o' || (kind!='t' && kind!='x' && size!=8)) return 0;
    if (kind=='t' && memchr(bytes,0,size)) return 0;
    byte_t *data=box(size);
    if (!data) return 0;
    memcpy(data,bytes,size);
    byte_t *old=pointer(slot);
    memcpy(slot,&data,sizeof data);
    drop(old);
    return 1;
}

// Match sdk/native/bridge.hpp. Packed descriptors can begin on a four-byte boundary.
#pragma pack(push,4)
typedef struct { byte_t *data; int size, capacity, borrowed, columns, depth; } Array;
typedef struct { uintptr_t raw; int tag, reserved; } Arg;
typedef struct { void *(*alloc)(int); void (*release)(void*); void (*resize)(Array*,int,int,int); } Hooks;
#pragma pack(pop)
typedef uintptr_t (__cdecl *Invoke)(int,Arg*,Hooks*);
static int stride(char kind) { return managed(kind)?(int)sizeof(void*):4; }
static int can_resize(Array *a) {
    return a->capacity>=0 && !a->borrowed && !a->columns && !a->depth && a->size>=0 && a->size<=a->capacity;
}
static int resize_array(Array *a, char kind, int count) {
    if (!can_resize(a) || count<0 || count>1000000) return 0;
    if (count==a->size) return 1;
    int width=stride(kind);
    byte_t *next=count?allocate(count,width):NULL;
    if (count && !next) return 0;
    int keep=count<a->size?count:a->size;
    if (keep) memcpy(next,a->data,(size_t)keep*width);
    if (managed(kind)) for (int j=keep;j<a->size;j++) drop(pointer(a->data+(size_t)j*width));
    dispose(a->data);
    a->data=next;
    a->size=a->capacity=count;
    return 1;
}
static byte_t *entry_at(byte_t *frame,int selected) {
    for (byte_t *p=frame+16;pointer(p);p+=16) if (!selected--) return p;
    return NULL;
}
static int rebind(byte_t *frame,const char *tag,byte_t *slot,int source) {
    byte_t *entry=entry_at(frame,source);
    if (!entry || !pointer(entry+8)) return 0;
    const char *other=pointer(entry), *sep=strchr(tag,'|');
    if (strncmp(other,tag,sep-tag+1) || strcmp(strchr(sep+1,'|'),strchr(other+(sep-tag)+1,'|'))) return 0;
    byte_t *replacement=pointer(pointer(entry+8));
    if (!replacement || integer(replacement-4)!=-1) return 0;
    InterlockedIncrement((LONG*)(replacement-8));
    void *old=pointer(slot);
    memcpy(slot,&replacement,sizeof replacement);
    drop(old);
    return 1;
}
// The compiler selects the bridge and operation numbers. No addresses or
// operation numbers are accepted over the debugger's command pipe.
static int property(byte_t *frame,const char *tag, byte_t *slot, const char *name, int id,
                    char expected, const byte_t *bytes, int size) {
    int read,write,control;
    char dll[128];
    if (sscanf(tag+3,":%d:%d:%d:%127[^|]",&read,&write,&control,dll)!=4) return 0;
    char kind=tag[0];
    int lazy=tag[2]=='3';
    printf("__YCDBG_SLOT__|%d|0|%c|0|0|0|%d\n",id,write?kind:'-',lazy && read);
    printf("__YCDBG_VAR__|%s|",name);
    if (!expected && lazy) { puts(read?"未读取":"只写"); return 0; }
    HMODULE lib=GetModuleHandleA(dll);
    Invoke call=lib?(Invoke)GetProcAddress(lib,"yc_invoke"):NULL;
    void *object=pointer(slot);
    if (!call || !object || (!control && integer((byte_t*)object-4)!=-1)) {
        puts("对象不可用"); return 0;
    }
    Hooks hooks={box,drop,NULL};
    Arg args[16]={{(uintptr_t)object,5,1}};
    void *unit=NULL;
    if (control) {
        HWND h=control<0?(HWND)object:GetDlgItem((HWND)object,control);
        if (!h || !IsWindow(h)) { puts("控件不可用"); return 0; }
        args[0].tag=8;
        args[0].raw=(uintptr_t)h;
        if (!_stricmp(dll,"yc-krnln-v1.dll")) {
            unit=(void*)call(10029,args,&hooks);
            if (!unit) { puts("控件不可用"); return 0; }
            args[0].raw=(uintptr_t)unit;
            args[0].tag=5;
        }
    }
    int ok=expected=='p' && read;
    if (expected==kind && write) {
        if (kind=='o' && size==4) {
            const char *type=strchr(name,'|')+1;
            byte_t *entry=entry_at(frame,integer(bytes));
            if (entry && pointer(entry+8)) {
                const char *source=pointer(entry);
                if (!strncmp(source,"o-1:",4) && !strncmp(source+4,dll,strlen(dll)) &&
                    source[4+strlen(dll)]=='|' && !strcmp(strchr(strchr(source,'|')+1,'|')+1,type)) {
                    args[1].raw=(uintptr_t)pointer(pointer(entry+8));
                    args[1].tag=5;
                    ok=args[1].raw!=0;
                }
            }
        } else if (assign((byte_t*)&args[1].raw,kind,bytes,size)) {
            args[1].tag=kind=='i'?1:kind=='b'?2:kind=='t'?3:kind=='x'?4:kind=='l'?6:7;
            ok=1;
        }
        if (ok) {
            args[0].reserved=2;
            call(write,args,&hooks);
            if (managed(kind) && kind!='o') drop((void*)args[1].raw);
            args[0].reserved=1;
            memset(&args[1],0,sizeof(Arg));
        }
    }
    if (read) {
        uintptr_t result=call(read,args,&hooks);
        display((byte_t*)&result,kind);
        putchar('\n');
        if (managed(kind)) drop((void*)result);
    } else puts(ok?"已写入":"只写");
    drop(unit);
    return ok;
}
static int snapshot(byte_t *frame, int selected, int offset, int index,
                    char expected, const byte_t *input, int size) {
    int ok=selected<0 && !expected;
    int id=0;
    for (byte_t *entry=frame+16; pointer(entry); entry+=16,id++) {
        const char *tag=pointer(entry);
        byte_t *slot=pointer(entry+8);
        if (!slot) continue;
        char kind=tag[0];
        // x64 unboxed scalar. Keep the inspector wire format unchanged.
        int rawLong=kind=='L';
        if (rawLong) kind='l';
        int length=atoi(tag+1);
        const char *name=strchr(tag,'|')+1;
        const char *type=strchr(name,'|')+1;
        int n=(int)(type-name-1);
        if (length==-2 || length==-3) {
            if (property(frame,tag,slot,name,id,id==selected?expected:0,input,size)) ok=1;
            continue;
        }
        int resizable=0,columns=0,depth=0;
        if (length>0) {
            const char *shape=strchr(tag,':');
            if (shape && shape<name) sscanf(shape,":%d:%d",&columns,&depth);
        }
        if (!length) {
            Array *a=(Array*)slot;
            resizable=tag[2]=='|' && can_resize(a);
            if (id==selected && expected=='r' && resizable && size==4)
                ok=resize_array(a,kind,integer(input));
            columns=a->columns;
            depth=a->depth;
            length=a->size;
            slot=a->data;
            if (!slot) length=0;
        }
        int start=0, width=stride(kind);
        if (selected==id && offset>=0 && offset%64==0 && (offset==0 || offset<length)) {
            start=offset;
            if (!expected) ok=1;
            else if (expected=='o' && kind=='o' && length<0 && size==4)
                ok=rebind(frame,tag,slot,integer(input));
            else if (kind==expected && ((length<0 && index==0) ||
                    (index>start && index<=length && index-start<=64))) {
                if (rawLong) {
                    ok=size==8;
                    if (ok) memcpy(slot,input,8);
                } else ok=assign(slot+(index?(size_t)(index-1)*width:0),kind,input,size);
            }
        }
        printf("__YCDBG_SLOT__|%d|%d|%c|%d|%d|%d\n",id,start,kind,resizable,columns,depth);
        if (length<0) {
            printf("__YCDBG_VAR__|%s|",name);
            if (rawLong) {
                long long number;
                memcpy(&number,slot,8);
                printf("%lld",number);
            } else display(slot,kind);
            putchar('\n');
        } else {
            printf("__YCDBG_VAR__|%.*s|%s数组|%d\n",n,name,type,length);
            for (int j=start;j<length && j-start<64;j++) {
                printf("__YCDBG_VAR__|%.*s[]|%s|",n,name,type);
                display(slot+(size_t)j*width,kind);
                putchar('\n');
            }
        }
    }
    return ok;
}

static void watch(byte_t *frame,int selected,int index,int ticket) {
    byte_t *entry=frame?entry_at(frame,selected):NULL;
    printf("__YCDBG_WATCH__|%d|",ticket);
    if (entry && pointer(entry+8)) {
        const char *tag=pointer(entry);
        int count=atoi(tag+1);
        byte_t *data=pointer(entry+8);
        if (!count) {
            Array *a=(Array*)data;
            count=a->size;
            data=a->data;
        }
        if (data && index>0 && index<=count) {
            printf("1|");
            display(data+(size_t)(index-1)*stride(tag[0]),tag[0]);
        } else printf("0|");
    } else printf("0|");
    putchar('\n');
    fflush(stdout);
}

static int nibble(int c) {
    return c>='0' && c<='9' ? c-'0' : c>='a' && c<='f' ? c-'a'+10 : -1;
}
__declspec(dllexport) int __cdecl yc_inspect(byte_t *top) {
    HMODULE crt=GetModuleHandleW(L"msvcrt.dll");
    allocate=(void*)GetProcAddress(crt,"calloc");
    dispose=(void*)GetProcAddress(crt,"free");
    if (!allocate || !dispose) return 0;
    printf("__YCDBG_NATIVE__\n");
    snapshot(top,-1,0,0,0,NULL,0);
    printf("__YCDBG_BREAK_END__\n");
    fflush(stdout);
    for (;;) {
        int cmd=getchar();
        if (cmd!=4) return cmd;
        char line[8500], kind;
        int depth,selected,offset,index,pos=0;
        if (!fgets(line,sizeof line,stdin)) return 0;
        if (sscanf(line,"%d %d %d %d %c %n",&depth,&selected,&offset,&index,&kind,&pos)!=5 ||
            !pos || depth<0 || depth>65535) return 0;
        byte_t *frame=top;
        for (int i=0;i<depth && frame;i++) frame=pointer(frame);
        if (kind=='w') { watch(frame,selected,index,offset); continue; }
        // Byte sets use a length-prefixed stream. Only the small command
        // header is line-oriented. Decode completely before replacing a slot.
        int streaming=kind=='x' && line[pos]=='#';
        size_t len=strcspn(line+pos,"\r\n");
        if (!streaming && (len&1)) return 0;
        unsigned long size=streaming?strtoul(line+pos+1,NULL,10):(unsigned long)(len/2);
        if (size>0x7ffffff0UL) return 0;
        byte_t *bytes=malloc(size?size:1);
        int valid=bytes!=NULL;
        for (unsigned long i=0;i<size;i++) {
            int a=streaming?getchar():line[pos+2*i];
            int b=streaming?getchar():line[pos+2*i+1];
            if (a==EOF || b==EOF) { free(bytes); return 0; }
            int hi=nibble(a),lo=nibble(b);
            if (hi<0 || lo<0) valid=0;
            if (valid) bytes[i]=(byte_t)(hi*16+lo);
        }
        printf("__YCDBG_VIEW__|%d\n",frame?depth:0);
        int ok=snapshot(frame?frame:top,frame?selected:-1,offset,index,valid && kind!='-'?kind:0,bytes,(int)size);
        free(bytes);
        ok=ok && valid;
        printf("__YCDBG_VIEW_END__|%d\n",frame && ok);
        fflush(stdout);
    }
}
