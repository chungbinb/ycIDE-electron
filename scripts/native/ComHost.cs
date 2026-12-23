using System;
using System.Collections.Generic;
using System.Linq;
using System.Linq.Expressions;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using System.Threading;
using Map=System.Collections.Generic.Dictionary<string,object>;

sealed class ComSurface:AxHost {
    public ComSurface(string id):base(id) {}
    public object Instance {get {return GetOcx();}}
}

public class ComHost {
    static readonly JavaScriptSerializer json=new JavaScriptSerializer();
    static readonly Dictionary<int,object> objects=new Dictionary<int,object>();
    static readonly List<Form> windows=new List<Form>();
    static readonly List<Action> disconnect=new List<Action>();
    static int serial;
    static bool closing;
    static void Send(object data) {output.WriteLine(json.Serialize(data));output.Flush();}
    static object Export(object value) {
        if(value==null || !Marshal.IsComObject(value)) return value;
        foreach(var pair in objects) if(Object.ReferenceEquals(pair.Value,value))return new Map{{"handle",pair.Key}};
        objects.Add(++serial,value);
        return new Map{{"handle",serial}};
    }
    static object Import(object value) {
        var map=value as Map;
        if(map!=null && map.ContainsKey("bytes")){
            string hex=(string)map["bytes"];
            byte[] b=new byte[hex.Length/2];for(int i=0;i<b.Length;i++)b[i]=Convert.ToByte(hex.Substring(2*i,2),16);
            return b;
        }
        return map!=null && map.ContainsKey("handle") ? objects[(int)map["handle"]] : value;
    }
    static int pending;
    static void Fire(int handle,int id,object[] args) {
        if(operations!=null){
            if(closing)return;
            Trace("event "+handle+" "+id);
            var values=args.Select(x=>{
                var arg=Export(x);
                if(arg is Map)return ((Map)arg)["handle"].ToString();
                if(arg is string)return BitConverter.ToString(System.Text.Encoding.UTF8.GetBytes((string)arg)).Replace("-","");
                return Convert.ToInt32(arg).ToString();
            }).ToArray();
            int level=++pending;
            output.WriteLine("e"+handle+" "+id+" "+String.Join(" ",values));
            while(!closing&&pending>=level){Application.DoEvents();Thread.Yield();}
            return;
        }
        if(!closing)Send(new {eventId=id,handle,args=args.Select(Export).ToArray()});
    }
    static void Listen(object obj,int handle,Guid iid,int id,int arity) {
        if(arity<0 || arity>15)throw new ArgumentException("Invalid event arity");
        var parameters=Enumerable.Range(0,arity).Select(n=>Expression.Parameter(typeof(object))).ToArray();
        var call=Expression.Call(typeof(ComHost).GetMethod("Fire",BindingFlags.NonPublic|BindingFlags.Static),
            Expression.Constant(handle),Expression.Constant(id),Expression.NewArrayInit(typeof(object),parameters));
        var sink=Expression.Lambda(call,parameters).Compile();
        ComEventsHelper.Combine(obj,iid,id,sink);
        disconnect.Add(()=>ComEventsHelper.Remove(obj,iid,id,sink));
    }
    static object Execute(Map r) {
        var op=(string)r["op"];
        if(op=="quit"){closing=true;return true;}
        if(op=="create"){
            var id=new Guid((string)r["clsid"]);
            if(!r.ContainsKey("visual")||!(bool)r["visual"])
                return Export(Activator.CreateInstance(Type.GetTypeFromCLSID(id,true)));
            var form=new Form{ShowInTaskbar=false,StartPosition=FormStartPosition.Manual,Left=-12000,Width=640,Height=480};
            windows.Add(form);
            var ax=new ComSurface(id.ToString()){Dock=DockStyle.Fill};
            form.Controls.Add(ax);form.Show();
            return Export(ax.Instance);
        }
        int handle=(int)r["handle"];var obj=objects[handle];
        if(op=="listen"){
            Listen(obj,handle,new Guid((string)r["iid"]),(int)r["eventId"],(int)r["arity"]);
            return true;
        }
        var flags=op=="get"?BindingFlags.GetProperty:op=="put"?BindingFlags.SetProperty:
            op=="call"?BindingFlags.InvokeMethod:throwInvalid();
        var args=r.ContainsKey("args")?((System.Collections.IEnumerable)r["args"]).Cast<object>().Select(Import).ToArray():new object[0];
        return Export(obj.GetType().InvokeMember("[DISPID="+(int)r["id"]+"]",flags,null,obj,args));
    }
    static BindingFlags throwInvalid(){throw new ArgumentException("Unknown operation");}
    [DllImport("user32.dll")]static extern IntPtr SetParent(IntPtr child,IntPtr parent);
    [DllImport("user32.dll")]static extern bool GetClientRect(IntPtr parent,out Rect rect);
    [StructLayout(LayoutKind.Sequential)]struct Rect{public int left,top,right,bottom;}
    class Database:IDisposable {
        System.Data.OleDb.OleDbConnection connection;
        Dictionary<int,Tuple<System.Data.DataTable,int>> rows=new Dictionary<int,Tuple<System.Data.DataTable,int>>();
        int next;
        System.Data.OleDb.OleDbTransaction transaction;
        public void Dispose(){
            if(transaction!=null){transaction.Dispose();transaction=null;}
            if(connection!=null){connection.Dispose();connection=null;}
            foreach(var entry in rows.Values)entry.Item1.Dispose();
            rows.Clear();
        }
        public bool Find(int key,string filter,int direction){
            if(direction!=1)throw new NotSupportedException("Only forward search supported");
            var row=rows[key];var data=row.Item1;
            foreach(var match in data.Select(filter)){
                int index=data.Rows.IndexOf(match);
                if(index>=row.Item2){rows[key]=Tuple.Create(data,index);return true;}
            }
            rows[key]=Tuple.Create(data,data.Rows.Count);return false;
        }
        public object Invoke(int id,object[] args){
            if(id==487){
                Dispose();
                var path=(string)args[1];
                if(!System.IO.Path.HasExtension(path))path+=".mdb";
                var options=new System.Data.OleDb.OleDbConnectionStringBuilder();
                options.Provider="Microsoft.Jet.OLEDB.4.0";
                options.DataSource=path;
                if(!string.IsNullOrEmpty(args[2] as string))options["User ID"]=args[2];
                if(!string.IsNullOrEmpty(args[3] as string))options["Jet OLEDB:Database Password"]=args[3];
                if(Convert.ToBoolean(args[4]))options["Mode"]="Read";
                connection=new System.Data.OleDb.OleDbConnection(options.ConnectionString);
                try{connection.Open();return true;}catch(System.Data.OleDb.OleDbException){return false;}
            }
            if(id==471){Dispose();return null;}
            if(id==472)return connection==null?"":connection.ConnectionString;
            if(id==473){
                if(connection==null||transaction!=null||connection.State!=System.Data.ConnectionState.Open)return false;
                try{transaction=connection.BeginTransaction();return true;}
                catch(System.Data.OleDb.OleDbException){return false;}
            }
            if(id==474||id==475){
                if(transaction==null)return null;
                var active=transaction;
                transaction=null;
                using(active){if(id==474)active.Rollback();else active.Commit();}
                return null;
            }
            if(id==486){
                using(var cmd=connection.CreateCommand()){
                    cmd.Transaction=transaction;
                    cmd.CommandText=(string)args[1];
                    if(args.Length>2&&args[2]!=null)cmd.Parameters.AddWithValue("data",Import(args[2]));
                    try{cmd.ExecuteNonQuery();return true;}catch(System.Data.OleDb.OleDbException){return false;}
                }
            }
            if(id==476){
                using(var adapter=new System.Data.OleDb.OleDbDataAdapter((string)args[1],connection)){
                    adapter.SelectCommand.Transaction=transaction;
                    var table=new System.Data.DataTable();
                    try{adapter.Fill(table);}catch(System.Data.OleDb.OleDbException){table.Dispose();return 0;}
                    rows.Add(++next,Tuple.Create(table,0));return next;
                }
            }
            int key=(int)args[1];
            Tuple<System.Data.DataTable,int> row;
            if(!rows.TryGetValue(key,out row))return id==480;
            var data=row.Item1;int pos=row.Item2;
            if(id==478){data.Dispose();rows.Remove(key);return null;}
            if(id==500)return data.Columns.Count;
            if(id==52)return data.Columns[(int)args[2]].ColumnName;
            if(id==479)return data.Rows.Count==0||pos<0;
            if(id==480)return pos>=data.Rows.Count;
            if(id==481){rows[key]=Tuple.Create(data,0);return data.Rows.Count>0;}
            if(id==484){rows[key]=Tuple.Create(data,pos+1);return pos+1<data.Rows.Count;}
            if(id==485){
                if(pos>=data.Rows.Count)return "";
                var value=args[2] is string?data.Rows[pos][(string)args[2]]:data.Rows[pos][(int)args[2]-1];
                return value;
            }
            throw new NotSupportedException("MDB operation "+id);
        }
    }
    static void Trace(string s) {
        if(Environment.GetEnvironmentVariable("YCIDE_COM_TRACE")=="1")
            System.IO.File.AppendAllText("yc-com.log",s+Environment.NewLine);
    }
    class Records{
        Database db;int key;
        public object Call(int id,object[] args){
            if(id==25){db=(Database)Import(args[1]);return true;}
            if(db==null)return id==480;
            if(id==27){
                if(key>0)db.Invoke(478,new object[]{null,key});
                if((int)args[2]!=1)throw new NotSupportedException("Expected SQL command");
                key=(int)db.Invoke(476,args);return key!=0;
            }
            if(id==58)return db.Find(key,(string)args[1],(int)args[2]);
            if(id==52)return db.Invoke(52,new object[]{null,key,args[1]});
            if(id==29||id==47||id==49||id==480||id==479||id==500)
                return db.Invoke(id==29?478:id==47?481:id==49?484:id,new object[]{null,key});
            if((bool)db.Invoke(480,new object[]{null,key}))return id==57?(object)true:null;
            var value=db.Invoke(485,new object[]{null,key,args[1] is int?(object)((int)args[1]+1):args[1]});
            if(id==57)return value==DBNull.Value;
            if(value==DBNull.Value)return null;
            if(id==43)return Convert.ToBoolean(value);
            if(id==44&&value is DateTime)return ((DateTime)value).ToOADate();
            return value;
        }
    }
    static Map operations;
    static void Native(Map r) {
        if(r.ContainsKey("ack")){if(pending>0)pending--;return;}
        var def=(Map)operations[r["native"].ToString()];
        var args=((System.Collections.IEnumerable)r["args"]).Cast<object>().ToArray();
        var op=(string)def["op"];
        Trace("op "+r["native"]+" "+op);
        if(op=="surface"){
            var parent=new IntPtr((int)args[0]);
            Rect rect;if(!GetClientRect(parent,out rect))throw new Exception("Invalid parent window");
            var form=new Form{ShowInTaskbar=false,FormBorderStyle=FormBorderStyle.None,TopLevel=false};
            windows.Add(form);
            var ax=new ComSurface((string)def["clsid"]){Dock=DockStyle.Fill};
            form.Controls.Add(ax);
            SetParent(form.Handle,parent);
            form.SetBounds(0,0,rect.right,rect.bottom);
            form.Show();
            var key=(Map)Export(ax.Instance);
            output.WriteLine("w"+key["handle"]+" "+form.Handle);
            return;
        }
        object result=null;
        if(op=="records"){
            objects.Add(++serial,new Records());result=new Map{{"handle",serial}};
        }else if(op=="record"){
            int id=(int)def["id"];
            if(id==14)result=((Database)Import(args[0])).Invoke(487,new object[]{null,args[1],null,args[2],false,false});
            else if(id==16){((Database)Import(args[0])).Dispose();result=true;}
            else result=((Records)Import(args[0])).Call(id,args);
            if(result==null&&((int)r["native"]&0x1000000)!=0){output.WriteLine("n");return;}
        }else if(op=="variant")result=Import(args[0]);
        else if(op=="reference")result=args[0];
        else if(op=="compare")result=(int)((Map)args[0])["handle"]==(int)((Map)args[1])["handle"];
        else if(op=="release"){
            int key=(int)((Map)args[0])["handle"];
            if(key!=0 && objects.ContainsKey(key))objects.Remove(key);
        }
        else if(op=="isNull")result=(int)((Map)args[0])["handle"]==0;
        else if(op=="database"){
            objects.Add(++serial,new Database());result=new Map{{"handle",serial}};
        }else if(op=="query"){
            result=((Database)Import(args[0])).Invoke((int)def["id"],args);
        }else if(op=="create")result=Execute(def);
        else if(op!="empty"){
            var target=(Map)args[0];
            var req=new Map(def);
            req["handle"]=target["handle"];
            var values=args.Skip(1).ToArray();
            req["args"]=values;
            result=Execute(req);
        }
        Trace("result "+(result is bool?result.ToString():result==null?"null":result.GetType().Name));
        switch((string)def["ret"]){
        case "bytes":output.WriteLine("s"+BitConverter.ToString((byte[])result).Replace("-",""));break;
        case "object":
            if(result!=null && !(result is Map)){objects.Add(++serial,result);result=new Map{{"handle",serial}};}
            output.WriteLine("o"+(result==null?0:(int)((Map)result)["handle"]));break;
        case "text":output.WriteLine("s"+BitConverter.ToString(System.Text.Encoding.UTF8.GetBytes(Convert.ToString(result))).Replace("-",""));break;
        case "real":output.WriteLine("r"+Convert.ToDouble(result).ToString("R",System.Globalization.CultureInfo.InvariantCulture));break;
        default:output.WriteLine("i"+Convert.ToInt32(result));break;
        }
    }
    static System.IO.TextReader input;
    static System.IO.TextWriter output;
    public static int RunLocal(string handles) {
        var parts=handles.Split(',');
        var encoding=new System.Text.UTF8Encoding(false);
        using(var rd=new Microsoft.Win32.SafeHandles.SafeFileHandle(new IntPtr(Int64.Parse(parts[0])),false))
        using(var wr=new Microsoft.Win32.SafeHandles.SafeFileHandle(new IntPtr(Int64.Parse(parts[1])),false))
        using(var reader=new System.IO.StreamReader(new System.IO.FileStream(rd,System.IO.FileAccess.Read),encoding))
        using(var writer=new System.IO.StreamWriter(new System.IO.FileStream(wr,System.IO.FileAccess.Write),encoding)) {
            writer.AutoFlush=true;
            input=reader;
            output=writer;
            Main(new[]{"--native"});
        }
        return 0;
    }
    [STAThread] static void Main(string[] args) {
        bool native=args.Length==1&&args[0]=="--native";
        if(native)using(var stream=Assembly.GetExecutingAssembly().GetManifestResourceStream("ops"))
            using(var reader=new System.IO.StreamReader(stream))
                operations=json.Deserialize<Map>(reader.ReadToEnd());
        if(input==null) {
            Console.InputEncoding=new System.Text.UTF8Encoding(false);
            Console.OutputEncoding=new System.Text.UTF8Encoding(false);
            input=Console.In;
            output=Console.Out;
        }
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.ThrowException);
        using(var dispatcher=new Control()){
            var hwnd=dispatcher.Handle;
            var reader=new Thread(()=>{
                while(!closing){
                    var line=input.ReadLine();
                    try{dispatcher.BeginInvoke((Action)(()=>{
                        if(line==null)closing=true;
                        else try {
                            var request=json.Deserialize<Map>(line);
                            if(native)Native(request);else Send(new {result=Execute(request)});
                        }
                        catch(Exception e){var root=e.GetBaseException();Trace(root.ToString());if(native)output.WriteLine("!"+root.Message.Replace("\n"," "));else Send(new {error=root.Message,hr=root.HResult});}
                        if(closing)Application.ExitThread();
                    }));if(line==null)return;}catch(InvalidOperationException){return;}
                }
            }) {IsBackground=true};
            reader.Start();
            Application.Run();
            foreach(var off in disconnect)try{off();}catch(COMException){}
            foreach(var form in windows)form.Dispose();
            foreach(var db in objects.Values.OfType<Database>())db.Dispose();
            foreach(var obj in objects.Values.Reverse())if(Marshal.IsComObject(obj))Marshal.FinalReleaseComObject(obj);
        }
    }
}
