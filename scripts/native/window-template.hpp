#pragma once
#include "../../e-packager/thirdparty/json.hpp"
#include <fstream>
#include <filesystem>

// Standalone wizard output. Never edit an open project implicitly.
namespace yc_template {
using Json=nlohmann::json;
using namespace ycbridge;
inline Word command(Frame& f,int op){
  static thread_local std::vector<Json> pending;
  auto text=[&](int i){return wideToUtf8(wide((void*)f.raw(i)).c_str());};
  if(op!=10814){
    Json args=Json::array({op});
    for(int i=0;i<f.args[0].reserved;i++){
      if(f.args[i].tag==3)args.push_back(text(i));
      else args.push_back(int(f.raw(i)));
    }
    pending.push_back(std::move(args));
    return 1;
  }
  auto actions=std::move(pending);
  pending.clear();
  try{
    Json form=Json::parse(text(0));
    auto& controls=form.at("controls");
    int id=0;
    for(auto& c:controls)id=std::max(id,std::stoi(c.at("id").get<std::string>()));
    auto find=[&](const std::string& name){
      return std::find_if(controls.begin(),controls.end(),[&](const Json& c){return c.at("name")==name;});
    };
    for(auto& a:actions){
      int cmd=a.at(0);
      auto path=a.at(cmd==10810?1:2).get<std::string>();
      auto root=form.at("name").get<std::string>();
      if(cmd==10813){
        if(a.at(1)!=11||a.at(3)!=1||path!=root)return 0;
        form["name"]=a.at(4);
        continue;
      }
      if(path.find(root+".")!=0)return 0;
      auto key=path.substr(root.size()+1);
      if(cmd==10810){
        auto dot=key.rfind('.');
        Json* dest=&form;
        if(dot!=std::string::npos){
          auto it=find(key.substr(0,dot));if(it==controls.end())return 0;
          dest=&*it;key=key.substr(dot+1);
        }
        static const std::map<std::string,std::string> fields={
          {"左边","left"},{"顶边","top"},{"宽度","width"},{"高度","height"},{"标题","text"}};
        if(fields.count(key))(*dest)[key=="标题"&&dest==&form?"title":fields.at(key)]=a.at(2);
        else (*dest)["properties"][key]=a.at(2);
      }else{
        if(a.at(1)!=12)return 0;
        auto it=find(key);if(it==controls.end())return 0;
        if(cmd==10812)controls.erase(it);
        else {
          auto name=a.at(3).get<std::string>();
          if(name.empty()||find(name)!=controls.end()||id==INT_MAX)return 0;
          Json clone=*it;clone["id"]=std::to_string(++id);clone["name"]=name;
          controls.push_back(std::move(clone));
        }
      }
    }
    namespace fs=std::filesystem;
    auto dir=fs::current_path()/("yc-wizard-"+std::to_string(GetCurrentProcessId())+"-"+std::to_string(GetTickCount64()));
    if(!fs::create_directory(dir))return 0;
    std::ofstream window(dir/"window.efw",std::ios::binary);
    window<<form.dump(2);window.close();if(!window)return 0;
    if(f.raw(1)){
      std::ofstream project(dir/"window.epp",std::ios::binary);
      project<<"# YiCode Project File\nVersion=1\nProjectName=window\nOutputType=WindowsApp\nPlatform="
             <<(sizeof(void*)==8?"x64":"x86")<<"\nLegacyReferenceTemps=1\nFile=EFW|window.efw|1\n";
      project.close();if(!project)return 0;
    }
    return 1;
  }catch(...){return 0;}
}
}
