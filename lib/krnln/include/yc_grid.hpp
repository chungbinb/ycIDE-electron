#pragma once
#include <array>
#include <stdexcept>
#include <cstdio>
#include <limits>

// SDK coordinates are one-based. All ranges are validated before mutations.
namespace yc_automation {
struct Grid {
  struct Cell {
    // type, foreground, background, face placeholder, size, font flags,
    // padding, input format, alignment, password, read-only
    std::array<int,11> style{1,0,-16777216,0,40,0,9,1,1,0,0};
    std::wstring face=L"宋体", text;
    Bytes data;
    int borders=0, group=0;
  };
  struct State {
    std::vector<int> heights,widths;
    std::vector<Cell> cells;
    Cell defaults;
    PrintSettings settings;
    std::vector<HWND> views;
    bool readOnly=false;
    std::wstring database;
    std::vector<std::wstring> names;
    int row=1, heads=0, frozen=0, group=0;
    int rows()const{return int(heights.size());}
    int cols()const{return int(widths.size());}
    static bool valid(int h,int w){return h>0&&w>0&&h<=1000000/w;}
    bool has(int r,int c,int h=1,int w=1)const{
      return r>0&&c>0&&h>0&&w>0&&r-1<=rows()-h&&c-1<=cols()-w;
    }
    Cell& cell(int r,int c){return cells[(r-1)*cols()+c-1];}
    bool reset(int h,int w){
      if(!valid(h,w))return false;
      heights.assign(h,60);widths.assign(w,200);cells.assign(h*w,defaults);
      row=1;heads=frozen=group=0;return true;
    }
    bool change(bool vertical,int pos,int count,bool insert){
      int n=vertical?rows():cols();
      if(pos<1||pos>n+int(insert)||count<=0||count>1000000||(!insert&&count>n-pos+1))return false;
      int delta=insert?count:-count;
      int h=rows()+(vertical?delta:0),w=cols()+(vertical?0:delta);
      if(!valid(h,w))return false;
      std::vector<Cell> out(h*w,defaults);
      int cursor=row;
      auto& sizes=vertical?heights:widths;
      if(insert)sizes.insert(sizes.begin()+pos-1,count,vertical?60:200);
      else sizes.erase(sizes.begin()+pos-1,sizes.begin()+pos-1+count);
      int oldCols=vertical?w:n;
      for(int r=0;r<h;r++)for(int c=0;c<w;c++){
        int at=vertical?r:c;
        if(insert&&at>=pos-1&&at<pos-1+count)continue;
        int offset=at>=pos-1?-delta:0;
        out[r*w+c]=std::move(cells[(r+(vertical?offset:0))*oldCols+c+(vertical?0:offset)]);
      }
      cells.swap(out);
      if(vertical&&cursor>=pos)row=std::clamp(insert?cursor+count:(std::max)(pos,cursor-count),1,h);
      if(heads>h)heads=h;
      if(frozen>w)frozen=w;
      return true;
    }
    void split(int id){if(id)for(auto& item:cells)if(item.group==id)item.group=0;}
    bool paste(State& other,int r,int c,bool grow){
      if(r<1||c<1||r>1000000||c>1000000||!other.rows()||!other.cols())return false;
      int h=(std::max)(rows(),r-1+other.rows()),w=(std::max)(cols(),c-1+other.cols());
      if(!valid(h,w)||(!grow&&(h>rows()||w>cols())))return false;
      if(!rows())reset(h,w);
      if(h>rows())change(true,rows()+1,h-rows(),true);
      if(w>cols())change(false,cols()+1,w-cols(),true);
      std::map<int,int> groups;
      for(int i=1;i<=other.rows();i++)for(int j=1;j<=other.cols();j++){
        auto& to=cell(r+i-1,c+j-1);to=other.cell(i,j);
        if(to.group){
          auto& id=groups[to.group];if(!id)id=++group;to.group=id;
        }
      }
      return true;
    }
    // Private versioned format. Never store process pointers or raw objects.
    Bytes encode(int r,int c,int h,int w){
      if(!has(r,c,h,w))return {};
      Bytes b;
      auto put=[&](const void* data,size_t len){
        if(len>128*1024*1024-b.size())throw std::length_error("grid data");
        auto p=static_cast<const unsigned char*>(data);
        if(len)b.insert(b.end(),p,p+len);
      };
      auto word=[&](int v){put(&v,4);};
      auto string=[&](const std::wstring& s){word(int(s.size()));put(s.data(),2*s.size());};
      word(0x31474359);word(h);word(w);word(heads);word(frozen);
      for(int i=0;i<h;i++)word(heights[r+i-1]);
      for(int j=0;j<w;j++)word(widths[c+j-1]);
      for(int i=0;i<h;i++)for(int j=0;j<w;j++){
        auto& x=cell(r+i,c+j);
        for(int v:x.style)word(v);
        word(x.borders);word(x.group);string(x.face);string(x.text);
        word(int(x.data.size()));put(x.data.data(),x.data.size());
      }
      return b;
    }
    bool decode(const Bytes& b){
      size_t pos=0;
      auto read=[&](void* dst,size_t len){
        if(len>b.size()-pos)throw std::out_of_range("grid data");
        if(len)memcpy(dst,b.data()+pos,len);
        pos+=len;
      };
      auto word=[&](){int v;read(&v,4);return v;};
      auto size=[&](size_t unit){
        int n=word();if(n<0||size_t(n)>(b.size()-pos)/unit)throw std::out_of_range("grid size");
        return size_t(n);
      };
      auto string=[&](std::wstring& s){s.resize(size(2));read(s.data(),s.size()*2);};
      if(word()!=0x31474359)return false;
      int h=word(),w=word();
      if(!valid(h,w)||size_t(h*w)>b.size()/64||!reset(h,w))return false;
      heads=word();frozen=word();
      for(int& v:heights)v=word();
      for(int& v:widths)v=word();
      for(auto& x:cells){
        for(int& v:x.style)v=word();
        x.borders=word();x.group=word();
        if(x.group<0||x.group>1000000000)return false;
        group=(std::max)(group,x.group);string(x.face);string(x.text);
        x.data.resize(size(1));read(x.data.data(),x.data.size());
      }
      return pos==b.size();
    }
  };
  std::shared_ptr<State> state=std::make_shared<State>();
  std::wstring provider,password;
  std::wstring connectionText,querySQL;
  // Populate a snapshot first so a failed query cannot leave a half-filled view.
  bool loadExternal(){
    if(connectionText.empty()||querySQL.empty())return false;
    Database db;
    if(!db.call(539,{connectionText.c_str(),true}).truth())return false;
    int id=db.call(545,{querySQL.c_str()}).integer();
    if(!id)return false;
    auto& rs=db.state->records.at(id);
    auto fields=rs.invoke(L"Fields",DISPATCH_PROPERTYGET,{});
    int count=fields.invoke(L"Count",DISPATCH_PROPERTYGET,{}).integer();
    if(!State::valid(1,count))return false;
    std::vector<std::wstring> values;
    for(int i=0;i<count;i++){
      auto field=fields.invoke(L"Item",DISPATCH_PROPERTYGET,{{},i});
      values.push_back(field.invoke(L"Name",DISPATCH_PROPERTYGET,{}).text());
    }
    int rows=1;
    while(!db.call(549,{id}).truth()){
      if(!State::valid(++rows,count))return false;
      for(int i=1;i<=count;i++)values.push_back(db.call(554,{id,i}).text());
      if(!db.call(553,{id}).truth())return false;
    }
    state->reset(rows,count);
    state->heads=1;
    for(size_t i=0;i<values.size();i++)state->cells[i].text=std::move(values[i]);
    for(auto h:state->views)InvalidateRect(h,nullptr,TRUE);
    return true;
  }
  Grid(){state->reset(1,1);}
  bool apply(const PrintSettings& settings){
    if(!settings.valid())return false;
    state->settings=settings;return true;
  }
  bool append(const Grid& source,int first=1,int count=-1){
    auto& from=*source.state;
    if(first<1||first>from.rows())return false;
    if(count==-1)count=from.rows()-first+1;
    if(!from.has(first,1,count,from.cols()))return false;
    State block;
    if(!block.decode(from.encode(first,1,count,from.cols())))return false;
    return state->paste(block,state->rows()+1,1,true);
  }
  static bool file(const std::wstring& path,Bytes& b,bool write){
    if(write&&b.empty())return false;
    std::unique_ptr<FILE,decltype(&fclose)> f(_wfopen(path.c_str(),write?L"wb":L"rb"),&fclose);
    if(!f)return false;
    if(write)return fwrite(b.data(),1,b.size(),f.get())==b.size()&&fflush(f.get())==0;
    if(fseek(f.get(),0,SEEK_END))return false;
    long n=ftell(f.get());
    if(n<20||n>128*1024*1024)return false;
    rewind(f.get());b.resize(n);
    return fread(b.data(),1,b.size(),f.get())==b.size();
  }
  Value call(int op,const std::vector<Value>& args) try {
    auto has=[&](size_t i){return i<args.size()&&args[i].v.vt!=VT_EMPTY;};
    auto num=[&](size_t i,int fallback=1){return has(i)?args[i].integer():fallback;};
    auto text=[&](size_t i){return has(i)?args[i].text():std::wstring();};
    auto& s=*state;
    int r=num(0),c=num(1),h=num(2),w=num(3);
    switch(op){
      case 518:case 519:{
        auto views=s.views;
        for(HWND view:views)if(IsWindow(view)){
          if(op==518)InvalidateRect(view,nullptr,TRUE);
          else SendMessageW(view,RegisterWindowMessageW(L"yc.grid.commit"),0,0);
          UpdateWindow(view);
        }
        return {};
      }
      case 520:return s.settings.setup();
      case 523:return s.settings.dimension(true);
      case 524:return s.settings.dimension(false);
      case 456:s.row=1;return {};
      case 457:s.row=s.rows();return {};
      case 458:s.row=int(std::clamp<long long>(static_cast<long long>(s.row)+r,1,s.rows()));return {};
      case 459:s.row=std::clamp(r,1,s.rows());return {};
      case 460:return s.row;
      case 461:return s.heads;
      case 462:s.heads=std::clamp(num(0,-1),-1,s.rows());return {};
      case 463:return s.frozen;
      case 464:s.frozen=std::clamp(num(0,-1),-1,s.cols());return {};
      case 465:case 467:{
        auto& dims=op==465?s.heights:s.widths;
        return r>0&&size_t(r)<=dims.size()?dims[r-1]:0;
      }
      case 466:case 468:{
        auto& dims=op==466?s.heights:s.widths;
        if(r>0&&c>0&&static_cast<long long>(r)+c-1<=int(dims.size()))
          std::fill_n(dims.begin()+(r-1),c,h);
        return {};
      }
      case 500:{
        Cell x;
        for(int i=0;i<9;i++){
          if(i==3){if(has(i))x.face=text(i);continue;}
          int index=i==7?8:i==8?7:i;
          x.style[index]=num(i,x.style[index]);
        }
        x.borders=num(9,0)?15:0;s.defaults=x;return {};
      }
      case 501:return s.reset(r,c);
      case 502:return s.rows();
      case 503:return s.cols();
      case 504:return s.change(true,r,c,true);
      case 505:return s.change(true,s.rows()+1,r,true);
      case 506:return s.change(true,r,c,false);
      case 507:return s.change(false,r,c,true);
      case 508:return s.change(false,r,c,false);
      case 510:case 512:case 514:case 516:{
        auto bytes=op<514?s.encode(1,1,s.rows(),s.cols()):s.encode(r,c,h,w);
        if(op==512||op==516)return file(text(op==512?0:4),bytes,true);
        return bytes;
      }
      case 511:case 513:case 515:case 517:{
        size_t index=op<515?0:2;
        if(!has(index))return false;
        Bytes bytes;
        if(op==513||op==517){if(!file(text(index),bytes,false))return false;}
        else bytes=args[index].bytes();
        State other;
        if(!other.decode(bytes))return false;
        if(op>=515)return s.paste(other,r,c,num(3)!=0);
        other.views=std::move(s.views);other.settings=s.settings;
        s=std::move(other);return true;
      }
    }
    if(!s.has(r,c))return {};
    auto& first=s.cell(r,c);
    switch(op){
      case 489:return first.text.c_str();
      case 490:first.text=text(2);return {};
      case 491:return first.data;
      case 492:if(has(2))first.data=args[2].bytes();return {};
      case 494:s.split(first.group);return {};
      case 495:{
        int y=r+(h==4)-(h==2),x=c+(h==3)-(h==1);
        return h>=1&&h<=4&&first.group&&s.has(y,x)&&first.group==s.cell(y,x).group;
      }
      case 498:return (first.borders&h)==h;
    }
    int field=op>=575?10:(op-469)/2;
    if((op>=469&&op<=488||op==575)&&op%2){
      if(field==3)return first.face.c_str();
      return first.style[field];
    }
    if(!s.has(r,c,h,w))return {};
    int group=op==493?++s.group:0;
    Cell defaults;
    for(int i=0;i<h;i++)for(int j=0;j<w;j++){
      auto& item=s.cell(r+i,c+j);
      if(op==493)item.group=group;
      else if(op==496||op==497){
        int mask=num(4,15);
        int bits=(j==0?mask&1:0)|(i==0?mask&2:0)|(j==w-1?mask&4:0)|(i==h-1?mask&8:0)|(mask&~63);
        if(mask&16)bits|=(i>0?2:0)|(i<h-1?8:0);
        if(mask&32)bits|=(j>0?1:0)|(j<w-1?4:0);
        if(op==496)item.borders|=bits;else item.borders&=~bits;
      }else if(op==499){item.text.clear();item.data.clear();item.style[0]=1;}
      else if(op==476)item.face=has(4)?text(4):defaults.face;
      else if((op>=470&&op<=488)||op==576)item.style[field]=num(4,defaults.style[field]);
    }
    return {};
  }catch(const std::exception&){return false;}
};
}
