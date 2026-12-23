#pragma once
#include "window-template.hpp"
#include <sstream>
#include <set>

namespace yc_template {
using Actions=std::vector<Json>;
inline std::string hexBytes(const Bytes& bytes){
  static constexpr char digits[]="0123456789abcdef";
  std::string s;
  s.reserve(bytes.size()*2);
  for(auto b:bytes){s+=digits[b>>4];s+=digits[b&15];}
  return s;
}
inline std::string unhex(const std::string& s){
  auto digit=[](unsigned char c)->int{
    if(c>='0'&&c<='9')return c-'0';
    if(c>='a'&&c<='f')return c-'a'+10;
    throw "invalid resource";
  };
  std::string out;
  for(size_t i=0;i<s.size();i+=2)out+=char(digit(s.at(i))*16+digit(s.at(i+1)));
  return out;
}
inline void replaceText(std::string& s,const std::string& from,const std::string& to){
  if(from.empty())return;
  size_t pos=0;
  while((pos=s.find(from,pos))!=s.npos){s.replace(pos,from.size(),to);pos+=to.size();}
}
inline std::string scalar(const Json& v){
  if(v.is_string())return v.get<std::string>();
  if(v.is_boolean())return v.get<bool>()?"真":"假";
  return v.dump();
}
inline std::string literal(const Json& v){
  if(!v.is_string())return scalar(v);
  auto s=scalar(v);
  replaceText(s,"“","\x01");
  replaceText(s,"”","” + #右引号 + “");
  replaceText(s,"\x01","” + #左引号 + “");
  replaceText(s,"\r\n","” + #换行符 + “");
  replaceText(s,"\r","” + 字符 (13) + “");
  replaceText(s,"\n","” + 字符 (10) + “");
  return "“"+s+"”";
}
struct Blueprint {
  std::map<std::string,Json> vars;
  std::set<std::string> remove;
  std::map<std::string,std::set<std::string>> sections;
  static std::string operatorArg(const std::string& line,const std::string& token){
    auto pos=line.find(token+"(");
    if(pos==line.npos)return "";
    pos+=token.size()+1;
    auto end=line.find(")",pos);
    if(end==line.npos)return "";
    return line.substr(pos,end-pos);
  }
  bool matches(const std::string& cond){
    if(!cond.empty()&&cond.front()=='!')return !matches(cond.substr(1));
    auto pos=cond.find('=');
    auto it=vars.find(cond.substr(0,pos));
    return it!=vars.end()&&(pos==cond.npos||scalar(it->second)==cond.substr(pos+1));
  }
  static int category(const std::string& line){
    static const std::vector<std::string> names={"","程序集","子程序","全局变量","程序集变量","局部变量","参数","数据类型","成员","DLL命令","","","","常量"};
    for(int i=1;i<=13;++i)if(!names[i].empty()&&line.find("."+names[i]+" ")==0)return i;
    return 0;
  }
  std::string source(const std::string& input,const Actions& actions){
    std::istringstream stream(input);
    std::string line,out,module,method;
    bool skip=false;
    struct Branch{bool parent,taken;};
    std::vector<Branch> stack;
    bool active=true;
    while(std::getline(stream,line)){
      if(!line.empty()&&line.back()=='\r')line.pop_back();
      int cat=category(line);
      if(cat){
        if(cat==1||cat==2||cat==7||cat==9||cat==13||cat==3)skip=false;
        if(skip)continue;
        auto start=line.find(' ')+1;
        auto key=line.substr(start,line.find(',',start)-start);
        if(cat==1)module=key;
        if(cat==2)method=key;
        bool omit=false;
        for(auto& a:actions){
          int op=a.at(0);
          if((op!=10912&&op!=10913)||a.at(1)!=cat)continue;
          if(a.at(2)!=key&&a.at(2)!=module+"."+key)continue;
          if(op==10912){omit=true;break;}
          if(a.at(3)==1){
            auto name=scalar(a.at(4));line.replace(start,key.size(),name);key=name;
            if(cat==1)module=name;
            if(cat==2)method=name;
          }else if(a.at(3)==2){
            auto marker=line.find("$(");
            if(marker!=line.npos)line.replace(marker,line.find(')',marker)-marker+1,scalar(a.at(4)));
          }else if(a.at(3)==3&&cat==13){
            const auto end=start+key.size();
            auto next=line.find(',',end+1);
            line.replace(end,next-end,", "+literal(a.at(4)));
          }
        }
        auto cond=operatorArg(line,"$如果");
        if(!cond.empty()&&!matches(cond))omit=true;
        for(auto& label:remove)if(line.find("$("+label+")")!=line.npos)omit=true;
        if(omit){
          if(cat==1)return {};
          skip=cat==2||cat==7||cat==9;
          continue;
        }
      }
      if(skip)continue;
      auto first=line.find_first_not_of(" \t");
      if(first!=line.npos&&line[first]=='\''){
        if(line.find("$如果(")!=line.npos){
          bool yes=matches(operatorArg(line,"$如果"));
          stack.push_back({active,yes});active=active&&yes;continue;
        }
        if(!stack.empty()&&line.find("$否则")!=line.npos){
          auto& b=stack.back();auto cond=operatorArg(line,"$否则");
          bool yes=!b.taken&&(cond.empty()||matches(cond));active=b.parent&&yes;b.taken|=yes;continue;
        }
        if(!stack.empty()&&line.find("$结束")!=line.npos){
          active=stack.back().parent;stack.pop_back();continue;
        }
      }
      if(!active)continue;
      auto section=sections.find(module+"."+method);
      if(section!=sections.end()&&section->second.count(operatorArg(line,"$")))continue;
      for(auto& entry:vars){
        const auto token="$("+entry.first+")";
        replaceText(line,"“"+token+"”",literal(entry.second));
        replaceText(line,token,scalar(entry.second));
      }
      out+=line+"\r\n";
    }
    return out;
  }
  bool form(Json& root,const Actions& actions){
    auto& controls=root.at("controls");
    int next=0;
    for(auto& c:controls)next=std::max(next,std::stoi(c.at("id").get<std::string>()));
    for(auto& a:actions){
      int op=a.at(0);
      if(op>10913)continue;
      std::string prefix=scalar(root.at("name"));
      auto path=scalar(a.at(op==10910?1:2));
      if(path==prefix&&op!=10910&&a.at(1)==11){
        if(op==10912)return false;
        if(op==10913&&a.at(3)==1)root["name"]=a.at(4);
        continue;
      }
      if(path.find(prefix+".")!=0)continue;
      auto field=path.substr(prefix.size()+1);
      auto dot=field.find('.');
      auto name=field.substr(0,dot);
      auto it=std::find_if(controls.begin(),controls.end(),[&](auto& c){return c.at("name")==name;});
      if(op==10910){
        Json* dest=&root;
        if(dot!=field.npos){
          if(it==controls.end())continue;
          dest=&*it;field=field.substr(dot+1);
        }
        static const std::map<std::string,std::string> fields={
          {"左边","left"},{"顶边","top"},{"宽度","width"},{"高度","height"},{"标题","text"},{"可视","visible"}};
        if(fields.count(field))(*dest)[field=="标题"&&dest==&root?"title":fields.at(field)]=a.at(2);
        else (*dest)["properties"][field]=a.at(2);
      }else if(a.at(1)==12&&it!=controls.end()){
        if(op==10912)controls.erase(it);
        else if(op==10911){
          if(next==INT_MAX)throw "component id overflow";
          Json copy=*it;copy["id"]=std::to_string(++next);copy["name"]=a.at(3);
          controls.push_back(std::move(copy));
        }else if(op==10913&&a.at(3)==1)(*it)["name"]=a.at(4);
      }
    }
    return true;
  }
  void write(Json files,const Actions& actions){
    for(auto& a:actions){
      switch(a.at(0).get<int>()){
        case 10915:vars[scalar(a.at(1))]=a.at(2);break;
        case 10916:vars.erase(scalar(a.at(1)));break;
        case 10918:remove.insert(scalar(a.at(1)));break;
        case 10919:sections[scalar(a.at(1))].insert(scalar(a.at(2)));break;
        case 10913:if(a.at(1)==13&&a.at(3)==3&&a.at(4).is_object()){
          auto name="资源_"+scalar(a.at(2))+".bin";
          if(files.contains(name))files[name]=a.at(4).at("hex");
        }break;
      }
    }
    namespace fs=std::filesystem;
    std::map<std::string,std::string> output;
    std::string project,manifest;
    for(auto it=files.begin();it!=files.end();++it){
      auto file=it.key();
      if(file.empty()||file=="."||file==".."||file.find_first_of("/\\:")!=file.npos||file.find('\0')!=file.npos)
        throw "invalid filename";
      auto ext=fs::u8path(file).extension();
      auto content=it.value().get<std::string>();
      if(ext==".epp"){project=file;manifest=content;continue;}
      if(ext==".efw"){
        Json data=Json::parse(content);
        if(!form(data,actions))continue;
        content=data.dump(2);
      }else if(ext==".bin")content=unhex(content);
      else if(ext!=".erc"){
        content=source(content,actions);
        if(content.empty())continue;
      }
      output.emplace(file,std::move(content));
    }
    if(project.empty())throw "missing manifest";
    std::istringstream lines(manifest);
    std::string line;
    while(std::getline(lines,line)){
      if(line.find("File=")==0){
        auto p=line.find('|')+1;
        if(!output.count(line.substr(p,line.find('|',p)-p)))continue;
      }
      if(line=="Platform=x64"&&sizeof(void*)==4)line="Platform=x86";
      output[project]+=line+"\n";
    }
    auto dir=fs::current_path()/("yc-wizard-"+std::to_string(GetCurrentProcessId())+"-"+std::to_string(GetTickCount64()));
    if(!fs::create_directory(dir))throw "directory exists";
    for(auto& file:output){
      std::ofstream stream(dir/fs::u8path(file.first),std::ios::binary);
      stream.write(file.second.data(),file.second.size());stream.close();
      if(!stream)throw "write failed";
    }
  }
};
inline Word projectCommand(Frame& f,int op){
  static thread_local Actions actions;
  if(op==10917){actions.clear();return 1;}
  if(op==10914){
    Actions current;current.swap(actions);
    try{
      Blueprint{}.write(Json::parse(wideToUtf8(wide((void*)f.raw(0)).c_str())),current);
      return f.text(L"");
    }catch(...){return f.text(L"无法生成向导工程，请检查模板、输出目录和文件权限");}
  }
  Json a=Json::array({op});
  for(int i=0;i<f.args[0].reserved;++i){
    switch(f.args[i].tag){
      case 2:a.push_back(bool(f.raw(i)));break;
      case 3:a.push_back(wideToUtf8(wide((void*)f.raw(i)).c_str()));break;
      case 4:a.push_back(Json{{"hex",hexBytes(bytes(f.raw(i)))}});break;
      case 6:a.push_back(f.number<long long>(f.raw(i)));break;
      case 7:a.push_back(f.number<double>(f.raw(i)));break;
      default:a.push_back(int(f.raw(i)));break;
    }
  }
  actions.push_back(std::move(a));
  return 1;
}
}
