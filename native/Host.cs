using System;
using System.IO;
using System.Net;
using System.Net.Sockets;
using System.Diagnostics;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Security.Cryptography;

// Один экземпляр обслуживает одно соединение Native Messaging.
// Браузер удерживает соединение, пока используется выбранный сервер.
public sealed class Profile {
    public string host, id, flow, serverName, publicKey, shortId, fingerprint;
    public int port;
    public bool fragment;
}
public sealed class Request {
    public string action, url, client;
    public int localPort;
    public bool sendId;
    public Profile profile;
}
class Host {
    static readonly JavaScriptSerializer json = new JavaScriptSerializer();
    static readonly Stream input = Console.OpenStandardInput();
    static readonly Stream output = Console.OpenStandardOutput();
    static readonly string exe = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "xray.exe");
    static Process core;
    static IntPtr job;
    static readonly object gate = new object();

    [DllImport("kernel32.dll")] static extern IntPtr CreateJobObject(IntPtr attributes, string name);
    [DllImport("kernel32.dll")] static extern bool SetInformationJobObject(IntPtr job, int type, IntPtr info, uint size);
    [DllImport("kernel32.dll")] static extern bool AssignProcessToJobObject(IntPtr job, IntPtr process);
    [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr handle);

    static void Send(object message) {
        byte[] bytes = Encoding.UTF8.GetBytes(json.Serialize(message));
        lock (gate) {
            output.Write(BitConverter.GetBytes(bytes.Length),0,4);
            output.Write(bytes,0,bytes.Length);
            output.Flush();
        }
    }
    static byte[] ReadBytes(int size) {
        if(size < 1 || size > 65536) throw new InvalidDataException();
        byte[] bytes = new byte[size];
        int pos = 0;
        while(pos < size) {
            int n = input.Read(bytes,pos,size-pos);
            if(n == 0) throw new EndOfStreamException();
            pos += n;
        }
        return bytes;
    }
    static void Require(bool ok) {
        if(!ok) throw new InvalidDataException();
    }
    static string Config(Profile p,int port) {
        Guid id;
        Require(p != null && p.port > 0 && p.port <= 65535 && Guid.TryParseExact(p.id,"D",out id));
        Require(Uri.CheckHostName(p.host)!=UriHostNameType.Unknown && Uri.CheckHostName(p.serverName)!=UriHostNameType.Unknown);
        Require(Regex.IsMatch(p.publicKey,@"\A[\w-]{43}\z") && Regex.IsMatch(p.shortId,@"\A([0-9a-fA-F]{2}){0,8}\z"));
        Require(Regex.IsMatch(p.fingerprint,@"\A[a-zA-Z0-9_-]{1,32}\z") && (p.flow=="" || p.flow=="xtls-rprx-vision"));
        // Всегда создаём собственный вход на loopback и ровно один выход без DIRECT.

        var remote = new {address=p.host,p.port,p.id,p.flow,encryption="none"};
        var reality = new {p.publicKey,p.serverName,p.shortId,p.fingerprint};
        var mask = new {tcp=new[]{new {type="fragment",settings=new {packets="tlshello",length="10-20",interval="10-20"}}}};
        var transport = new {network="tcp",security="reality",realitySettings=reality,finalmask=p.fragment?mask:null};
        var outbound = new {protocol="vless",settings=remote,streamSettings=transport};
        var inbound = new {listen="127.0.0.1",port,protocol="http",settings=new {allowTransparent=false}};
        return json.Serialize(new {log=new {loglevel="none"},inbounds=new[]{inbound},outbounds=new[]{outbound}});
    }
    static int Start(Profile profile) {
        var listener = new TcpListener(IPAddress.Loopback,0);
        listener.Start();
        int port = ((IPEndPoint)listener.LocalEndpoint).Port;
        listener.Stop();
        string config=Config(profile,port);
        // JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE завершает ядро даже при аварии хоста.
        job=CreateJobObject(IntPtr.Zero,null);
        Require(job!=IntPtr.Zero);
        const int length=144; // JOBOBJECT_EXTENDED_LIMIT_INFORMATION, Windows x64
        IntPtr info=Marshal.AllocHGlobal(length);
        try {
            Marshal.Copy(new byte[length],0,info,length);
            Marshal.WriteInt32(info,16,0x2000);
            Require(SetInformationJobObject(job,9,info,length));
        } finally { Marshal.FreeHGlobal(info); }
        var psi=new ProcessStartInfo(exe,"run -c stdin: -format json") {
            WorkingDirectory=AppDomain.CurrentDomain.BaseDirectory,
            UseShellExecute=false,CreateNoWindow=true,RedirectStandardInput=true,
            RedirectStandardOutput=true,RedirectStandardError=true
        };
        core=Process.Start(psi);
        Require(AssignProcessToJobObject(job,core.Handle));
        core.BeginOutputReadLine();
        core.BeginErrorReadLine();
        byte[] data=Encoding.UTF8.GetBytes(config);
        core.StandardInput.BaseStream.Write(data,0,data.Length);
        core.StandardInput.Close();
        for(int i=0;i<100 && !core.HasExited;i++){
            using(var socket=new TcpClient()) {
                var ar=socket.BeginConnect(IPAddress.Loopback,port,null,null);
                if(ar.AsyncWaitHandle.WaitOne(35)){
                    try{socket.EndConnect(ar);if(!core.HasExited)return port;}catch(SocketException){}
                }
            }
            Thread.Sleep(15);
        }
        throw new InvalidDataException();
    }
    // Один ID на адрес подписки для всех профилей текущего пользователя Windows.
    // Аппаратные и системные идентификаторы компьютера не читаются.
    static string DeviceId(Uri url) {
        string folder=Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),"ProxyFromSubscription");
        Directory.CreateDirectory(folder);
        byte[] scope;
        using(var sha=SHA256.Create())scope=sha.ComputeHash(Encoding.UTF8.GetBytes(url.GetLeftPart(UriPartial.Query)));
        string file=Path.Combine(folder,BitConverter.ToString(scope).Replace("-","")+".device");
        if(!File.Exists(file)){
            byte[] encrypted=ProtectedData.Protect(Guid.NewGuid().ToByteArray(),scope,DataProtectionScope.CurrentUser);
            using(var f=new FileStream(file,FileMode.CreateNew,FileAccess.Write,FileShare.None))f.Write(encrypted,0,encrypted.Length);
        }
        return new Guid(ProtectedData.Unprotect(File.ReadAllBytes(file),scope,DataProtectionScope.CurrentUser)).ToString("N");
    }
    static bool Header(HttpWebResponse res,string name){
        return String.Equals(res.Headers[name],"true",StringComparison.OrdinalIgnoreCase)||res.Headers[name]=="1";
    }
    static string Fetch(Uri url,int port,int max,int timeout,string client=null,bool sendId=false) {
        var req=(HttpWebRequest)WebRequest.Create(url);
        req.Proxy=port==0?null:new WebProxy("http://127.0.0.1:"+port,false);
        req.UserAgent=client==null?"ProxyFromSubscription/1.2":client=="happ"?"Happ/2.0.0":"v2rayN/7.0";
        req.Accept="application/json, text/plain, */*";
        if(sendId){
            req.Headers["X-Hwid"]=DeviceId(url);
            req.Headers["X-Device-OS"]="Windows";
            req.Headers["X-Device-Model"]="ProxyFromSubscription";
        }
        req.AllowAutoRedirect=false;
        req.AutomaticDecompression=DecompressionMethods.GZip|DecompressionMethods.Deflate;
        req.Timeout=req.ReadWriteTimeout=timeout;
        using(var timer=new Timer(_=>req.Abort(),null,timeout,Timeout.Infinite))
        using(var res=(HttpWebResponse)req.GetResponse()){
            if(client!=null){
                if(Header(res,"x-hwid-max-devices-reached")||Header(res,"x-hwid-limit"))
                    throw new ApplicationException("Достигнут лимит устройств у провайдера. Проверьте список устройств в личном кабинете.");
                if(Header(res,"x-hwid-not-supported"))
                    throw new ApplicationException("Провайдер требует HWID. Включите передачу ID устройства для подписки.");
            }
            if(res.StatusCode!=HttpStatusCode.OK)throw new WebException("HTTP",null,WebExceptionStatus.ProtocolError,res);
            using(var stream=res.GetResponseStream())
            using(var data=new MemoryStream()){
                byte[] buffer=new byte[16384];
                int n;
                while((n=stream.Read(buffer,0,buffer.Length))>0){
                    if(data.Length+n>max)throw new InvalidDataException();
                    data.Write(buffer,0,n);
                }
                return Encoding.UTF8.GetString(data.ToArray()).TrimStart('\uFEFF');
            }
        }
    }
    static void Download(Request request) {
        string raw=request.url;
        Require(request.localPort==0 || (request.localPort>=1024 && request.localPort<=65535));
        var url=new Uri(raw,UriKind.Absolute);
        Require(url.Scheme=="https" && url.UserInfo=="");
        try {
            string body=Fetch(url,request.localPort,5242880,15000,request.client??"v2ray",request.sendId);
            // Ограничение браузера на одно входящее сообщение — 1 МиБ.
            for(int i=0;i<body.Length;){
                int n=Math.Min(64000,body.Length-i);
                if(char.IsHighSurrogate(body[i+n-1]))n--;
                Send(new {chunk=body.Substring(i,n)});
                i+=n;
            }
            Send(new {ok=true});
        } catch(ApplicationException e) {
            Send(new {error=e.Message});
        } catch(WebException e) {
            var res=e.Response as HttpWebResponse;
            Send(new {error=res==null?"Сетевая ошибка загрузки Xray ("+e.Status+").":"Подписка Xray вернула HTTP "+(int)res.StatusCode});
        } catch(InvalidDataException){Send(new {error="Подписка превышает 5 МБ."});}
    }
    static void Main() {
        try {
            ServicePointManager.SecurityProtocol=SecurityProtocolType.Tls12;
            int n=BitConverter.ToInt32(ReadBytes(4),0);
            var request=json.Deserialize<Request>(Encoding.UTF8.GetString(ReadBytes(n)));
            if(request.action=="download"){Download(request);return;}
            if(request.action=="version"){
                using(var proc=Process.Start(new ProcessStartInfo(exe,"version"){
                    UseShellExecute=false,CreateNoWindow=true,RedirectStandardOutput=true,RedirectStandardError=true
                })){
                    var match=Regex.Match(proc.StandardOutput.ReadLine()??"", @"^Xray ([0-9.]+)");
                    Require(match.Success && proc.WaitForExit(4000) && proc.ExitCode==0);
                    Send(new {version=match.Groups[1].Value});
                }
                return;
            }
            Require(request.action=="check"||request.action=="start");
            int port=Start(request.profile);
            if(request.action=="check"){
                var sw=Stopwatch.StartNew();
                string ip="";
                try{
                    string body=Fetch(new Uri("https://api.ipify.org?format=json"),port,4096,6500);
                    IPAddress parsed;
                    if(IPAddress.TryParse(json.Deserialize<System.Collections.Generic.Dictionary<string,string>>(body)["ip"],out parsed))ip=parsed.ToString();
                }catch(Exception){ip="";}
                Send(new {ip,ms=sw.ElapsedMilliseconds});
            } else {
                Send(new {port});
                var eof=new Thread(()=>{try{input.ReadByte();}catch{}});
                eof.IsBackground=true;
                eof.Start();
                while(!eof.Join(300) && !core.HasExited){}
            }
        } catch(Exception){
            try{Send(new {error="Xray не запустился. Проверьте конфигурацию REALITY и установку ядра."});}catch{}
        } finally {
            if(job!=IntPtr.Zero)CloseHandle(job);
            if(core!=null)try{if(!core.HasExited)core.Kill();core.Dispose();}catch{}
        }
    }
}
