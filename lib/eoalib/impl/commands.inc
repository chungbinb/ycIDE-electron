static size_t pageStart(const Text& t,int page){
    size_t at=0;
    for(int i=1;i<page;i++){at=t.find(L'\f',at);if(at==Text::npos)return t.size();++at;}
    return at;
}
Value State::execute(int k,const Args& v){
    if(k<=10)return files(k,v);
    if(k==24||k>=71&&k<=111||k>=113&&k<=119||k==122||k==123||k>=125&&k<=137||k>=236&&k<=238||k>=244&&k<=256||k==280)return objects(k,v);
    if(k>=139&&k<=203||k==235||k>=239&&k<=241||k==257||k==258||k==278||k>=283)return tables(k,v);
    auto& s=book.sheet();auto& a=v[0].text;auto& b=v[1].text;
    int x=v[0].integer(),y=v[1].integer(),n=book.sheets.size();
    auto& changes=book.changes;
    switch(k){
    case 11:modified=x;break;case 12:return modified;case 13:return file;
    case 14:{
        if(!input(window,L"查找",search))return 0;
        auto pos=s.text.find(search,caret);if(pos==Text::npos)pos=s.text.find(search);
        if(pos==Text::npos)return 0;anchor=pos;caret=pos+search.size();break;
    }
    case 15:replace(a,b,v[2].truth());break;
    case 16:{wchar_t t[64]{};GetTimeFormatW(LOCALE_USER_DEFAULT,0,nullptr,nullptr,t,64);insert(t);break;}
    case 17:insert(number(s.page));break;
    case 18:{Text t;if(!input(window,L"符号",t))return 0;insert(t);break;}
    case 19:case 20:case 21:{
        if(!OpenClipboard(window))return 0;
        if(k==20){
            auto h=GetClipboardData(CF_UNICODETEXT);
            if(auto p=(wchar_t*)GlobalLock(h)){Text t=p;GlobalUnlock(h);CloseClipboard();insert(t);return 1;}
        }else{
            auto t=s.text.substr(std::min(caret,anchor),std::max(caret,anchor)-std::min(caret,anchor));
            auto size=(t.size()+1)*2;auto h=GlobalAlloc(GMEM_MOVEABLE,size);
            if(auto p=GlobalLock(h)){
                memcpy(p,t.c_str(),size);GlobalUnlock(h);EmptyClipboard();
                if(SetClipboardData(CF_UNICODETEXT,h)){CloseClipboard();if(k==21)insert(L"");return 1;}
            }GlobalFree(h);
        }CloseClipboard();return 0;
    }
    case 22:case 112:{
        auto& src=k==22?undo:redo;if(src.empty())return 0;
        (k==22?redo:undo).push_back(book);book=std::move(src.back());src.pop_back();modified=true;anchor=caret=0;break;
    }
    case 23:insert(L"");s.items.erase(std::remove_if(s.items.begin(),s.items.end(),[](auto& o){return o.selected&&!o.locked;}),s.items.end());break;
    case 25:return s.text.empty()&&s.items.empty();
    case 27:setOut(v[0],book.width);setOut(v[1],book.height);break;
    case 28:
        if(x==-1){
            switch(y){
            case DMPAPER_A3:x=2970;y=4200;break;case DMPAPER_A4:x=2100;y=2970;break;
            case DMPAPER_A5:x=1480;y=2100;break;case DMPAPER_LETTER:x=2159;y=2794;break;
            case DMPAPER_LEGAL:x=2159;y=3556;break;default:x=book.width;
            }
        }
        if(y==-1)y=book.height;
        if(x<=0||y<=0||x>50000||y>50000)return 0;book.width=x;book.height=y;break;
    case 29:return book.margin;case 30:book.margin=v[0].margin;break;
    case 31:return book.width<=book.height;
    case 33:book.showMargins=x;break;
    case 34:case 35:return input(window,k==34?L"页眉":L"页脚",k==34?book.header:book.footer);
    case 36:return book.header;case 37:book.header=a;book.headAlign=y;break;
    case 38:return book.footer;case 39:book.footer=a;book.footAlign=y;break;
    case 40:book.header.clear();break;case 41:book.footer.clear();break;
    case 42:if(s.pages>=10000)return 0;caret=anchor=s.text.size();insert(L"\f");s.page=s.pages;break;
    case 43:case 121:{
        int page=k==43?s.pages:s.page;
        if(s.pages<=1)return 0;
        size_t st=pageStart(s.text,page),end=pageStart(s.text,page+1);
        if(k==43&&(st<s.text.size()||std::any_of(s.items.begin(),s.items.end(),[&](auto& o){return o.page==page;})))return 0;
        if(page==s.pages&&st)--st;
        auto t=s.text;t.erase(st,end-st);--s.pages;s.page=std::min(s.page,s.pages);edit(t);
        s.items.erase(std::remove_if(s.items.begin(),s.items.end(),[&](auto& o){return o.page==page;}),s.items.end());for(auto& o:s.items)if(o.page>page)--o.page;break;
    }
    case 44:return s.pages>1;case 45:return s.pages;
    case 46:case 47:{
        if(x<1||x>s.pages)return 0;s.page=x;caret=pageStart(s.text,x);
        if(k==47){
            for(int i=1;i<v[2].integer();i++){auto j=s.text.find(L'\n',caret);if(j==Text::npos)break;caret=j+1;}
            caret=std::min(s.text.size(),caret+std::max(0,v[3].integer()-1));
        }anchor=caret;break;
    }
    case 48:book.background=x;break;
    case 49:if(!a.empty()&&!validFile(a))return 0;book.backgroundFile=a;book.backMode=y;break;
    case 50:return image(a,y,v[2].integer(),v[3].truth());
    case 51:{
        PAGESETUPDLGW d{sizeof d};d.hwndOwner=window;d.Flags=PSD_INHUNDREDTHSOFMILLIMETERS;
        if(!PageSetupDlgW(&d))return 0;
        book.width=d.ptPaperSize.x/10;book.height=d.ptPaperSize.y/10;
        book.margin={int(d.rtMargin.left/10),int(d.rtMargin.top/10),int(d.rtMargin.right/10),int(d.rtMargin.bottom/10)};
        GlobalFree(d.hDevMode);GlobalFree(d.hDevNames);break;
    }
    case 52:if(x<0||x>2)return 0;book.protection=x;break;
    case 54:case 55:case 65:{
        if(k==65&&!copiedSheet)return 0;
        Sheet item=k==65?copied:Sheet{};item.name=b;
        for(int i=1;item.name.empty()||book.index(item.name)>=0;i++){
            if(!b.empty())return 0;item.name=L"工作表"+std::to_wstring(i);
        }
        int j=x<=0?n:x-1;if(j>n)return 0;
        book.sheets.insert(book.sheets.begin()+j,item);book.current=j;caret=anchor=0;break;
    }
    case 56:case 63:{
        int j=k==63?book.current:book.index(a);if(j<0||n==1)return 0;
        book.sheets.erase(book.sheets.begin()+j);book.current=std::clamp(book.current-int(j<=book.current),0,n-2);caret=anchor=0;break;
    }
    case 57:case 60:{
        int j=k==60?book.current:book.index(a);Text name=b;
        if(k==60&&!input(window,L"工作表名称",name))return 0;
        if(j<0||name.empty()||book.index(name)>=0)return 0;
        for(auto& change:changes)if(change.sheet==book.sheets[j].name)change.sheet=name;
        book.sheets[j].name=name;break;
    }
    case 58:return s.name;case 59:if(book.index(a)<0)return 0;book.current=book.index(a);caret=anchor=0;break;
    case 61:return allText(s);case 62:s.items.clear();edit(L"");s.pages=s.page=1;break;
    case 64:copied=s;copiedSheet=true;break;
    case 67:return n;case 68:return book.index(a)+1;
    case 69:return x>=1&&x<=n?book.sheets[x-1].name:Text{};
    case 120:anchor=0;caret=s.text.size();for(auto& o:s.items)o.selected=o.page==s.page;break;
    case 124:{Text t;if(input(window,L"查找",search)&&input(window,L"替换为",t))replace(search,t,true);break;}
    case 204:return book.font;case 205:book.font=x;break;case 207:return book.fg;case 208:book.fg=x;break;
    case 209:return book.shade;case 210:book.shade=x;break;
    case 213:book.fontSize=std::min(200,book.fontSize+1);break;case 214:book.fontSize=std::max(1,book.fontSize-1);break;
    case 215:return int(s.text.size());
    case 216:{
        auto& t=v[2].text;
        if(a.empty()){if(y==0)caret=anchor=0;if(y==1)caret=anchor=s.text.size();insert(t);}
        else{
            Object* o=nullptr;auto c=s.alias(a,&o);if(!c)o=s.object(a);
            if(!o||o->locked||(c&&c->locked))return 0;
            auto& dst=c?c->text:o->text;dst=y==0?t+dst:dst+t;
            if(c)c->value=_wtof(dst.c_str());
        }break;
    }
    case 217:return book.align;case 218:book.align=x;break;case 219:return book.indent;case 220:book.indent=x;break;
    case 221:return book.script;case 222:book.script=x;break;case 226:return book.user;case 227:book.user=a;break;
    case 228:paused=true;break;case 229:paused=false;break;
    case 230:insert(decode(readFile(choose(window,false))));break;
    case 231:{
        POINT pt;GetCursorPos(&pt);auto menu=CreatePopupMenu();
        AppendMenuW(menu,0,19,L"复制");AppendMenuW(menu,0,20,L"粘贴");AppendMenuW(menu,0,21,L"剪切");
        int id=TrackPopupMenu(menu,TPM_RETURNCMD,pt.x,pt.y,0,window,nullptr);DestroyMenu(menu);if(id)return execute(id,v);return 0;
    }
    case 234:{Text t=number(book.align);if(input(window,L"段落对齐 0 左 1 中 2 右",t))book.align=_wtoi(t.c_str());break;}
    case 242:return book.zoom;case 243:if(x<10||x>400)return 0;book.zoom=x;break;
    case 260:return book.tracking;case 261:book.tracking=x;break;
    case 262:case 264:{auto& colors=k==262?book.insertColor:book.deleteColor;return colors.count(a)?colors.at(a):0;}
    case 263:case 265:(k==263?book.insertColor:book.deleteColor)[a]=y;break;
    case 266:case 267:case 268:case 269:case 270:case 271:case 272:{
        if(changes.empty())return 0;
        int count=changes.size();
        if(k==266||k==267)revision=(revision+(k==266?1:count-1))%count;
        if(revision<0||revision>=count)revision=count-1;
        auto& c=changes[revision];int j=book.index(c.sheet);
        if(j>=0)book.current=j;caret=anchor=0;
        if(k==272)MessageBoxW(window,(c.user+L"\n"+c.before+L"\n→ "+c.after).c_str(),caption.c_str(),MB_OK);
        if(k==270&&j>=0)book.sheet().text=c.before;
        if(k==268||k==270)changes.erase(changes.begin()+revision);
        if(k==271)for(auto i=changes.rbegin();i!=changes.rend();++i){int idx=book.index(i->sheet);if(idx>=0)book.sheets[idx].text=i->before;}
        if(k==269||k==271)changes.clear();break;
    }
    case 273:case 274:case 275:print(k,x);break;
    case 277:{LOGFONTW f{};CHOOSEFONTW d{sizeof d};d.lpLogFont=&f;d.hwndOwner=window;d.Flags=CF_SCREENFONTS|CF_EFFECTS;
        if(!ChooseFontW(&d))return 0;book.fontSize=d.iPointSize/10;book.fg=d.rgbColors;break;}
    case 281:previewText=a;break;case 282:caption=a;break;
    default:return 0;
    }return 1;
}
Value Document::run(int k,std::initializer_list<Value> args){
    try{
        Args v{};std::copy_n(args.begin(),std::min(args.size(),v.size()),v.begin());
        static const std::set<int> readOnly={0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,19,22,25,27,29,31,36,38,44,45,46,47,50,52,58,59,61,64,67,68,69,72,73,74,76,79,112,113,114,115,120,122,125,127,129,131,133,135,136,139,140,141,142,144,184,185,186,200,204,207,209,215,217,219,221,226,228,229,238,239,241,242,244,246,247,248,249,260,262,264,266,267,272,273,274,275,278,281,282};
        bool mutate=!readOnly.count(k)&&!(k>=80&&k<=95)&&!(k>=160&&k<=173)&&!(k>=177&&k<=183);
        bool filling=p->book.protection==2&&(k==191||k==192||k==284);
        if(p->book.protection&&!filling&&(mutate||k==22||k==112))return 0;
        Book before;if(mutate)before=p->book;
        auto result=p->execute(k,v);
        if(mutate&&result.truth()){
            if(p->undo.size()>=24)p->undo.erase(p->undo.begin());
            p->undo.push_back(std::move(before));p->redo.clear();p->modified=true;
        }
        if(mutate||k<=10||k==22||k==112||k==46||k==47||k==59||k==122||k==125||k==229||k==241)p->refresh();
        return result;
    }catch(...){return 0;}
}
