#pragma once
// Offline inspection for build outputs. Never map the input as executable,
// load a DLL, resolve a procedure address, or follow external references.
namespace yc_pe_names {
struct Reader {
    const Bytes& data;
    size_t table=0,count=0,headers=0;
    static constexpr size_t none=SIZE_MAX;
    bool has(size_t pos,size_t n)const{return pos<=data.size()&&n<=data.size()-pos;}
    template<class T>T read(size_t pos)const{
        T value{};
        if(has(pos,sizeof(value)))memcpy(&value,data.data()+pos,sizeof(value));
        return value;
    }
    size_t position(DWORD rva,size_t length)const{
        if(!rva)return none;
        if(rva<headers&&length<=headers-rva&&has(rva,length))return size_t(rva);
        for(size_t i=0;i<count;++i){
            auto section=read<IMAGE_SECTION_HEADER>(table+i*sizeof(IMAGE_SECTION_HEADER));
            if(rva<section.VirtualAddress)continue;
            size_t offset=rva-section.VirtualAddress;
            if(offset>=section.SizeOfRawData||length>section.SizeOfRawData-offset)continue;
            size_t p=section.PointerToRawData;
            if(!has(p,section.SizeOfRawData))return none;
            return p+offset;
        }
        return none;
    }
    bool append(Text& names,DWORD rva)const{
        auto pos=position(rva,1);
        if(pos==none||names.size()>4*1024*1024)return false;
        size_t end=pos;
        while(end<data.size()&&data[end]){
            if(data[end]<' '||data[end]>126||end-pos>=4096)return false;
            ++end;
        }
        if(end==pos||end==data.size()||position(rva,end-pos+1)!=pos)return false;
        if(!names.empty())names+=L'\n';
        names.append(data.begin()+pos,data.begin()+end);
        return true;
    }
    Text names(bool exports){
        Text result;
        auto mz=read<IMAGE_DOS_HEADER>(0);
        if(mz.e_magic!=IMAGE_DOS_SIGNATURE||mz.e_lfanew<0)return {};
        size_t pe=mz.e_lfanew;
        if(read<DWORD>(pe)!=IMAGE_NT_SIGNATURE)return {};
        auto file=read<IMAGE_FILE_HEADER>(pe+4);
        if(!file.NumberOfSections||file.NumberOfSections>96)return {};
        size_t opt=pe+4+sizeof(file);
        table=opt+file.SizeOfOptionalHeader;
        count=file.NumberOfSections;
        if(!has(table,count*sizeof(IMAGE_SECTION_HEADER)))return {};
        auto magic=read<WORD>(opt);
        if(magic!=IMAGE_NT_OPTIONAL_HDR32_MAGIC&&magic!=IMAGE_NT_OPTIONAL_HDR64_MAGIC)return {};
        size_t start=magic==IMAGE_NT_OPTIONAL_HDR32_MAGIC?offsetof(IMAGE_OPTIONAL_HEADER32,DataDirectory):offsetof(IMAGE_OPTIONAL_HEADER64,DataDirectory);
        size_t index=exports?IMAGE_DIRECTORY_ENTRY_EXPORT:IMAGE_DIRECTORY_ENTRY_IMPORT;
        if(start+(index+1)*sizeof(IMAGE_DATA_DIRECTORY)>file.SizeOfOptionalHeader||read<DWORD>(opt+start-4)<=index)return {};
        headers=read<DWORD>(opt+offsetof(IMAGE_OPTIONAL_HEADER32,SizeOfHeaders));
        auto dir=read<IMAGE_DATA_DIRECTORY>(opt+start+index*sizeof(IMAGE_DATA_DIRECTORY));
        auto pos=position(dir.VirtualAddress,dir.Size);
        if(pos==none)return {};
        if(exports){
            if(dir.Size<sizeof(IMAGE_EXPORT_DIRECTORY))return {};
            auto info=read<IMAGE_EXPORT_DIRECTORY>(pos);
            if(!info.NumberOfNames||info.NumberOfNames>65536)return {};
            auto list=position(info.AddressOfNames,info.NumberOfNames*4);
            if(list==none)return {};
            for(size_t i=0;i<info.NumberOfNames;++i)
                if(!append(result,read<DWORD>(list+i*4)))return {};
        }else{
            if(dir.Size/sizeof(IMAGE_IMPORT_DESCRIPTOR)>65536)return {};
            for(size_t i=0;i<dir.Size/sizeof(IMAGE_IMPORT_DESCRIPTOR);++i){
                auto entry=read<IMAGE_IMPORT_DESCRIPTOR>(pos+i*sizeof(IMAGE_IMPORT_DESCRIPTOR));
                if(!entry.Name)return result;
                if(!append(result,entry.Name))return {};
            }
        }
        return result;
    }
};
}
