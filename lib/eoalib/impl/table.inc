static bool resizeTable(Object& o,bool row,bool add,bool after){
    int& count=row?o.rows:o.cols;
    int at=(row?o.r:o.c)+int(add&&after);
    if(add?(count>=10000||(count+1)*(row?o.cols:o.rows)>100000):count<=1)return false;
    int delta=add?1:-1;
    std::map<Key,Cell> cells;
    for(auto& kv:o.cells){
        Key key=kv.first;auto& cell=kv.second;
        int& i=row?key.first:key.second;int& span=row?cell.rows:cell.cols;
        if(!add&&i==at){if(span==1)continue;--span;}
        else if(i>=at)i+=delta;else if(i+span>at)span+=delta;
        cells[key]=std::move(cell);
    }
    auto& sizes=row?o.heights:o.widths;std::map<int,int> next;
    for(auto [i,h]:sizes)if(add||i!=at)next[i>=at?i+delta:i]=h;
    sizes.swap(next);o.cells.swap(cells);count+=delta;
    o.r=std::min(o.r,o.rows);o.c=std::min(o.c,o.cols);return true;
}
Value State::tables(int k,const Args& v){
    auto& s=book.sheet();auto& a=v[0].text;auto& b=v[1].text;auto& d=v[3].text;
    int x=v[0].integer(),y=v[1].integer(),z=v[2].integer();
    if(k==175){candidates.push_back(a);return 1;}
    if(k==176){candidates.clear();for(auto& o:s.items)for(auto& kv:o.cells)kv.second.name.clear();return 1;}
    if(k==144||k>=177&&k<=183||k==185||k>=189&&k<=196||k==198||k==200||k==201||k==240){
        Object* owner=nullptr;Key key;auto c=s.alias(a,&owner,&key);if(!c)return 0;
        switch(k){
        case 144:return owner->name;
        case 177:return key.first;case 178:return key.second;
        case 179:return c->bg;case 180:return c->value;case 181:return c->text;
        case 182:return c->note;case 183:return c->vertical;case 185:return c->choices;
        case 200:return c->type;case 240:c->locked=y;return 1;
        }
        if(owner->locked||c->locked)return 0;
        switch(k){
        case 189:c->font=y;break;case 190:c->bg=y;break;
        case 191:c->value=v[1].number;c->text=number(c->value);break;
        case 192:c->text=b;c->value=_wtof(b.c_str());break;
        case 193:c->note=b;break;case 194:c->fg=y;break;
        case 195:if(!validFile(b))return 0;c->image=b;break;
        case 196:c->vertical=y;break;case 198:c->choices=b;break;case 201:c->type=y;break;
        }return 1;
    }
    auto t=s.table(a);if(!t)return 0;
    auto& o=*t;int r=o.r,col=o.c;
    switch(k){
    case 139:return o.selected;case 140:return o.rows;case 141:return o.cols;case 142:return o.style;
    case 160:case 172:return o.rows>1&&!o.locked;
    case 161:case 173:return o.cols>1&&!o.locked;
    case 162:case 164:case 165:return !o.locked&&o.rows<10000&&(o.rows+1)*o.cols<=100000;
    case 163:case 166:case 167:return !o.locked&&o.cols<10000&&(o.cols+1)*o.rows<=100000;
    case 168:return !o.locked&&col+o.current().cols<=o.cols;
    case 169:return !o.locked&&r+o.current().rows<=o.rows;
    case 170:return !o.locked&&(o.current().rows>1||o.current().cols>1);
    case 171:return !o.locked&&(r<o.rows||col<o.cols);
    case 184:return o.selected?o.current().rows*o.current().cols:0;
    case 278:return !o.locked&&o.selected;
    case 186:case 239:case 241:case 283:case 284:{
        if(!o.valid(y,z))return 0;
        auto& c=o.cells[{y,z}];
        if(k==186)return c.name;if(k==239)return c.text;
        if(k==241){s.unselect();o.selected=1;o.r=y;o.c=z;s.page=o.page;return 1;}
        if(o.locked||c.locked)return 0;
        if(k==283){if(!d.empty()&&s.alias(d)&&s.alias(d)!=&c)return 0;c.name=d;}
        else{c.text=d;c.value=_wtof(d.c_str());}
        return 1;
    }}
    if(o.locked)return 0;
    auto& c=o.current();
    switch(k){
    case 143:o.style=y;return 1;
    case 145:case 146:case 149:case 150:case 153:case 154:
        return resizeTable(o,k%2==1,k>=149,k<153||x!=1);
    case 155:o.heights.clear();return 1;case 156:o.widths.clear();return 1;
    case 157:{
        std::vector<int> order;for(int i=1;i<=o.rows;i++)order.push_back(i);
        std::stable_sort(order.begin(),order.end(),[&](int l,int h){return o.cells[{l,col}].text<o.cells[{h,col}].text;});
        std::vector<int> dest(o.rows+1);for(int i=0;i<o.rows;i++)dest[order[i]]=i+1;
        std::map<Key,Cell> sorted;for(auto& [key,cell]:o.cells)sorted[{dest[key.first],key.second}]=std::move(cell);
        o.cells.swap(sorted);return 1;
    }
    case 174:{Text style=number(o.style);if(!input(window,L"表格外观",style))return 0;o.style=_wtoi(style.c_str());return 1;}
    case 199:c.locked=x;return 1;
    case 202:case 203:if(y<1||y>(k==202?o.rows:o.cols)||z<=0)return 0;(k==202?o.heights:o.widths)[y]=z;return 1;
    }
    if(c.locked)return 0;
    switch(k){
    case 147:case 148:case 188:c.style=k==147?1:k==148?-1:x;return 1;
    case 151:case 152:case 159:
        if(k!=152&&col+c.cols<=o.cols)++c.cols;
        else if(k!=151&&r+c.rows<=o.rows)++c.rows;else return 0;return 1;
    case 158:c.cols=c.rows=1;return 1;
    case 187:return input(window,L"批注",c.note);
    case 197:c.align=x;return 1;
    case 235:{
        Text formula;if(!input(window,L"公式（数字或别名 + - * / 数字或别名）",formula))return 0;
        auto i=formula.find_first_of(L"+-*/",1);if(i==Text::npos)return 0;
        auto val=[&](Text a){auto p=s.alias(a);return p?p->value:std::stod(a);};
        double l=val(formula.substr(0,i)),h=val(formula.substr(i+1));wchar_t op=formula[i];
        if(op=='/'&&!h)return 0;
        c.value=op=='+'?l+h:op=='-'?l-h:op=='*'?l*h:l/h;c.text=number(c.value);return 1;
    }
    case 257:case 258:{
        double step=1;
        if(r>1){
            auto prev=o.cells.find({r-1,col});
            if(prev!=o.cells.end()){
                if(x==3&&prev->second.value!=0)step=c.value/prev->second.value;
                else if(x==2||x==0)step=c.value-prev->second.value;
            }
        }
        for(int i=k==257?r:1;i<=o.rows;i++)for(int j=k==257?col:1;j<=(k==257?col:o.cols);j++){
            auto& dst=o.cells[{i,j}];if(dst.locked||&dst==&c)continue;
            if(k==258||x==1||x==0&&c.value==0){dst.value=c.value;dst.text=c.text;}
            else{dst.value=x==3?c.value*std::pow(step,i-r):c.value+step*(i-r);dst.text=number(dst.value);}
        }return 1;
    }
    }return 0;
}
