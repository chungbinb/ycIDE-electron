#include "../include/yc_iext.hpp"
#include <windows.h>
#include <commctrl.h>
#include <algorithm>
#include <memory>
namespace ycext {
static HWND hwnd(const Control& c){return (HWND)c.window;}
static LRESULT CALLBACK cleanup(HWND w,UINT message,WPARAM a,LPARAM b,UINT_PTR id,DWORD_PTR data){
    if(message==WM_NCDESTROY){
        RemoveWindowSubclass(w,cleanup,id);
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
        if(kind==4)ListView_SetExtendedListViewStyle(w,LVS_EX_FULLROWSELECT|LVS_EX_GRIDLINES);
    }
    p->sync();return *p;
}
static BYTE flags(int n){return BYTE((n&3)|((n&4)?0:TBSTATE_ENABLED)|(n&8)|((n&16)?TBSTATE_INDETERMINATE:0));}
static int btnType(int n){
    static const int types[]={BTNS_BUTTON,BTNS_CHECK,BTNS_CHECKGROUP,BTNS_DROPDOWN,BTNS_SEP};
    return n>=0&&n<=4?types[n]:0;
}
void Control::sync(){
    HWND w=hwnd(*this);if(!w)return;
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
void Control::refresh(){
    HWND w=hwnd(*this);if(!w||refreshing)return;
    refreshing=true;
    struct Guard {bool& flag;~Guard(){flag=false;}} guard{refreshing};
    SendMessageW(w,WM_SETREDRAW,FALSE,0);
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
        while(ListView_DeleteColumn(w,0)){}
        for(int j=0;j<cols();j++){
            auto& e=columns[j]; LVCOLUMNW c{};
            c.mask=LVCF_TEXT|LVCF_WIDTH|LVCF_FMT;c.pszText=e.label.data();c.cx=e.width;
            c.fmt=e.type==1?LVCFMT_CENTER:e.type==2?LVCFMT_RIGHT:LVCFMT_LEFT;
            if(e.image>=0){c.mask|=LVCF_IMAGE;c.iImage=e.image;c.fmt|=LVCFMT_IMAGE|(e.right?LVCFMT_BITMAP_ON_RIGHT:0);}
            SendMessageW(w,LVM_INSERTCOLUMNW,j,(LPARAM)&c);
        }
        for(int i=0;i<size();i++){
            auto& e=items[i];LVITEMW r{};
            r.mask=LVIF_TEXT|LVIF_IMAGE|LVIF_PARAM|LVIF_STATE|LVIF_INDENT;
            r.iItem=i;r.iImage=e.image;r.pszText=e.label.data();r.iIndent=e.indent;r.lParam=e.value;
            r.stateMask=LVIS_SELECTED|LVIS_STATEIMAGEMASK;
            r.state=(e.selected?LVIS_SELECTED:0)|INDEXTOSTATEIMAGEMASK(e.check+1);
            SendMessageW(w,LVM_INSERTITEMW,0,(LPARAM)&r);
            for(int j=1;j<cols();j++){
                r.mask=LVIF_TEXT|LVIF_IMAGE;r.iSubItem=j;
                r.pszText=e.extra[j].data();r.iImage=e.icons.count(j)?e.icons[j]:-1;
                SendMessageW(w,LVM_SETITEMW,0,(LPARAM)&r);
            }
        }
    }
    SendMessageW(w,WM_SETREDRAW,TRUE,0);
    RedrawWindow(w,nullptr,nullptr,RDW_INVALIDATE|RDW_ERASE|RDW_ALLCHILDREN);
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
    Item e;e.label=title;e.image=image;e.check=check;e.indent=indent;e.value=value;
    items.insert(items.begin()+pos,e);
    if(kind==4 && window){
        LVITEMW r{};
        r.mask=LVIF_TEXT|LVIF_IMAGE|LVIF_PARAM|LVIF_STATE|LVIF_INDENT;
        r.iItem=pos;r.iImage=image;r.pszText=e.label.data();r.iIndent=indent;r.lParam=value;
        r.stateMask=LVIS_STATEIMAGEMASK;r.state=INDEXTOSTATEIMAGEMASK(check+1);
        if(SendMessageW(hwnd(*this),LVM_INSERTITEMW,0,(LPARAM)&r)!=pos)refresh();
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
    Item e;e.label=title;e.width=width;e.type=type;e.image=image;e.right=right;
    if(i<cols())for(auto& r:items)shift(r,i,1);
    columns.insert(columns.begin()+i,e);refresh();return i;
}
void Control::dropColumn(int i){
    if(i<0||i>=cols())return;
    columns.erase(columns.begin()+i);
    for(auto& r:items)shift(r,i,-1);
    refresh();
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
        case 25:case 73:return e.width;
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
    auto& e=col?columns[i]:items[i];
    switch(code){
        case 7:case 36:case 54:case 78:if(sub)e.icons[sub]=n;else e.image=n;break;
        case 8:e.active=n;break;
        case 9:case 57:e.value=n;break;
        case 34:case 77:e.width=n;break;
        case 35:e.type=n;break;
        case 46:e.state|=n;break;
        case 47:e.state&=~n;break;
        case 55:e.check=n;break;
        case 56:e.indent=n;break;
        default:return false;
    }
    refresh();return true;
}
bool Control::caption(int i,int code,const wchar_t* s,int sub){
    if(code==76){if(i<0||i>=cols())return false;columns[i].label=s;}
    else {
        if(!valid(i))return false;
        auto& e=items[i];
        if(code==33||code==45)e.tip=s;
        else if(sub)e.extra[sub]=s;
        else e.label=s;
        if(kind==4 && window){
            LVITEMW r{};r.iSubItem=sub;r.pszText=const_cast<wchar_t*>(s);
            SendMessageW(hwnd(*this),LVM_SETITEMTEXTW,i,(LPARAM)&r);
            return true;
        }
    }
    refresh();return true;
}
void Control::action(int i,int op){
    HWND w=hwnd(*this);
    if(!valid(i))return;
    auto& e=items[i];
    if(op==10||op==11)e.bold=op==10;
    if(op==12||op==13)e.expanded=op==12;
    if(op==61||op==62)e.selected=op==61;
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
