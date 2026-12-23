#pragma once
// Managed, same-thread tree operations only. Never pass an item pointer
// supplied by the project to a control. Recover it from the live tree.
namespace yc_tree {
inline HWND ownedTree(int handle) {
    HWND h=yc_controls::owned(handle);
    wchar_t type[64]{};
    if(!h||GetWindowThreadProcessId(h,nullptr)!=GetCurrentThreadId()||
       !RealGetWindowClassW(h,type,64)||_wcsicmp(type,WC_TREEVIEWW)||
       !yc_controls::named(h,WC_TREEVIEWW))return nullptr;
    return h;
}
inline HTREEITEM next(HWND h,HTREEITEM it){
    if(auto child=TreeView_GetChild(h,it))return child;
    for(;it;it=TreeView_GetParent(h,it))
        if(auto sibling=TreeView_GetNextSibling(h,it))return sibling;
    return nullptr;
}
inline HTREEITEM at(HWND h,int index){
    if(!h||index<0||unsigned(index)>=TreeView_GetCount(h))return nullptr;
    HTREEITEM it=TreeView_GetRoot(h);
    while(it&&index-->0)it=next(h,it);
    return it;
}
inline int indexOf(HWND h,long long key){
    if(!h||!key)return -1;
    int i=0;
    for(auto t=TreeView_GetRoot(h);t;t=next(h,t),++i)
        if(INT_PTR(t)==key)return i;
    return -1;
}
inline Text text(int handle,int index){
    HWND h=ownedTree(handle);
    auto item=at(h,index);
    if(!item)return {};
    Text value(32768,0);
    TVITEMW data{};
    data.mask=TVIF_TEXT;data.pszText=value.data();data.cchTextMax=int(value.size());data.hItem=item;
    if(!SendMessageW(h,TVM_GETITEMW,0,LPARAM(&data))||!data.pszText)return {};
    return Text(data.pszText,wcsnlen(data.pszText,value.size()));
}
inline Text decoded(const Bytes& data){
    if(data.size()%2)return {};
    Text result(data.size()/2,0);
    if(!data.empty())memcpy(result.data(),data.data(),data.size());
    return result;
}
inline Bytes encoded(const Text& value){
    if(value.empty())return {};
    Bytes result(value.size()*2);
    memcpy(result.data(),value.data(),result.size());
    return result;
}
inline long long insert(int handle,long long parent,Text label,int image,int selected,int value,bool bold,int order=3){
    HWND h=ownedTree(handle);
    if(!h)return 0;
    TVINSERTSTRUCTW t{};
    t.hParent=parent&&parent!=-1?at(h,indexOf(h,parent)):TVI_ROOT;
    if(!t.hParent)return 0;
    t.hInsertAfter=order==2?TVI_FIRST:order==4?TVI_SORT:TVI_LAST;
    t.item.mask=TVIF_TEXT|TVIF_PARAM|TVIF_IMAGE|TVIF_SELECTEDIMAGE|TVIF_STATE;
    t.item.pszText=label.data();t.item.iImage=image;t.item.iSelectedImage=selected;
    t.item.lParam=value;t.item.stateMask=TVIS_BOLD;t.item.state=bold?TVIS_BOLD:0;
    return SendMessageW(h,TVM_INSERTITEMW,0,LPARAM(&t));
}
inline int action(int handle,int op,int index,int value,Text label){
    HWND h=ownedTree(handle);
    if(!h)return (op>=19&&op<=24)||(op>=43&&op<=45)?-1:0;
    switch(op){
    case 0:return label.empty()||!_wcsicmp(label.c_str(),WC_TREEVIEWW);
    case 1:return int(TreeView_GetCount(h));
    case 2:return int(TreeView_GetVisibleCount(h));
    case 3:return int(TreeView_GetTextColor(h));
    case 4:return int(TreeView_GetLineColor(h));
    case 5:TreeView_SetTextColor(h,value);return 1;
    case 6:TreeView_SetLineColor(h,value);return 1;
    case 7:return InvalidateRect(h,nullptr,TRUE)&&UpdateWindow(h);
    case 8:return TreeView_DeleteAllItems(h);
    case 9:case 10:case 11:case 12:case 13:{
        const LONG flags[]={TVS_CHECKBOXES,TVS_TRACKSELECT,TVS_NOSCROLL,TVS_NOHSCROLL,TVS_FULLROWSELECT};
        LONG style=GetWindowLongW(h,GWL_STYLE),flag=flags[op-9];
        if(op==13&&value)style&=~TVS_HASLINES;
        SetWindowLongW(h,GWL_STYLE,value?style|flag:style&~flag);
        return bool(GetWindowLongW(h,GWL_STYLE)&flag)==bool(value);
    }
    case 14:case 15:{
        auto count=TreeView_GetCount(h);
        for(unsigned i=0;i<count;++i){
            if(ownedTree(handle)!=h)return 0;
            unsigned pos=op==14?i:count-1-i;
            if(pos||!value)if(auto it=at(h,int(pos)))TreeView_Expand(h,it,op==14?TVE_EXPAND:TVE_COLLAPSE);
        }
        return 1;
    }
    case 16:return TreeView_SortChildren(h,TVI_ROOT,FALSE);
    case 19:return indexOf(h,INT_PTR(TreeView_GetFirstVisible(h)));
    case 20:return indexOf(h,INT_PTR(TreeView_GetSelection(h)));
    case 46:TreeView_SetBkColor(h,value);return 1;
    case 47:return int(TreeView_GetBkColor(h));
    case 48:TreeView_SetItemHeight(h,value);return 1;
    case 49:return TreeView_GetItemHeight(h);
    case 44:{
        // Legacy index helpers return 32 bits. Reject ambiguous low words
        // rather than resolving them to the wrong node on 64-bit systems.
        int result=-1,i=0;
        for(auto t=TreeView_GetRoot(h);t;t=next(h,t),++i){
            if(int(INT_PTR(t))!=value)continue;
            if(result!=-1)return -1;
            result=i;
        }
        return result;
    }
    case 21:case 22:{
        int count=int(TreeView_GetCount(h));
        for(int i=0;i<count;++i){
            if(op==21){
                auto v=text(handle,i);
                if(value?v==label:v.find(label)!=Text::npos)return i;
            }else if(action(handle,28,i,0,{})==value)return i;
        }
        return -1;
    }
    }
    HTREEITEM it=at(h,index);
    if(!it)return op==23||op==24||op==26||op==27||op==43||op==45?-1:0;
    TVITEMW data{};
    data.hItem=it;
    switch(op){
    case 23:return indexOf(h,INT_PTR(TreeView_GetPrevSibling(h,it)));
    case 24:return indexOf(h,INT_PTR(TreeView_GetNextSibling(h,it)));
    case 25:{
        int n=0;for(auto p=it;p;p=TreeView_GetParent(h,p))++n;return n;
    }
    case 26:case 27:case 28:{
        data.mask=op==26?TVIF_IMAGE:op==27?TVIF_SELECTEDIMAGE:TVIF_PARAM;
        if(!SendMessageW(h,TVM_GETITEMW,0,LPARAM(&data)))return op==28?0:-1;
        return op==26?data.iImage:op==27?data.iSelectedImage:int(data.lParam);
    }
    case 29:return TreeView_EnsureVisible(h,it);
    case 30:return TreeView_Expand(h,it,TVE_EXPAND);
    case 31:return TreeView_Expand(h,it,TVE_COLLAPSE);
    case 32:return TreeView_DeleteItem(h,it);
    case 33:return TreeView_SelectItem(h,it);
    case 34:return TreeView_SortChildren(h,it,FALSE);
    case 35:{
        int n=0;for(auto c=TreeView_GetChild(h,it);c;c=TreeView_GetNextSibling(h,c))++n;return n;
    }
    case 36:return TreeView_GetCheckState(h,it)==1;
    case 37:data.mask=TVIF_STATE;data.stateMask=TVIS_STATEIMAGEMASK;data.state=INDEXTOSTATEIMAGEMASK(value?2:1);break;
    case 38:data.mask=TVIF_STATE;data.stateMask=TVIS_BOLD;data.state=value?TVIS_BOLD:0;break;
    case 39:data.mask=TVIF_IMAGE;data.iImage=value;break;
    case 40:data.mask=TVIF_SELECTEDIMAGE;data.iSelectedImage=value;break;
    case 41:data.mask=TVIF_PARAM;data.lParam=value;break;
    case 42:data.mask=TVIF_TEXT;data.pszText=label.data();break;
    case 43:return indexOf(h,INT_PTR(TreeView_GetParent(h,it)));
    case 45:return action(handle,44,0,int(INT_PTR(it)),{})==index?int(INT_PTR(it)):-1;
    case 50:return (TreeView_GetItemState(h,it,TVIS_EXPANDED)&TVIS_EXPANDED)!=0;
    default:return 0;
    }
    return int(SendMessageW(h,TVM_SETITEMW,0,LPARAM(&data)));
}
}
