#include "yc_krnln.hpp"
#include "yc_controls.hpp"
#include <cassert>
using namespace yc_automation;
static std::vector<int> signals,bytes;
static int grew,changed;

int main(){
    Serial serial;
    auto& d=*serial.device;
    d.signal=(uintptr_t)+[](HWND,int code){signals.push_back(code);};
    d.data=(uintptr_t)+[](HWND,int value){bytes.push_back(value);};
    d.marker=88;
    const unsigned char input[]={0,88,255};
    assert(d.deliver(CE_BREAK|CE_FRAME,MS_CTS_ON|MS_DSR_ON|MS_RING_ON|MS_RLSD_ON,input,3));
    assert(d.deliver(0,0,nullptr,0));
    assert((signals==std::vector<int>{1,4,2,3,5,6,7,8,9,10}));
    assert((bytes==std::vector<int>{0,88,255}));
    static Serial::Handle* active=&d;
    d.data=(uintptr_t)+[](HWND,int){active->close();};
    assert(!d.deliver(0,0,input,3));
    DCB dc{};
    serial.eventChar=L"X";
    for(int i=0;i<6;i++)for(int r=0;r<3;r++)for(int t=0;t<3;t++){
        serial.流控制方案=i;serial.Rts流控制=r;serial.Dtr流控制=t;
        assert(serial.configure(dc)&&dc.EvtChar=='X');
        assert(dc.fOutX==(i==5)&&dc.fInX==(i==5));
        assert(dc.fOutxCtsFlow==(i==1||i==2)&&dc.fOutxDsrFlow==(i==3||i==4));
        assert(dc.fRtsControl==(r?r-1:(i==1||i==3?2:1)));
        assert(dc.fDtrControl==(t?t-1:(i==2||i==4?2:1)));
    }
    serial.流控制方案=6;assert(!serial.configure(dc));
    Navigator n;
    n.grid.state->reset(1,1);
    n.readOnly=true;n.command(4);assert(n.grid.state->rows()==1);
    n.readOnly=false;n.allowAdd=false;n.command(4);assert(n.grid.state->rows()==1);
    n.allowAdd=true;n.command(4);assert(n.grid.state->rows()==2);
    n.allowDelete=false;n.command(5);assert(n.grid.state->rows()==2);
    Table table;
    table.数据源=n.grid;
    Grid::State block;
    block.reset(2,3);
    table.events[5]=(uintptr_t)+[](HWND){++grew;};
    table.events[0]=(uintptr_t)+[](HWND,int r,int c,int h,int w){assert(r==1&&c==1&&h==2&&w==3);++changed;};
    table.options[7]=0;assert(!table.pasteBlock(block,1,1));
    table.options[7]=1;assert(table.pasteBlock(block,1,1));
    assert(table.pasteBlock(block,1,1));
    assert(n.grid.state->cols()==3&&grew==1&&changed==2);
    HWND combo=CreateWindowW(L"COMBOBOX",L"",WS_POPUP|CBS_DROPDOWNLIST,0,0,100,100,nullptr,nullptr,nullptr,nullptr);
    assert(combo);
    const UINT kinds[]={0,DRIVE_REMOVABLE,DRIVE_FIXED,DRIVE_CDROM,DRIVE_REMOTE,DRIVE_RAMDISK};
    DWORD mask=GetLogicalDrives();
    for(int kind=0;kind<6;kind++){
        yc_controls::drives(combo,L"",kind);
        int expected=0;
        for(int i=0;i<26;i++){
            wchar_t path[]={wchar_t('A'+i),L':',92,0};
            if((mask&(1u<<i))&&(!kind||GetDriveTypeW(path)==kinds[kind]))++expected;
        }
        assert(SendMessageW(combo,CB_GETCOUNT,0,0)==expected);
    }
    DestroyWindow(combo);
    HWND list=CreateWindowW(L"LISTBOX",L"",WS_POPUP,0,0,100,100,nullptr,nullptr,nullptr,nullptr);
    assert(list);
    for(int i=0;i<5;i++){
        auto file=L"sample.txt";
        HANDLE f=CreateFileW(file,GENERIC_WRITE,0,nullptr,CREATE_NEW,FILE_ATTRIBUTE_NORMAL,nullptr);
        assert(f!=INVALID_HANDLE_VALUE);
        CloseHandle(f);
        DWORD attrs[]={FILE_ATTRIBUTE_NORMAL,FILE_ATTRIBUTE_ARCHIVE,FILE_ATTRIBUTE_READONLY,FILE_ATTRIBUTE_SYSTEM,FILE_ATTRIBUTE_HIDDEN};
        assert(SetFileAttributesW(file,attrs[i]));
        yc_controls::files(list,L".",file,false,1<<i);
        assert(SendMessageW(list,LB_GETCOUNT,0,0)==1);
        yc_controls::files(list,L".",file,false,31^(1<<i));
        assert(!SendMessageW(list,LB_GETCOUNT,0,0));
        SetFileAttributesW(file,FILE_ATTRIBUTE_NORMAL);
        DeleteFileW(file);
    }
    assert(CreateDirectoryW(L"nested",nullptr));
    yc_controls::initFiles(list,L".",L"",true,7,0,0,L"");
    assert(SendMessageW(list,LB_GETCOUNT,0,0)==1);
    yc_controls::fileText(list,false,L"nested");
    assert(SendMessageW(list,LB_GETCOUNT,0,0)==0);
    assert(RemoveDirectoryW(L"nested"));
    yc_controls::color(list,-16777216);
    assert(yc_controls::number(list,L"yc.color")==-16777216);
    DestroyWindow(list);
}
