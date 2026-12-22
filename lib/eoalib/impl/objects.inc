Value State::objects(int k,const Args& v){
    auto& s=book.sheet();auto& a=v[0].text;auto& b=v[1].text;
    int x=v[0].integer(),y=v[1].integer(),z=v[2].integer(),w=v[3].integer();
    auto p=s.object(a);
    if(k==24){
        if(x<0||x>26)return 0;
        Text path;
        if(x==11){path=choose(window,false);if(!validFile(path))return 0;}
        auto& item=s.add(x);item.image=path;
        if(x==0){item.text=L"按钮";item.w=96;item.h=28;}
        if(x==2||x==18){
            GUID id{};if(SUCCEEDED(CoCreateGuid(&id)))item.data=std::to_wstring((id.Data1&0x3fffffff)+1);
        }
        if(x==1||x==2)item.w=item.h;
        if(x==24)item.text=book.watermark;
        return 1;
    }
    if(k>=250&&k<=255||k==280){
        if(k==254&&!validFile(v[4].text))return 0;
        Text chart;
        if(k==255){
            chart=v[3].text;
            if(chart.empty()){
                auto table=s.table(L"");if(!table)return 0;
                for(auto& [key,cell]:table->cells)if(!cell.text.empty())chart+=number(cell.value)+L" ";
                if(chart.empty())return 0;
            }
        }
        auto& o=s.add(k==250?1:k==251?9:k==252?20:k==253?12:k==254?11:k==255?25:17);
        o.x=x;o.y=y;
        if(k==255){o.data=chart;o.text=v[5].text.empty()?v[2].text:v[5].text;o.style=v[6].integer();}
        else if(k==250){o.x-=z;o.y-=z;o.w=o.h=z*2;o.rx=w;o.ry=v[4].integer();o.style=v[5].integer();}
        else{o.w=z-x;o.h=w-y;o.rx=v[4].integer();o.ry=v[5].integer();o.image=v[4].text;}
        return 1;
    }
    switch(k){
    case 78:book.aliases=x;return 1;case 79:return book.aliases;
    case 125:s.unselect();anchor=caret;return 1;
    case 127:return book.watermarkColor;case 128:book.watermarkColor=x;return 1;
    case 129:return book.watermarkFont;case 130:book.watermarkFont=x;return 1;
    case 131:return book.horizontal;case 132:book.horizontal=x;return 1;
    case 133:return book.watermark;case 134:book.watermark=a;return 1;
    case 236:case 237:case 238:{
        auto c=s.alias(a);if(!p&&!c)return 0;
        auto& list=c?c->menu:p->menu;
        if(k==238)return int(list.size());
        if(c?c->locked:p->locked)return 0;
        if(k==236)list.push_back(b);
        else if(y>0&&y<=int(list.size()))list.erase(list.begin()+y-1);else return 0;
        return 1;
    }}
    if(!p)return 0;
    switch(k){
    case 72:return p->kind;case 73:return p->name;
    case 74:case 76:setOut(v[1],k==74?p->w:p->x);setOut(v[2],k==74?p->h:p->y);return 1;
    case 118:case 119:if(p->locked==2)return 0;p->locked=k==118?y:x;return 1;
    case 122:for(auto& o:s.items)o.selected=&o==p||(p->group&&p->group==o.group);s.page=p->page;return 1;
    case 135:return p->page;case 136:case 244:return p->text;
    case 246:case 247:return p->number;
    case 248:case 249:return p->kind==(k==248?2:18)?_wtoi(p->data.c_str()):0;
    }
    if(p->locked)return 0;
    switch(k){
    case 71:if(b.empty()||s.object(b))return 0;p->name=b;return 1;
    case 75:if(y<=0||z<=0)return 0;p->w=y;p->h=z;return 1;
    case 115:return 1;
    case 123:return input(window,L"对象文本",p->text);
    case 126:p->locked=2;return 1;
    case 137:case 245:p->text=b;return 1;
    case 256:p->style=y;return 1;
    }
    std::vector<Object*> selected;
    for(auto& o:s.items)if(o.selected&&!o.locked)selected.push_back(&o);
    int n=selected.size(),i=s.index(p->name),last=int(s.items.size())-1;
    if(k==113)return n>1;
    if(k==114)return p->group!=0;
    if(k==116&&n>1){for(auto& o:s.items)group=std::max(group,o.group);++group;for(auto o:selected)o->group=group;return 1;}
    if(k==117){int g=p->group;for(auto& o:s.items)if(o.group==g)o.group=0;return g!=0;}
    int op=k<96?k+16:k;
    bool ok=op==96?true:op==103||op==105?i<last:op==104||op==106?i>0:n>=(op>=110?3:2);
    if(k<96||!ok)return ok;
    if(k==96){p->behind=!p->behind;return 1;}
    if(k>=103&&k<=106){
        int j=k==103?last:k==104?0:k==105?i+1:i-1;
        std::swap(s.items[i],s.items[j]);return 1;
    }
    if(k>=110){
        auto axis=k==110?&Object::x:&Object::y;
        std::sort(selected.begin(),selected.end(),[axis](auto l,auto r){return l->*axis<r->*axis;});
        int start=selected.front()->*axis,end=selected.back()->*axis;
        for(int j=1;j<n-1;j++)selected[j]->*axis=start+(end-start)*double(j)/(n-1);
    }else for(auto o:selected)switch(k){
        case 97:o->y=p->y;break;case 98:o->y=p->y+p->h-o->h;break;
        case 99:o->x=p->x;break;case 100:o->x=p->x+p->w-o->w;break;
        case 101:o->x=p->x+(p->w-o->w)/2;break;case 102:o->y=p->y+(p->h-o->h)/2;break;
        case 107:o->w=p->w;break;case 108:o->h=p->h;break;case 109:o->w=p->w;o->h=p->h;break;
    }
    return 1;
}
