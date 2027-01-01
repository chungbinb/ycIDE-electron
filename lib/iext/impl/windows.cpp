#include "../include/yc_iext.hpp"
#include <windows.h>
#include <commctrl.h>
#include <algorithm>
#include <memory>
namespace ycext {
static HWND hwnd(const Control& c){return (HWND)c.window;}
// 只处理本窗口下已登记的列表框。刷新和代码插入产生的状态通知不属于用户操作。
static LRESULT CALLBACK listNotify(HWND parent,UINT message,WPARAM a,LPARAM b,UINT_PTR id,DWORD_PTR){
    if(message==WM_NOTIFY&&b){
        auto hdr=(NMHDR*)b;
        auto c=hdr->hwndFrom==(HWND)id?(Control*)GetPropW(hdr->hwndFrom,L"ycIDE.iext"):nullptr;
        if(c&&!c->refreshing){
            auto events=c->listEvents;
            auto form=c->form;
            if(hdr->code==LVN_ITEMCHANGED){
                auto change=(NMLISTVIEW*)b;
                int i=change->iItem;
                if(c->valid(i)&&(change->uChanged&LVIF_STATE)){
                    UINT diff=change->uOldState^change->uNewState;
                    if((diff&LVIS_STATEIMAGEMASK)&&(ListView_GetExtendedListViewStyle(hdr->hwndFrom)&LVS_EX_CHECKBOXES)){
                        int state=int((change->uNewState&LVIS_STATEIMAGEMASK)>>12)-1;
                        c->items[i].check=state;
                        if(events.check&&state>=0)
                            reinterpret_cast<void(*)(void*,int,int)>(events.check)(form,i,state);
                    }
                    if((diff&LVIS_FOCUSED)&&(change->uNewState&LVIS_FOCUSED)&&events.focus&&IsWindow((HWND)id))
                        reinterpret_cast<void(*)(void*)>(events.focus)(form);
                }
            }else if(hdr->code==LVN_COLUMNCLICK&&events.column){
                reinterpret_cast<void(*)(void*,int)>(events.column)(form,((NMLISTVIEW*)b)->iSubItem);
            }else if(hdr->code==LVN_HOTTRACK&&events.track&&(ListView_GetExtendedListViewStyle(hdr->hwndFrom)&LVS_EX_TRACKSELECT)){
                reinterpret_cast<void(*)(void*,int)>(events.track)(form,((NMLISTVIEW*)b)->iItem);
            }else if(hdr->code==LVN_ITEMACTIVATE||hdr->code==NM_CLICK||hdr->code==NM_RCLICK){
                auto callback=hdr->code==LVN_ITEMACTIVATE?events.activate:hdr->code==NM_CLICK?events.left:events.right;
                if(callback&&((NMITEMACTIVATE*)b)->iItem>=0)
                    reinterpret_cast<void(*)(void*)>(callback)(form);
            }
        }
    }
    return DefSubclassProc(parent,message,a,b);
}
static LRESULT CALLBACK cleanup(HWND w,UINT message,WPARAM a,LPARAM b,UINT_PTR id,DWORD_PTR data){
    if(message==WM_DESTROY){
        auto c=(Control*)data;
        if(c->kind==4&&c->stateImages)ListView_SetImageList(w,(HIMAGELIST)c->defaultChecks,LVSIL_STATE);
    }
    if(message==WM_NCDESTROY){
        RemoveWindowSubclass(w,cleanup,id);
        if(((Control*)data)->kind==4)RemoveWindowSubclass(GetParent(w),listNotify,UINT_PTR(w));
        RemovePropW(w,L"ycIDE.iext");
        delete (Control*)data;
    }
    return DefSubclassProc(w,message,a,b);
}
Control& control(void* key,int kind){
    HWND w=(HWND)key;
    static thread_local Control missing;
    if(!IsWindow(w)){missing={};missing.kind=kind;return missing;}
    auto p=(Control*)GetPropW(w,L"ycIDE.iext");
    if(!p){
        p=new Control;
        p->window=w;p->kind=kind;
        SetPropW(w,L"ycIDE.iext",p);
        SetWindowSubclass(w,cleanup,1,(DWORD_PTR)p);
        if(kind==3)SendMessageW(w,TB_BUTTONSTRUCTSIZE,sizeof(TBBUTTON),0);
        if(kind==4){
            p->options[size_t(ListOption::Editable)]=!!(GetWindowLongW(w,GWL_STYLE)&LVS_EDITLABELS);
            SetWindowSubclass(GetParent(w),listNotify,UINT_PTR(w),0);
        }
    }
    p->sync();return *p;
}
static BYTE flags(int n){return BYTE((n&3)|((n&4)?0:TBSTATE_ENABLED)|(n&8)|((n&16)?TBSTATE_INDETERMINATE:0));}
static bool precedes(const Item& a,const Item& b,int mode){
    int result=_wcsicmp(a.label.c_str(),b.label.c_str());
    return mode==1?result<0:result>0;
}
void Control::sortItems(){
    int mode=options[size_t(ListOption::Sort)];
    if(mode)std::stable_sort(items.begin(),items.end(),[mode](const Item& a,const Item& b){return precedes(a,b,mode);});
}
int Control::listOption(ListOption option,bool write,int value){
    using Key=ListOption;
    auto& stored=options[size_t(option)];
    HWND h=hwnd(*this);
    const DWORD style=h?GetWindowLongW(h,GWL_STYLE):0;
    const DWORD extended=h?ListView_GetExtendedListViewStyle(h):0;
    auto flag=[&](Key key){return options[size_t(key)]!=0;};
    if(!write){
        if(!h)return stored;
        // LVS_TYPEMASK 的 1 是报表，iext 的 1 是小图标。
        if(option==Key::View){
            constexpr int types[]={0,3,1,2};
            return types[style&LVS_TYPEMASK];
        }
        if(option==Key::Checks)return !!(extended&LVS_EX_CHECKBOXES);
        if(option==Key::Grid)return !!(extended&LVS_EX_GRIDLINES);
        if(option==Key::FullRow)return !!(extended&LVS_EX_FULLROWSELECT);
        if(option==Key::Editable)return !!(style&LVS_EDITLABELS);
        return stored;
    }
    if(option==Key::View||option==Key::Border||option==Key::Sort){
        if(value<0||value>(option==Key::View?3:option==Key::Border?5:2))return 0;
    }else value=!!value;
    stored=value;
    if(option==Key::View)explicitView=true;
    if(option==Key::Sort){
        // 保持内部表项和原生索引一致，不让控件在插入后再次隐式重排。
        if(value&&size()>1){sortItems();refresh();}
        return 0;
    }
    // Win32 只更改 LVS_SINGLESEL 不会取消原有的多选。优先保留焦点所在的已选行。
    if(option==Key::Single&&value){
        int keep=h?ListView_GetNextItem(h,-1,LVNI_FOCUSED|LVNI_SELECTED):-1;
        for(int i=0;i<size();i++)if(items[i].selected){
            if(keep<0)keep=i;
            if(i!=keep){
                items[i].selected=false;
                if(h)ListView_SetItemState(h,i,0,LVIS_SELECTED);
            }
        }
    }
    if(!h)return 0;
    auto extendedStyle=[&](DWORD mask,DWORD bits){
        if((extended&mask)!=bits)ListView_SetExtendedListViewStyleEx(h,mask,bits);
    };
    auto update=[&](DWORD mask,DWORD bits){
        DWORD next=(style&~mask)|bits;
        if(style!=next)SetWindowLongW(h,GWL_STYLE,LONG(next));
    };
    auto toggle=[&](DWORD bit){update(bit,value?bit:0);};
    auto toggleEx=[&](DWORD bit){extendedStyle(bit,value?bit:0);};
    switch(option){
        case Key::View:{
            constexpr DWORD modes[]={LVS_ICON,LVS_SMALLICON,LVS_LIST,LVS_REPORT};
            if(value!=3)rememberColumnWidths();
            update(LVS_TYPEMASK,modes[value]);
            // 先在图标模式赋值时，表头可能要到第一次切换报表时才创建。
            if(value==3&&headerImages)if(auto header=ListView_GetHeader(h))
                Header_SetImageList(header,(HIMAGELIST)headerImages.get());
            break;
        }
        case Key::Border:{
            constexpr DWORD borders[]={0,WS_EX_CLIENTEDGE,WS_EX_WINDOWEDGE,WS_EX_STATICEDGE,WS_EX_DLGMODALFRAME,0};
            DWORD ex=GetWindowLongW(h,GWL_EXSTYLE);
            ex&=~(WS_EX_CLIENTEDGE|WS_EX_WINDOWEDGE|WS_EX_STATICEDGE|WS_EX_DLGMODALFRAME);
            SetWindowLongW(h,GWL_EXSTYLE,LONG(ex|borders[value]));
            update(WS_BORDER,value==5?WS_BORDER:0);break;
        }
        case Key::Alignment:
            update(LVS_ALIGNMASK,value?LVS_ALIGNLEFT:LVS_ALIGNTOP);
            ListView_Arrange(h,value?LVA_ALIGNLEFT:LVA_ALIGNTOP);return 0;
        case Key::Arrange:toggle(LVS_AUTOARRANGE);return 0;
        case Key::Wrap:update(LVS_NOLABELWRAP,value?0:LVS_NOLABELWRAP);return 0;
        case Key::HideHeader:toggle(LVS_NOCOLUMNHEADER);break;
        case Key::HeaderButtons:{
            update(LVS_NOSORTHEADER,value?0:LVS_NOSORTHEADER);
            if(auto header=ListView_GetHeader(h)){
                auto bits=GetWindowLongW(header,GWL_STYLE);
                SetWindowLongW(header,GWL_STYLE,value?bits|HDS_BUTTONS:bits&~HDS_BUTTONS);
            }
            break;
        }
        case Key::FullRow:toggleEx(LVS_EX_FULLROWSELECT);return 0;
        case Key::Grid:toggleEx(LVS_EX_GRIDLINES);return 0;
        case Key::DragHeader:toggleEx(LVS_EX_HEADERDRAGDROP);return 0;
        case Key::FlatScroll:toggleEx(LVS_EX_FLATSB);return 0;
        case Key::Single:toggle(LVS_SINGLESEL);return 0;
        case Key::AlwaysShow:toggle(LVS_SHOWSELALWAYS);return 0;
        case Key::Checks:{
            if(bool(extended&LVS_EX_CHECKBOXES)==bool(value))return 0;
            const bool wasRefreshing=refreshing;
            refreshing=true;
            if(stateImages)ListView_SetImageList(h,(HIMAGELIST)defaultChecks,LVSIL_STATE);
            toggleEx(LVS_EX_CHECKBOXES);
            if(stateImages)defaultChecks=ListView_SetImageList(h,(HIMAGELIST)stateImages.get(),LVSIL_STATE);
            if(value)for(int i=0;i<size();i++){
                auto& check=items[i].check;
                if(check<0)check=0;
                ListView_SetItemState(h,i,INDEXTOSTATEIMAGEMASK(check+1),LVIS_STATEIMAGEMASK);
            }
            refreshing=wasRefreshing;
            return 0;
        }
        case Key::Track:case Key::Hand:case Key::UnderlineHot:case Key::UnderlineCold:case Key::Editable:{
            bool active=flag(Key::Track);
            const DWORD mask=LVS_EX_TRACKSELECT|LVS_EX_ONECLICKACTIVATE|LVS_EX_UNDERLINEHOT|LVS_EX_UNDERLINECOLD;
            const DWORD bits=LVS_EX_TRACKSELECT|(flag(Key::Hand)?LVS_EX_ONECLICKACTIVATE:0)
                |(flag(Key::UnderlineHot)?LVS_EX_UNDERLINEHOT:0)|(flag(Key::UnderlineCold)?LVS_EX_UNDERLINECOLD:0);
            extendedStyle(mask,active?bits:0);
            update(LVS_EDITLABELS,!active&&flag(Key::Editable)?LVS_EDITLABELS:0);
            return 0;
        }
        default:return 0;
    }
    SetWindowPos(h,nullptr,0,0,0,0,SWP_NOSIZE|SWP_NOMOVE|SWP_NOZORDER|SWP_NOACTIVATE|SWP_FRAMECHANGED);
    InvalidateRect(h,nullptr,TRUE);
    return 0;
}
static int btnType(int n){
    static const int types[]={BTNS_BUTTON,BTNS_CHECK,BTNS_CHECKGROUP,BTNS_DROPDOWN,BTNS_SEP};
    return n>=0&&n<=4?types[n]:0;
}
void Control::sync(){
    HWND w=hwnd(*this);if(!w||refreshing)return;
    if(kind==1){
        for(auto& e:items)if(e.handle){
            auto state=TreeView_GetItemState(w,(HTREEITEM)e.handle,TVIS_EXPANDED|TVIS_STATEIMAGEMASK);
            if(TreeView_GetChild(w,(HTREEITEM)e.handle)) e.expanded=bool(state&TVIS_EXPANDED);
            if(state&TVIS_STATEIMAGEMASK)e.check=int(state>>12)-1;
        }
    } else if(kind==4){
        for(auto& item:items)item.selected=false;
        for(int i=ListView_GetNextItem(w,-1,LVNI_SELECTED);valid(i);i=ListView_GetNextItem(w,i,LVNI_SELECTED))
            items[i].selected=true;
    } else if(kind==3){
        for(int i=0;i<size();i++){
            auto f=SendMessageW(w,TB_GETSTATE,i+1,0);
            if(f!=-1)items[i].state=int(f&11)|((f&4)?0:4)|int(f&16);
        }
    }
}
void Control::rememberColumnWidths(){
    auto w=hwnd(*this);
    if(!w||(GetWindowLongW(w,GWL_STYLE)&LVS_TYPEMASK)!=LVS_REPORT)return;
    for(int j=0;j<cols();j++)columns[j].width=ListView_GetColumnWidth(w,j);
}
void Control::refresh(bool rebuildColumns){
    HWND w=hwnd(*this);if(!w||refreshing)return;
    refreshing=true;
    struct Guard {bool& flag;~Guard(){flag=false;}} guard{refreshing};
    const bool visible=!!(GetWindowLongW(w,GWL_STYLE)&WS_VISIBLE);
    if(visible)SendMessageW(w,WM_SETREDRAW,FALSE,0);
    if(kind==1){
        TreeView_DeleteAllItems(w);
        for(auto& e:items){
            TVINSERTSTRUCTW s{};
            s.hParent=e.parent<0?TVI_ROOT:(HTREEITEM)items[e.parent].handle;
            s.hInsertAfter=TVI_LAST;
            auto& t=s.item;
            t.mask=TVIF_TEXT|TVIF_IMAGE|TVIF_SELECTEDIMAGE|TVIF_STATE|TVIF_PARAM;
            t.pszText=e.label.data();t.iImage=e.image;t.iSelectedImage=e.active<0?e.image:e.active;
            t.lParam=e.value;t.stateMask=TVIS_BOLD|TVIS_STATEIMAGEMASK;
            t.state=(e.bold?TVIS_BOLD:0)|INDEXTOSTATEIMAGEMASK(e.check+1);
            e.handle=(void*)SendMessageW(w,TVM_INSERTITEMW,0,(LPARAM)&s);
        }
        for(auto& e:items)if(e.expanded)TreeView_Expand(w,(HTREEITEM)e.handle,TVE_EXPAND);
    } else if(kind==2){
        std::vector<int> edges;
        int x=0;
        for(auto& e:items)edges.push_back(e.width<0?-1:(x+=e.width));
        if(edges.empty())edges.push_back(-1);
        SendMessageW(w,SB_SETPARTS,edges.size(),(LPARAM)edges.data());
        if(items.empty())SendMessageW(w,SB_SETTEXTW,0,(LPARAM)L"");
        for(int i=0;i<size();i++){
            auto& e=items[i];
            int style=e.type==1?SBT_POPOUT:e.type==2?SBT_NOBORDERS:0;
            SendMessageW(w,SB_SETTEXTW,i|style,(LPARAM)e.label.c_str());
            SendMessageW(w,SB_SETTIPTEXTW,i,(LPARAM)e.tip.c_str());
        }
    } else if(kind==3){
        while(SendMessageW(w,TB_BUTTONCOUNT,0,0)>0)if(!SendMessageW(w,TB_DELETEBUTTON,0,0))break;
        for(int i=0;i<size();i++){
            auto& e=items[i];TBBUTTON b{};
            b.iBitmap=e.image<0?I_IMAGENONE:e.image;b.idCommand=i+1;
            b.fsStyle=BYTE(btnType(e.type)|BTNS_AUTOSIZE);
            b.fsState=flags(e.state);b.iString=(INT_PTR)e.label.c_str();
            SendMessageW(w,TB_ADDBUTTONSW,1,(LPARAM)&b);
        }
        SendMessageW(w,TB_AUTOSIZE,0,0);
    } else if(kind==4){
        ListView_DeleteAllItems(w);
        // 表项变化不应重建表头，否则用户调整的列宽和拖动顺序都会丢失。
        if(rebuildColumns){
            while(ListView_DeleteColumn(w,0)){}
            for(int j=0;j<cols();j++){
                auto& e=columns[j]; LVCOLUMNW c{};
                c.mask=LVCF_TEXT|LVCF_WIDTH|LVCF_FMT;c.pszText=e.label.data();c.cx=e.width;
                c.fmt=e.type==1?LVCFMT_CENTER:e.type==2?LVCFMT_RIGHT:LVCFMT_LEFT;
                if(e.image>=0){c.mask|=LVCF_IMAGE;c.iImage=e.image;c.fmt|=LVCFMT_IMAGE|(e.right?LVCFMT_BITMAP_ON_RIGHT:0);}
                SendMessageW(w,LVM_INSERTCOLUMNW,j,(LPARAM)&c);
            }
            if(headerImages)if(auto header=ListView_GetHeader(w))
                Header_SetImageList(header,(HIMAGELIST)headerImages.get());
        }
        for(int i=0;i<size();i++){
            auto& e=items[i];LVITEMW r{};
            r.mask=LVIF_TEXT|LVIF_IMAGE|LVIF_PARAM|LVIF_STATE|LVIF_INDENT;
            r.iItem=i;r.iImage=e.image;r.pszText=e.label.data();r.iIndent=e.indent;r.lParam=e.value;
            r.stateMask=LVIS_SELECTED|LVIS_STATEIMAGEMASK;
            r.state=(e.selected?LVIS_SELECTED:0)|INDEXTOSTATEIMAGEMASK(e.check+1);
            SendMessageW(w,LVM_INSERTITEMW,0,(LPARAM)&r);
            if(options[size_t(ListOption::Checks)]){
                if(e.check<0)e.check=0;
                ListView_SetItemState(w,i,INDEXTOSTATEIMAGEMASK(e.check+1),LVIS_STATEIMAGEMASK);
            }
            for(int j=1;j<cols();j++){
                r.mask=LVIF_TEXT|LVIF_IMAGE;r.iSubItem=j;
                r.pszText=e.extra[j].data();r.iImage=e.icons.count(j)?e.icons[j]:-1;
                SendMessageW(w,LVM_SETITEMW,0,(LPARAM)&r);
            }
        }
    }
    if(visible)SendMessageW(w,WM_SETREDRAW,TRUE,0);
    RedrawWindow(w,nullptr,nullptr,RDW_INVALIDATE|RDW_ERASE|RDW_ALLCHILDREN);
}
bool Control::setImages(int slot,std::vector<unsigned char> bytes){
    HIMAGELIST images=nullptr;
    if(!bytes.empty()){
        IStream* stream=nullptr;
        if(FAILED(CreateStreamOnHGlobal(nullptr,TRUE,&stream)))return false;
        size_t prefix=bytes.size()>=10&&!memcmp(bytes.data(),"MITL",4)?8:0;
        if(SUCCEEDED(stream->Write(bytes.data()+prefix,ULONG(bytes.size()-prefix),nullptr))&&SUCCEEDED(stream->Seek({},STREAM_SEEK_SET,nullptr)))
            images=ImageList_Read(stream);
        stream->Release();
        if(!images)return false;
    }
    auto& owner=slot==1?headerImages:slot==2?stateImages:imageList;
    if(auto h=hwnd(*this)){
        if(kind==1)TreeView_SetImageList(h,images,TVSIL_NORMAL);
        else if(kind==3)SendMessageW(h,TB_SETIMAGELIST,0,(LPARAM)images);
        else if(kind==4){
            SetWindowLongW(h,GWL_STYLE,GetWindowLongW(h,GWL_STYLE)|LVS_SHAREIMAGELISTS);
            if(slot==1){
                if(auto header=ListView_GetHeader(h))Header_SetImageList(header,images);
            }else if(slot==2){
                if(images&&!stateImages)defaultChecks=ListView_GetImageList(h,LVSIL_STATE);
                ListView_SetImageList(h,images?images:(HIMAGELIST)defaultChecks,LVSIL_STATE);
                if(!images)defaultChecks=nullptr;
            }else{
                ListView_SetImageList(h,images,LVSIL_NORMAL);
                ListView_SetImageList(h,images,LVSIL_SMALL);
                // LVSIL_SMALL 会同时重置表头图片，显式表头图片组应独立于表项图片组。
                if(headerImages)if(auto header=ListView_GetHeader(h))
                    Header_SetImageList(header,(HIMAGELIST)headerImages.get());
            }
        }
        InvalidateRect(h,nullptr,TRUE);
    }
    owner.reset(images,[](void* p){if(p)ImageList_Destroy((HIMAGELIST)p);});
    (slot==1?headerBytes:slot==2?stateBytes:imageBytes)=std::move(bytes);
    return true;
}
// iext v1 记录含小端整数与 GBK 文本。整个块核对完毕后再替换，坏数据不能清空已有行。
bool Control::loadListData(const std::vector<unsigned char>& data,bool columnsOnly){
    size_t p=0;
    std::vector<Item> parsed;
    auto number=[&](){int v;memcpy(&v,data.data()+p,4);p+=4;return v;};
    auto text=[&](Text& out){
        auto start=data.begin()+p,end=std::find(start,data.end(),0);
        if(end==data.end())return false;
        int count=int(end-start);
        auto bytes=reinterpret_cast<const char*>(data.data()+p);
        p+=size_t(count)+1;
        if(!count)return true;
        int n=MultiByteToWideChar(936,0,bytes,count,nullptr,0);
        if(!n)return false;
        out.resize(n);
        return MultiByteToWideChar(936,0,bytes,count,out.data(),n)==n;
    };
    int sub=0;
    while(p<data.size()){
        if(data.size()-p<(columnsOnly?14u:19u))return false;
        Item entry;
        bool flag=data[p++]!=0;
        entry.image=number();
        if(columnsOnly){
            entry.right=flag;entry.type=number();entry.width=number();
            if(entry.type<0||entry.type>2||entry.width<0||entry.width>32767||!text(entry.label))return false;
            parsed.push_back(std::move(entry));
        }else{
            entry.check=number();entry.indent=number();entry.value=number();
            if(!text(entry.label)||!text(entry.tip))return false;
            if(flag){
                if(parsed.empty())return false;
                parsed.back().extra[++sub]=std::move(entry.label);
                parsed.back().icons[sub]=entry.image;
            }else{
                sub=0;
                parsed.push_back(std::move(entry));
            }
        }
    }
    if(columnsOnly){
        if(window&&!explicitView&&!parsed.empty())listOption(ListOption::View,true,3);
        columns=std::move(parsed);
    }else{
        items=std::move(parsed);
        sortItems();
    }
    refresh(columnsOnly);
    return true;
}
std::vector<unsigned char> Control::listData(bool columnsOnly) const{
    std::vector<unsigned char> data;
    auto number=[&](int v){auto p=data.size();data.resize(p+4);memcpy(data.data()+p,&v,4);};
    auto text=[&](const Text& value){
        int n=WideCharToMultiByte(936,0,value.c_str(),-1,nullptr,0,nullptr,nullptr);
        auto p=data.size();
        data.resize(p+n);
        WideCharToMultiByte(936,0,value.c_str(),-1,reinterpret_cast<char*>(data.data()+p),n,nullptr,nullptr);
    };
    if(columnsOnly){
        for(int j=0;j<cols();j++){
            const auto& col=columns[j];
            data.push_back(col.right);
            number(col.image);number(col.type);number(this->number(j,73));text(col.label);
        }
    }else for(auto& entry:items){
        data.push_back(0);
        number(entry.image);number(entry.check);number(entry.indent);number(entry.value);
        text(entry.label);text(entry.tip);
        for(int j=1;j<cols();j++){
            data.push_back(1);
            number(entry.icons.count(j)?entry.icons.at(j):-1);number(-1);number(0);number(0);
            text(entry.extra.count(j)?entry.extra.at(j):Text{});text(L"");
        }
    }
    return data;
}
void Control::arrange(){if(window)ListView_Arrange(hwnd(*this),LVA_DEFAULT);}
void Control::clear(){items.clear();refresh();}
bool Control::child(int i) const {
    return valid(i)&&valid(i+1)&&items[i+1].parent==i;
}
bool Control::erase(int i){
    if(!valid(i))return false;
    int last=i+1;
    if(kind==1)while(valid(last)&&items[last].indent>items[i].indent)++last;
    items.erase(items.begin()+i,items.begin()+last);
    if(kind==1)for(auto& e:items)if(e.parent>=last)e.parent-=last-i;
    refresh();return true;
}
int Control::tree(int parent,const wchar_t* text,int pic,int active,int val,bool bold,int check){
    if(parent!=-1&&!valid(parent))return -1;
    Item e;e.label=text;e.image=pic;e.active=active;e.value=val;e.parent=parent;e.bold=bold;e.check=check;
    int pos=size();
    if(parent>=0){
        e.indent=items[parent].indent+1;pos=parent+1;
        while(valid(pos)&&items[pos].indent>=e.indent)++pos;
        for(auto& item:items)if(item.parent>=pos)item.parent++;
    }
    items.insert(items.begin()+pos,e);refresh();return pos;
}
int Control::tree(int parent,const std::vector<Text>& labels,ColumnArg image,ColumnArg active,ColumnArg value,ColumnArg bold,ColumnArg check){
    if(parent!=-1&&!valid(parent))return -1;
    for(auto arg:{image,active,value,bold,check})
        if(arg.values && arg.values->size()!=labels.size())return -1;
    int pos=size(),indent=0;
    if(parent>=0){
        indent=items[parent].indent+1;pos=parent+1;
        while(valid(pos)&&items[pos].indent>=indent)++pos;
    }
    std::vector<Item> group(labels.size());
    for(size_t i=0;i<labels.size();i++){
        auto& e=group[i];
        e.label=labels[i];
        e.image=image.at(i);e.active=active.at(i);e.value=value.at(i);
        e.bold=bold.at(i)!=0;e.check=check.at(i);e.indent=indent;e.parent=parent;
    }
    for(auto& e:items)if(e.parent>=pos)e.parent+=int(labels.size());
    items.insert(items.begin()+pos,group.begin(),group.end());
    refresh();return 0;
}
int Control::part(const wchar_t* title,int width,const wchar_t* tip,int image,int type){
    Item e;e.label=title;e.tip=tip;e.width=width;e.image=image;e.type=type;
    items.push_back(e);refresh();return size()-1;
}
int Control::button(int pos,int type,int image,const wchar_t* title,const wchar_t* tip,int state){
    if(pos==-1)pos=size();
    if(pos<0||pos>size())return -1;
    Item e;e.type=type;e.image=image;e.label=title;e.tip=tip;e.state=state;
    items.insert(items.begin()+pos,e);refresh();return pos;
}
int Control::row(int pos,const wchar_t* title,int image,int check,int indent,int value){
    if(pos==-1)pos=size();
    if(pos<0||pos>size())return -1;
    if(options[size_t(ListOption::Checks)]&&check<0)check=0;
    Item e;e.label=title;e.image=image;e.check=check;e.indent=indent;e.value=value;
    if(int mode=options[size_t(ListOption::Sort)]){
        pos=int(std::upper_bound(items.begin(),items.end(),e,[mode](const Item& a,const Item& b){return precedes(a,b,mode);})-items.begin());
    }
    items.insert(items.begin()+pos,e);
    if(kind==4 && window){
        LVITEMW r{};
        r.mask=LVIF_TEXT|LVIF_IMAGE|LVIF_PARAM|LVIF_STATE|LVIF_INDENT;
        r.iItem=pos;r.iImage=image;r.pszText=e.label.data();r.iIndent=indent;r.lParam=value;
        r.stateMask=LVIS_STATEIMAGEMASK;r.state=INDEXTOSTATEIMAGEMASK(check+1);
        HWND w=hwnd(*this);
        const bool wasRefreshing=refreshing;
        refreshing=true;
        auto index=SendMessageW(w,LVM_INSERTITEMW,0,(LPARAM)&r);
        if(index==pos&&options[size_t(ListOption::Checks)])
            ListView_SetItemState(w,pos,INDEXTOSTATEIMAGEMASK(check+1),LVIS_STATEIMAGEMASK);
        refreshing=wasRefreshing;
        if(index!=pos)refresh();
    }else refresh();
    return pos;
}
static void shift(Item& e,int pos,int delta){
    std::map<int,Text> text;
    std::map<int,int> images;
    e.extra[0]=e.label;e.icons[0]=e.image;
    for(auto& [k,v]:e.extra)if(k!=pos || delta>0)text[k>=pos?k+delta:k]=v;
    for(auto& [k,v]:e.icons)if(k!=pos || delta>0)images[k>=pos?k+delta:k]=v;
    e.label=text[0];e.image=images.count(0)?images[0]:-1;
    text.erase(0);images.erase(0);e.extra.swap(text);e.icons.swap(images);
}
int Control::column(int i,const wchar_t* title,int width,int type,int image,bool right){
    if(i==-1)i=cols();
    if(i<0||i>cols())return -1;
    // 未声明类型且在创建事件中动态建列的旧项目，首次插列时沿用报表模式。
    if(window&&!explicitView&&columns.empty())listOption(ListOption::View,true,3);
    rememberColumnWidths();
    Item e;e.label=title;e.width=width;e.type=type;e.image=image;e.right=right;
    if(i<cols())for(auto& r:items)shift(r,i,1);
    columns.insert(columns.begin()+i,e);refresh(true);return i;
}
void Control::dropColumn(int i){
    if(i<0||i>=cols())return;
    rememberColumnWidths();
    columns.erase(columns.begin()+i);
    for(auto& r:items)shift(r,i,-1);
    refresh(true);
}
int Control::number(int i,int code,int sub) const {
    if(kind==1&&code==1)return valid(i)?items[i].indent+1:0;
    bool col=code>=72&&code<=75;
    if(col?(i<0||i>=cols()):!valid(i))return -1;
    auto& e=col?columns[i]:items[i];
    switch(code){
        case 1:case 51:return e.indent;
        case 3:case 27:case 44:case 49:case 74:return sub?e.icons.count(sub)?e.icons.at(sub):-1:e.image;
        case 4:return e.active;
        case 5:case 52:return e.value;
        case 73:if(window&&(GetWindowLongW(hwnd(*this),GWL_STYLE)&LVS_TYPEMASK)==LVS_REPORT)
                    return ListView_GetColumnWidth(hwnd(*this),i);
                return e.width;
        case 25:return e.width;
        case 26:case 42:case 72:return e.type;
        case 43:return e.state;
        case 50:case 88:return e.check;
        case 60:return e.selected;
        case 83:return e.parent;
        case 85:return e.expanded;
        case 87:return e.bold;
        case 75:return e.right;
        default:return -1;
    }
}
Text Control::text(int i,int code,int sub) const {
    if(code==71)return i>=0&&i<cols()?columns[i].label:Text{};
    if(!valid(i))return {};
    auto& e=items[i];
    if(code==24||code==41)return e.tip;
    return sub?e.extra.count(sub)?e.extra.at(sub):Text{}:e.label;
}
bool Control::write(int i,int code,int n,int sub){
    bool col=code==77||code==78;
    if(col?(i<0||i>=cols()):!valid(i))return false;
    if(col)rememberColumnWidths();
    auto& e=col?columns[i]:items[i];
    switch(code){
        case 7:case 36:case 54:case 78:if(sub)e.icons[sub]=n;else e.image=n;break;
        case 8:e.active=n;break;
        case 9:case 57:e.value=n;break;
        case 34:case 77:e.width=n;break;
        case 35:e.type=n;break;
        case 46:e.state|=n;break;
        case 47:e.state&=~n;break;
        case 55:
            e.check=options[size_t(ListOption::Checks)]&&n<0?0:n;
            if(window){
                const bool wasRefreshing=refreshing;
                refreshing=true;
                ListView_SetItemState(hwnd(*this),i,INDEXTOSTATEIMAGEMASK(e.check+1),LVIS_STATEIMAGEMASK);
                refreshing=wasRefreshing;
            }
            return true;
        case 56:e.indent=n;break;
        default:return false;
    }
    refresh(col);return true;
}
bool Control::caption(int i,int code,const wchar_t* s,int sub){
    if(code==76){
        if(i<0||i>=cols())return false;
        rememberColumnWidths();
        columns[i].label=s;
    }
    else {
        if(!valid(i))return false;
        auto& e=items[i];
        if(code==33||code==45)e.tip=s;
        else if(sub)e.extra[sub]=s;
        else e.label=s;
        if(kind==4&&!sub&&options[size_t(ListOption::Sort)]){
            sortItems();refresh();return true;
        }
        if(kind==4 && window){
            LVITEMW r{};r.iSubItem=sub;r.pszText=const_cast<wchar_t*>(s);
            SendMessageW(hwnd(*this),LVM_SETITEMTEXTW,i,(LPARAM)&r);
            return true;
        }
    }
    refresh(code==76);return true;
}
void Control::action(int i,int op){
    HWND w=hwnd(*this);
    if(!valid(i))return;
    auto& e=items[i];
    if(op==10||op==11)e.bold=op==10;
    if(op==12||op==13)e.expanded=op==12;
    if(op==61&&options[size_t(ListOption::Single)])for(auto& item:items)item.selected=false;
    if(op==61||op==62){
        e.selected=op==61;
        if(w)ListView_SetItemState(w,i,e.selected?LVIS_SELECTED:0,LVIS_SELECTED);
        return;
    }
    if(op==14)for(int p=e.parent;p>=0;p=items[p].parent)items[p].expanded=true;
    if(op!=15&&op!=69&&op!=82)refresh();
    if(!w)return;
    if(op==14)TreeView_EnsureVisible(w,(HTREEITEM)e.handle);
    if(op==15)SendMessageW(w,TVM_EDITLABELW,0,(LPARAM)e.handle);
    if(op==69)ListView_EnsureVisible(w,i,FALSE);
    if(op==82)SendMessageW(w,LVM_EDITLABELW,i,0);
}
void Control::checks(int i,int state,bool recursive){
    if(i==-1&&recursive){for(auto& e:items)e.check=state;}
    else if(valid(i)){
        items[i].check=state;
        if(recursive)for(int j=i+1;valid(j)&&items[j].indent>items[i].indent;j++)items[j].check=state;
    }
    refresh();
}
int Control::position(int i,int which) const {
    if(!valid(i))return -1;
    RECT r{};HWND w=hwnd(*this);
    if(w)SendMessageW(w,SB_GETRECT,i,(LPARAM)&r);
    else {for(int j=0;j<i;j++)r.left+=items[j].width;r.right=r.left+items[i].width;r.bottom=22;}
    return which==28?r.left:which==29?r.top:which==30?r.right-r.left:r.bottom-r.top;
}
int Control::find(const wchar_t* s,int start,bool exact,int col) const {
    for(int i=std::max(0,start);i<size();i++)for(int j=col<0?0:col;j<(col<0?std::max(1,cols()):col+1);j++){
        auto v=text(i,48,j);
        if(exact?v==s:v.find(s)!=Text::npos)return i;
    }
    return -1;
}
int Control::findValue(int start,int n) const {
    for(int i=std::max(start,0);i<size();i++)if(items[i].value==n)return i;
    return -1;
}
std::vector<long long> Control::selection() const{
    std::vector<long long> out;
    for(int i=0;i<size();i++)if(items[i].selected)out.push_back(i);
    return out;
}
}

extern "C" void iext_register_window_units(HINSTANCE) {
    INITCOMMONCONTROLSEX c{sizeof(c),ICC_TREEVIEW_CLASSES|ICC_LISTVIEW_CLASSES|ICC_BAR_CLASSES};
    InitCommonControlsEx(&c);
}
