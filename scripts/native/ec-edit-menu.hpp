#pragma once

namespace yc_edit_menu {
using yc_windows::Listener;
using yc_windows::local;

// A 菜单消息 record may be copied by value. Keep only a small selector in it.
// Native callback addresses come exclusively from checked project symbols.
inline thread_local std::vector<Listener> actions;
inline int remember(Listener action){
    if(!action.proc)return 0;
    for(size_t i=0;i<actions.size();++i)
        if(actions[i].owner==action.owner&&actions[i].proc==action.proc)return int(i+1);
    if(actions.size()>=65535)return 0;
    actions.push_back(action);
    return int(actions.size());
}
struct Item {Text name;bool nested;Listener action;};
struct Menu {
    int group,position;
    Text title;
    std::vector<Item> items;
    bool context=false;
};
inline thread_local std::map<HWND,Menu> edits;
constexpr UINT first=2019;
inline void fill(HMENU popup,const Menu& menu){
    HMENU sub=CreatePopupMenu();
    if(!sub)return;
    if(!InsertMenuW(popup,UINT(menu.position),MF_BYPOSITION|MF_POPUP,UINT_PTR(sub),menu.title.c_str())){
        DestroyMenu(sub);
        return;
    }
    UINT id=first;
    for(auto& item:menu.items)AppendMenuW(item.nested?sub:popup,MF_STRING,id++,item.name.c_str());
}
inline LRESULT CALLBACK handle(HWND h,UINT msg,WPARAM w,LPARAM l,UINT_PTR id,DWORD_PTR){
    auto found=edits.find(h);
    if(msg==WM_NCDESTROY){
        RemoveWindowSubclass(h,handle,id);
        edits.erase(h);
    }else if(found!=edits.end()){
        auto& menu=found->second;
        if(msg==WM_CONTEXTMENU){
            bool inClient=SendMessageW(h,WM_NCHITTEST,0,l)!=HTVSCROLL;
            if(auto it=edits.find(h);it!=edits.end())it->second.context=inClient;
            auto result=DefSubclassProc(h,msg,w,l);
            if(auto it=edits.find(h);it!=edits.end())it->second.context=false;
            return result;
        }
        if(msg==WM_ENTERIDLE&&w==MSGF_MENU&&menu.context){
            // Restrict MN_GETHMENU to the popup window of this UI thread.
            HWND popup=local(int(l));
            if(popup&&yc_controls::named(popup,L"#32768")){
                HMENU root=HMENU(SendMessageW(popup,0x01e1,0,0));
                auto current=edits.find(h);
                if(current!=edits.end()&&IsMenu(root)){
                    current->second.context=false;
                    fill(root,current->second);
                }
            }
        }else{
            UINT command=msg==WM_COMMAND&&!l&&!HIWORD(w)?LOWORD(w):msg;
            if(command>=first&&command-first<menu.items.size()){
                auto action=menu.items[command-first].action;
                action.dispatch(int(INT_PTR(h)));
                return 0;
            }
        }
    }
    return DefSubclassProc(h,msg,w,l);
}
inline int attach(int group,int hwnd,int position,const Text& title){
    HWND h=local(hwnd);
    if(!h||!yc_controls::named(h,L"Edit")||edits.count(h))return group;
    if(!SetWindowSubclass(h,handle,1,0))return group;
    static thread_local int nextGroup=0;
    if(!group)group=++nextGroup;
    edits.emplace(h,Menu{group,position,title,{}});
    return group;
}
inline bool add(int group,int hwnd,const Text& title,bool nested,int selector){
    auto it=edits.find(local(hwnd));
    if(it==edits.end()||it->second.group!=group||selector<0||size_t(selector)>actions.size()||
       it->second.items.size()>=65536-first)return false;
    it->second.items.push_back({title,nested,selector?actions[selector-1]:Listener{}});
    return true;
}
inline bool clear(int group,int hwnd,int mode){
    bool changed=false;
    for(auto it=edits.begin();it!=edits.end();){
        if(it->second.group!=group||(mode!=2&&it->first!=local(hwnd))){++it;continue;}
        changed=true;
        if(!mode){it->second.items.clear();break;}
        RemoveWindowSubclass(it->first,handle,1);
        it=edits.erase(it);
    }
    return changed;
}
} // namespace yc_edit_menu
