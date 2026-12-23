using System;
using System.Collections.Generic;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using T = System.Runtime.InteropServices.ComTypes;

class ComCatalog {
    [DllImport("oleaut32.dll", CharSet=CharSet.Unicode, PreserveSig=false)]
    static extern void LoadTypeLibEx(string file, int mode, out T.ITypeLib library);

    static string Name(T.ITypeInfo info) {
        string name, doc, help; int context;
        info.GetDocumentation(-1, out name, out doc, out context, out help);
        return name;
    }

    static object Describe(T.ITypeInfo info, T.TYPEDESC d) {
        var vt = (VarEnum)d.vt;
        if (vt == VarEnum.VT_PTR || vt == VarEnum.VT_SAFEARRAY)
            return new { type=vt.ToString(), element=Describe(info,(T.TYPEDESC)Marshal.PtrToStructure(d.lpValue,typeof(T.TYPEDESC))) };
        if (vt == VarEnum.VT_USERDEFINED) {
            T.ITypeInfo target;
            info.GetRefTypeInfo((int)d.lpValue, out target);
            return new { type=vt.ToString(), name=Name(target) };
        }
        return new { type=vt.ToString() };
    }

    static object Read(T.ITypeInfo info, int index) {
        IntPtr ptr; info.GetTypeAttr(out ptr);
        try {
            var t=(T.TYPEATTR)Marshal.PtrToStructure(ptr,typeof(T.TYPEATTR));
            var members=new List<object>();
            var interfaces=new List<object>();
            var constants=new List<object>();
            if (t.typekind==T.TYPEKIND.TKIND_COCLASS)
                for(int i=0;i<t.cImplTypes;i++){
                    int id; T.IMPLTYPEFLAGS flags; T.ITypeInfo target;
                    info.GetRefTypeOfImplType(i,out id);
                    info.GetImplTypeFlags(i,out flags);
                    info.GetRefTypeInfo(id,out target);
                    interfaces.Add(new { name=Name(target), flags=(int)flags });
                }
            for(int i=0;i<t.cFuncs;i++) {
                IntPtr fp; info.GetFuncDesc(i,out fp);
                try {
                    var f=(T.FUNCDESC)Marshal.PtrToStructure(fp,typeof(T.FUNCDESC));
                    int n; var names=new string[f.cParams+1];
                    info.GetNames(f.memid,names,names.Length,out n);
                    var args=new List<object>();
                    for(int j=0;j<f.cParams;j++){
                        var e=(T.ELEMDESC)Marshal.PtrToStructure(IntPtr.Add(f.lprgelemdescParam,j*Marshal.SizeOf(typeof(T.ELEMDESC))),typeof(T.ELEMDESC));
                        args.Add(new { name=names[j+1], value=Describe(info,e.tdesc), flags=(int)e.desc.paramdesc.wParamFlags });
                    }
                    members.Add(new {name=names[0], id=f.memid, invoke=(int)f.invkind, result=Describe(info,f.elemdescFunc.tdesc), args});
                } finally {info.ReleaseFuncDesc(fp);}
            }
            for(int i=0;i<t.cVars;i++){
                IntPtr vp; info.GetVarDesc(i,out vp);
                try {
                    var v=(T.VARDESC)Marshal.PtrToStructure(vp,typeof(T.VARDESC));
                    string name,doc,help;int context;
                    info.GetDocumentation(v.memid,out name,out doc,out context,out help);
                    constants.Add(new { name,id=v.memid,value=v.varkind==T.VARKIND.VAR_CONST?Marshal.GetObjectForNativeVariant(v.desc.lpvarValue):null, type=Describe(info,v.elemdescVar.tdesc) });
                } finally {info.ReleaseVarDesc(vp);}
            }
            return new {index,name=Name(info),kind=t.typekind.ToString(),guid=t.guid,interfaces,members,constants};
        } finally {info.ReleaseTypeAttr(ptr);}
    }

    static int Main(string[] args) {
        try {
            T.ITypeLib lib; LoadTypeLibEx(System.IO.Path.GetFullPath(args[0]),2,out lib);
            IntPtr ptr; lib.GetLibAttr(out ptr);
            var a=(T.TYPELIBATTR)Marshal.PtrToStructure(ptr,typeof(T.TYPELIBATTR));
            lib.ReleaseTLibAttr(ptr);
            var types=new List<object>();
            for(int i=0;i<lib.GetTypeInfoCount();i++){
                T.ITypeInfo info;lib.GetTypeInfo(i,out info);types.Add(Read(info,i));
            }
            var output=new { guid=a.guid, version=a.wMajorVerNum+"."+a.wMinorVerNum, types };
            System.IO.File.WriteAllText(args[1],new JavaScriptSerializer{MaxJsonLength=67108864}.Serialize(output));
            return 0;
        } catch(Exception e){Console.Error.WriteLine(e);return 1;}
    }
}
