#define NOMINMAX
#include "yc_memory.hpp"
static void *held;
extern "C" __declspec(dllexport) int WINAPI HoldBlock(void* data){
 if(!data||held)return 0;
 auto h=ycabi::header(data);
 if(!ycabi::valid(h)||h->owner!=ycabi::Owner::managed||h->refs!=1||(h->length!=9&&h->length!=4)||!ycabi::retain(data))return 0;
 held=data;return h->refs;
}
extern "C" __declspec(dllexport) int WINAPI FinishBlock(){
 if(!held)return 0;
 auto p=std::exchange(held,nullptr);
 auto h=ycabi::header(p);
 constexpr unsigned char expected[]={67,229,155,189,240,159,152,128,68,0};
 constexpr unsigned char binary[]={83,0,82,255};
 bool ok=h->refs==1&&((h->length==9&&!std::memcmp(p,expected,sizeof(expected)))||
                      (h->length==4&&!std::memcmp(p,binary,sizeof(binary))));
 return ycabi::release(p)&&ok;
}

struct Item { int id; char* name; unsigned char* bytes; };
struct Envelope { unsigned char tag; Item item; long long tail; };
static_assert(sizeof(Envelope)==(sizeof(void*)==8 ? 40 : 24));
extern "C" __declspec(dllexport) int WINAPI CheckRecord(Envelope* p) {
    if (!p || p->tag!=17 || p->item.id!=55 || p->tail!=9876543210LL) return 0;
    const unsigned char name[]={65,228,184,173,0}, bytes[]={1,0,255};
    if (!p->item.name || !p->item.bytes ||
        ycabi::header(p->item.name)->length!=4 || ycabi::header(p->item.bytes)->length!=3 ||
        std::memcmp(p->item.name,name,sizeof(name)) || std::memcmp(p->item.bytes,bytes,sizeof(bytes))) return 0;
    p->item.name[0]='X';
    p->item.bytes[1]=77;
    p->item.id=95;
    p->tail=-2026;
    return 1;
}

extern "C" __declspec(dllexport) int WINAPI CheckArrays(
    char** text, unsigned char** binary, Envelope* records, char* (*grid)[2][3]) {
    if (!text || !binary || !records || !grid || !text[1] || !binary[0] ||
        !records[0].item.bytes || !records[1].item.bytes || !grid[1][1][2]) return 0;
    if (text[1][0]!='C' || binary[0][2]!=255 || records[1].tail!=9876543210LL ||
        records[0].item.bytes==records[1].item.bytes || grid[0][0][0] ||
        ycabi::header(grid[1][1][2])->length!=6) return 0;
    text[1][0]='D';
    binary[0][1]=11;
    records[1].item.bytes[1]=12;
    records[0].item.id=73;
    std::memcpy(grid[1][1][2],"ABCDEF",6);
    return 1;
}

extern "C" __declspec(dllexport) int WINAPI CheckAutomation(VARIANT* obj, VARIANT* value){
 if(!obj || obj->vt!=VT_DISPATCH || !obj->pdispVal || !value || value->vt!=VT_I4 || value->lVal!=42)return 0;
 auto dispatch=obj->pdispVal;
 dispatch->AddRef();
 dispatch->Release();
 value->lVal=73;
 return sizeof(VARIANT);
}

static ycabi::Snapshot baseline;
extern "C" __declspec(dllexport) int WINAPI AuditBlocks(int start){
 ycabi::Snapshot now;
 if(!ycabi::snapshot(now))return -1;
 if(start){baseline=now;return 1;}
 return baseline.managed==now.managed && baseline.manual==now.manual && baseline.bytes==now.bytes;
}
