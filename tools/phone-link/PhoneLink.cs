// Sanad phone link: runs on one office computer and joins the office phone
// system (FIBERME FCM7105, API v1) to Sanad.
//
//   phone system  <--office network--  this program  --internet-->  Sanad
//
// It only reads the phone system: calls now, call records, and a recording
// when someone in Sanad presses Listen. It never places or ends a call,
// changes a setting or keeps a recording. Nothing connects in to the office.
//
//   SanadPhoneLink.exe             setup, for a person at the computer
//   SanadPhoneLink.exe run <file>  the link itself, in a window (for testing)
//   SanadPhoneLink.exe remove      takes it off the computer
//   (started by Windows)           the link itself, as a service
//
// Built with the C# compiler every Windows has (build.ps1), so C# 5 only.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Globalization;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Security;
using System.Net.Sockets;
using System.Reflection;
using System.Security.Cryptography;
using System.Security.Cryptography.X509Certificates;
using System.Security.Principal;
using System.ServiceProcess;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

[assembly: AssemblyTitle("Sanad phone link")]
[assembly: AssemblyProduct("Sanad phone link")]
[assembly: AssemblyVersion("1.0.0.0")]

namespace SanadPhoneLink
{
    static class Json
    {
        static JavaScriptSerializer New() { return new JavaScriptSerializer { MaxJsonLength = 64 * 1024 * 1024 }; }
        public static string Write(object o) { return New().Serialize(o); }
        public static object Read(string s) { try { return New().DeserializeObject(s); } catch (Exception) { return null; } }
        /// <summary>One value inside nested objects: Get(x, "from", "number").</summary>
        public static object Get(object o, params string[] path)
        {
            foreach (string key in path)
            {
                Dictionary<string, object> map = o as Dictionary<string, object>;
                if (map == null || !map.TryGetValue(key, out o)) return null;
            }
            return o;
        }
        public static string Text(object o, params string[] path) { return Convert.ToString(Get(o, path), CultureInfo.InvariantCulture) ?? ""; }
        public static object[] List(object o, params string[] path) { return Get(o, path) as object[] ?? new object[0]; }
        public static int Int(object o, params string[] path)
        {
            int n; return int.TryParse(Text(o, path), NumberStyles.Any, CultureInfo.InvariantCulture, out n) ? n : 0;
        }
    }

    class Config
    {
        public string PbxAddress, PbxCert, PbxUser = "sanad", PbxPassword, SanadUrl, SanadKey;
        public int PbxPort = 8090;
        public string UtcOffset = "+03:00";

        public Dictionary<string, object> ToMap()
        {
            return new Dictionary<string, object> {
                { "pbx", PbxAddress }, { "port", PbxPort }, { "cert", PbxCert }, { "user", PbxUser },
                { "password", PbxPassword }, { "sanad", SanadUrl }, { "key", SanadKey }, { "offset", UtcOffset } };
        }
        public static Config FromMap(object m)
        {
            Config c = new Config {
                PbxAddress = Json.Text(m, "pbx"), PbxCert = Json.Text(m, "cert"), PbxPassword = Json.Text(m, "password"),
                SanadUrl = Json.Text(m, "sanad").TrimEnd('/'), SanadKey = Json.Text(m, "key") };
            if (Json.Int(m, "port") > 0) c.PbxPort = Json.Int(m, "port");
            if (Json.Text(m, "user") != "") c.PbxUser = Json.Text(m, "user");
            if (Json.Text(m, "offset") != "") c.UtcOffset = Json.Text(m, "offset");
            return c;
        }
        static readonly byte[] Salt = Encoding.UTF8.GetBytes("Sanad phone link");
        /// <summary>Encrypted by Windows for this computer; the folder is closed to ordinary users as well.</summary>
        public void Save(string file)
        {
            File.WriteAllBytes(file, ProtectedData.Protect(Encoding.UTF8.GetBytes(Json.Write(ToMap())), Salt, DataProtectionScope.LocalMachine));
        }
        public static Config Load(string file)
        {
            return FromMap(Json.Read(Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(file), Salt, DataProtectionScope.LocalMachine))));
        }
    }

    class Reply
    {
        public int Code; public string Body = ""; public string RetryAfter;
        public object Data { get { return Json.Read(Body); } }
        /// <summary>The other side's own words for what went wrong.</summary>
        public string Why
        {
            get
            {
                object d = Data;
                string m = Json.Text(d, "errors", "message");
                if (m == "") m = Json.Text(d, "message");
                return m == "" ? "code " + Code : m;
            }
        }
    }

    static class Web
    {
        public static HttpWebRequest Request(string method, string url, int timeoutMs)
        {
            HttpWebRequest r = (HttpWebRequest)WebRequest.Create(url);
            r.Method = method; r.Timeout = timeoutMs; r.ReadWriteTimeout = timeoutMs;
            r.AllowAutoRedirect = false; r.UserAgent = "SanadPhoneLink/1.0";
            r.ServicePoint.Expect100Continue = false;
            return r;
        }
        public static void Body(HttpWebRequest r, object body)
        {
            byte[] b = Encoding.UTF8.GetBytes(Json.Write(body));
            r.ContentType = "application/json"; r.ContentLength = b.Length;
            using (Stream s = r.GetRequestStream()) s.Write(b, 0, b.Length);
        }
        public static HttpWebResponse Send(HttpWebRequest r)
        {
            try { return (HttpWebResponse)r.GetResponse(); }
            catch (WebException x) { if (x.Response == null) throw; return (HttpWebResponse)x.Response; }
        }
        public static Reply Read(HttpWebRequest r)
        {
            using (HttpWebResponse w = Send(r)) return ReadBody(w);
        }
        public static Reply ReadBody(HttpWebResponse w)
        {
            using (StreamReader t = new StreamReader(w.GetResponseStream(), Encoding.UTF8))
                return new Reply { Code = (int)w.StatusCode, Body = t.ReadToEnd(), RetryAfter = w.Headers["Retry-After"] };
        }
    }

    /// <summary>The phone system. Every request here is a read, except signing in.</summary>
    class Pbx
    {
        readonly Config config;
        readonly object gate = new object();
        string token; DateTime tokenUntil; DateTime notBefore = DateTime.MinValue; string lastWhy = "";
        public string SeenCert = "";
        public Pbx(Config c) { config = c; }
        string Base { get { return "https://" + config.PbxAddress + ":" + config.PbxPort + "/api/v1"; } }

        /// <summary>
        /// The phone system signs its own certificate, so Windows cannot vouch for
        /// it. Setup notes the one it saw, and only that one is accepted after.
        /// </summary>
        bool CheckCert(object s, X509Certificate c, X509Chain ch, SslPolicyErrors e)
        {
            using (SHA256 h = SHA256.Create()) SeenCert = BitConverter.ToString(h.ComputeHash(c.GetRawCertData())).Replace("-", "");
            return string.IsNullOrEmpty(config.PbxCert) || config.PbxCert == SeenCert;
        }
        HttpWebRequest Request(string method, string path, int timeoutMs)
        {
            HttpWebRequest r = Web.Request(method, Base + path, timeoutMs);
            r.Proxy = null; r.ServerCertificateValidationCallback = CheckCert;
            return r;
        }
        /// <summary>Is there a phone system API here? It refuses a question without a token: 401, or 403 to an address not let in yet.</summary>
        public bool Answers()
        {
            Reply r = Web.Read(Request("GET", "/auth/me", 8000));
            return (r.Code == 401 || r.Code == 403) && r.Body.Contains("errors");
        }
        public Reply SignIn()
        {
            HttpWebRequest r = Request("POST", "/auth/token", 15000);
            Web.Body(r, new Dictionary<string, object> { { "userName", config.PbxUser }, { "password", config.PbxPassword } });
            Reply a = Web.Read(r);
            if (a.Code == 200) { token = Json.Text(a.Data, "accessToken"); tokenUntil = DateTime.UtcNow.AddMinutes(50); }
            return a;
        }
        /// <summary>
        /// A valid token. After a refusal it waits before trying again: five wrong
        /// passwords in ten minutes would lock the phone system's sign-in.
        /// </summary>
        string Token()
        {
            lock (gate)
            {
                if (token != null && DateTime.UtcNow < tokenUntil) return token;
                if (DateTime.UtcNow < notBefore) throw new Exception(lastWhy);
                token = null;
                Reply a = SignIn();
                if (a.Code == 200) return token;
                int wait = a.Code == 401 ? 900 : a.Code == 429 ? 600 : 60, asked;
                if (int.TryParse(a.RetryAfter, out asked)) wait = Math.Max(wait, asked);
                notBefore = DateTime.UtcNow.AddSeconds(wait);
                lastWhy = "The phone system refused the sign-in: " + a.Why;
                throw new Exception(lastWhy);
            }
        }
        void Forget(string used) { lock (gate) if (token == used) token = null; }

        public HttpWebResponse Open(string path, int timeoutMs, int lastByte)
        {
            for (int attempt = 0; ; attempt++)
            {
                string t = Token();
                HttpWebRequest r = Request("GET", path, timeoutMs);
                r.Headers["Authorization"] = "Bearer " + t;
                if (lastByte > 0) r.AddRange(0, lastByte);
                HttpWebResponse w = Web.Send(r);
                if (w.StatusCode != HttpStatusCode.Unauthorized || attempt > 0) return w;
                w.Close(); Forget(t);
            }
        }
        public Reply Get(string path) { using (HttpWebResponse w = Open(path, 30000, 0)) return Web.ReadBody(w); }
    }

    class SanadApi
    {
        readonly Config config;
        public SanadApi(Config c) { config = c; }
        public HttpWebRequest Request(string method, string path, int timeoutMs)
        {
            HttpWebRequest r = Web.Request(method, config.SanadUrl + "/api/phone-link" + path, timeoutMs);
            r.Headers["X-Phone-Link-Key"] = config.SanadKey;
            return r;
        }
        public Reply Post(string path, object body)
        {
            HttpWebRequest r = Request("POST", path, 60000); Web.Body(r, body); return Web.Read(r);
        }
        public Reply Get(string path, int timeoutMs) { return Web.Read(Request("GET", path, timeoutMs)); }
    }

    /// <summary>A short log without names or numbers. Says a problem once, not every two seconds.</summary>
    class Log
    {
        readonly string file; readonly object gate = new object();
        readonly Dictionary<string, string> last = new Dictionary<string, string>();
        public Log(string f) { file = f; }
        public void Say(string text)
        {
            lock (gate)
            {
                string line = DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss") + "  " + text;
                if (file == null) { Console.WriteLine(line); return; }
                try
                {
                    if (File.Exists(file) && new FileInfo(file).Length > 1024 * 1024) { File.Delete(file + ".old"); File.Move(file, file + ".old"); }
                    File.AppendAllText(file, line + Environment.NewLine);
                }
                catch (IOException) { }
                catch (UnauthorizedAccessException) { }
            }
        }
        public void State(string part, string text)
        {
            lock (gate) { string was; if (last.TryGetValue(part, out was) && was == text) return; last[part] = text; }
            Say(part + ": " + text);
        }
    }

    class Link
    {
        readonly Config config; readonly Pbx pbx; readonly SanadApi sanad; readonly Log log;
        readonly ManualResetEvent stop = new ManualResetEvent(false);
        readonly AutoResetEvent callEnded = new AutoResetEvent(false);
        readonly string statusFile;
        volatile bool liveOk, recordsOk, playsOk;

        public Link(Config c, Log l, string status) { config = c; pbx = new Pbx(c); sanad = new SanadApi(c); log = l; statusFile = status; }

        public void Start()
        {
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            ServicePointManager.DefaultConnectionLimit = 20;
            log.Say("Started");
            Run("Calls now", LiveOnce, 2000);
            Run("Call records", RecordsOnce, 0);
            Run("Recordings", PlaysOnce, 0);
        }
        public void Stop() { stop.Set(); log.Say("Stopped"); }

        /// <summary>One job, over and over. A failure waits a little longer each time, up to a minute.</summary>
        void Run(string name, Func<bool> once, int pauseMs)
        {
            Thread t = new Thread(delegate ()
            {
                int failures = 0;
                while (!stop.WaitOne(0))
                {
                    int wait = pauseMs;
                    try { if (once()) { failures = 0; log.State(name, "working"); } else wait = 5 * 60 * 1000; }
                    catch (Exception x)
                    {
                        failures++;
                        Mark(name, false);
                        log.State(name, x.Message);
                        wait = Math.Min(60000, 2000 * failures);
                    }
                    if (stop.WaitOne(wait)) return;
                }
            });
            t.IsBackground = true; t.Name = name; t.Start();
        }
        void Mark(string name, bool ok)
        {
            if (name == "Calls now") liveOk = ok; else if (name == "Call records") recordsOk = ok; else playsOk = ok;
            if (statusFile == null) return;
            try { File.WriteAllText(statusFile, Json.Write(new Dictionary<string, object> { { "live", liveOk }, { "records", recordsOk }, { "plays", playsOk } })); }
            catch (Exception) { }
        }
        static void Expect(Reply r, string who) { if (r.Code < 200 || r.Code > 299) throw new Exception(who + ": " + r.Why); }

        // ---- calls now ----
        string sentLive = ""; DateTime sentLiveAt = DateTime.MinValue; HashSet<string> liveIds = new HashSet<string>();

        bool LiveOnce()
        {
            Reply r = pbx.Get("/calls");
            if (r.Code == 403) { log.State("Calls now", "not allowed for this API user, so no caller card"); return false; }
            Expect(r, "Phone system");
            List<object> calls = new List<object>(); HashSet<string> ids = new HashSet<string>();
            foreach (object c in Json.List(r.Data, "items"))
            {
                string id = Json.Text(c, "callId"); if (id == "") id = Json.Text(c, "id");
                ids.Add(id);
                calls.Add(new Dictionary<string, object> {
                    { "callId", id }, { "state", Json.Text(c, "state") },
                    { "from", new Dictionary<string, object> { { "number", Json.Text(c, "from", "number") } } } });
            }
            if (liveIds.Any(delegate (string id) { return !ids.Contains(id); })) callEnded.Set();
            liveIds = ids;
            string now = Json.Write(calls);
            if (now != sentLive || (DateTime.UtcNow - sentLiveAt).TotalSeconds > 15)
            {
                Expect(sanad.Post("/live", new Dictionary<string, object> { { "calls", calls } }), "Sanad");
                sentLive = now; sentLiveAt = DateTime.UtcNow;
            }
            if (!liveOk) Mark("Calls now", true);
            return true;
        }

        // ---- call records ----
        DateTime readUpTo = DateTime.MinValue; DateTime lastWeekRead = DateTime.MinValue;

        DateTime PbxNow() { return DateTime.UtcNow + TimeSpan.Parse(config.UtcOffset.TrimStart('+'), CultureInfo.InvariantCulture); }

        bool RecordsOnce()
        {
            DateTime now = PbxNow();
            DateTime from = readUpTo == DateTime.MinValue ? now.AddYears(-1)             // just started: everything it still has
                : (now - lastWeekRead).TotalHours > 6 ? now.AddDays(-7)                  // recordings deleted or added late
                : readUpTo.AddHours(-2);                                                 // long calls end after newer ones
            int sent = 0;
            for (int page = 1; page <= 400 && !stop.WaitOne(0); page++)
            {
                Reply r = pbx.Get("/cdr?pageSize=500&page=" + page + "&from=" + from.ToString("yyyy-MM-ddTHH:mm:ss", CultureInfo.InvariantCulture));
                Expect(r, "Phone system");
                object[] items = Json.List(r.Data, "items");
                object[] outside = items.Where(delegate (object c) { return Json.Text(c, "direction") != "internal"; }).ToArray();
                if (outside.Length > 0)
                {
                    Expect(sanad.Post("/calls", new Dictionary<string, object> { { "utcOffset", config.UtcOffset }, { "calls", outside.Select(Trim).ToArray() } }), "Sanad");
                    sent += outside.Length;
                }
                if (items.Length < 500) break;
            }
            if (readUpTo == DateTime.MinValue) log.Say("Call records: first reading done, " + sent + " calls");
            if ((now - from).TotalDays > 6) lastWeekRead = now;
            readUpTo = now;
            if (!recordsOk) Mark("Call records", true);
            // Read again when a call ends (its record takes a moment), or in half a minute.
            if (WaitHandle.WaitAny(new WaitHandle[] { stop, callEnded }, 30000) == 1) stop.WaitOne(3000);
            return true;
        }
        /// <summary>Only what Sanad uses leaves the office.</summary>
        static object Trim(object c)
        {
            return new Dictionary<string, object> {
                { "id", Json.Text(c, "id") }, { "start", Json.Text(c, "start") }, { "end", Json.Text(c, "end") },
                { "talkTime", Json.Int(c, "talkTime") }, { "status", Json.Text(c, "status") }, { "direction", Json.Text(c, "direction") },
                { "from", new Dictionary<string, object> { { "number", Json.Text(c, "from", "number") } } },
                { "to", Json.Text(c, "to") }, { "answeredBy", Json.Text(c, "answeredBy") }, { "trunk", Json.Text(c, "trunk") },
                { "recording", new Dictionary<string, object> {
                    { "available", Json.Get(c, "recording", "available") as bool? == true }, { "reason", Json.Text(c, "recording", "reason") } } } };
        }

        // ---- recordings ----
        bool PlaysOnce()
        {
            Reply r = sanad.Get("/next?wait=25", 45000);
            Expect(r, "Sanad");
            if (!playsOk) Mark("Recordings", true);
            object play = Json.Get(r.Data, "play");
            if (play == null) return true;
            string id = Json.Text(play, "id"), call = Json.Text(play, "call");
            ThreadPool.QueueUserWorkItem(delegate { Pass(id, call); });
            return true;
        }
        /// <summary>Streams one recording from the phone system to Sanad. Nothing is written to disk.</summary>
        void Pass(string id, string call)
        {
            try
            {
                using (HttpWebResponse w = pbx.Open("/recordings/" + Uri.EscapeDataString(call), 60000, 0))
                {
                    if (w.StatusCode != HttpStatusCode.OK && w.StatusCode != HttpStatusCode.PartialContent)
                    {
                        Reply no = Web.ReadBody(w);
                        log.State("Listening", "no recording: " + no.Why);
                        None(id, no.Code == 404 ? Reason(no.Why) : "failed");
                        return;
                    }
                    HttpWebRequest up = sanad.Request("POST", "/recordings/" + id, 10 * 60 * 1000);
                    up.ContentType = "audio/wav"; up.AllowWriteStreamBuffering = false;
                    if (w.ContentLength >= 0) up.ContentLength = w.ContentLength; else up.SendChunked = true;
                    using (Stream from = w.GetResponseStream()) using (Stream to = up.GetRequestStream()) from.CopyTo(to, 65536);
                    Web.Read(up);
                    log.State("Listening", "working");
                }
            }
            catch (Exception x)
            {
                // Also when the person closed the page half way: nothing to put right.
                log.State("Listening", x.Message);
                None(id, "failed");
            }
        }
        void None(string id, string reason)
        {
            try { sanad.Post("/recordings/" + id + "/none", new Dictionary<string, object> { { "reason", reason } }); } catch (Exception) { }
        }
        static string Reason(string why)
        {
            string w = why.ToLowerInvariant();
            if (w.Contains("deleted")) return "deleted";
            if (w.Contains("not recorded")) return "not-recorded";
            if (w.Contains("full")) return "storage-full";
            if (w.Contains("not connected")) return "storage-missing";
            return "file-missing";
        }
    }

    class Service : ServiceBase
    {
        public const string Id = "SanadPhoneLink";
        Link link;
        public Service() { ServiceName = Id; CanShutdown = true; }
        protected override void OnStart(string[] args)
        {
            link = new Link(Config.Load(Paths.Config), new Log(Paths.Log), Paths.Status);
            link.Start();
        }
        protected override void OnStop() { if (link != null) link.Stop(); }
        protected override void OnShutdown() { OnStop(); }
    }

    static class Paths
    {
        public static readonly string Data = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Sanad Phone Link");
        public static readonly string Program = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Sanad Phone Link");
        public static string Exe { get { return Path.Combine(Program, "SanadPhoneLink.exe"); } }
        public static string Config { get { return Path.Combine(Data, "settings.dat"); } }
        public static string Log { get { return Path.Combine(Data, "log.txt"); } }
        public static string Status { get { return Path.Combine(Data, "status.json"); } }
    }

    static class Setup
    {
        static readonly List<string> report = new List<string>();
        static string folder;
        static bool scripted;      // tests answer by themselves

        static void Line(string t, ConsoleColor c) { Console.ForegroundColor = c; Console.WriteLine(t); Console.ResetColor(); }
        static void Say(string t) { Line(t, ConsoleColor.Gray); report.Add(t); }
        static void Good(string t) { Line(t, ConsoleColor.Green); report.Add(t); }
        static void Bad(string t) { Line(t, ConsoleColor.Yellow); report.Add(t); }
        static void Step(string t) { Console.WriteLine(); Line(t, ConsoleColor.White); report.Add(""); report.Add(t); }
        static string Ask(string t) { Console.Write(t + " "); return (Console.ReadLine() ?? "").Trim(); }
        static bool Yes(string t) { return Ask(t + " (yes / no)").ToLowerInvariant().StartsWith("y"); }

        static string Hidden(string t)
        {
            Console.Write(t + " ");
            if (scripted || Console.IsInputRedirected) return (Console.ReadLine() ?? "").Trim();
            StringBuilder s = new StringBuilder();
            while (true)
            {
                ConsoleKeyInfo k = Console.ReadKey(true);
                if (k.Key == ConsoleKey.Enter) { Console.WriteLine(); return s.ToString().Trim(); }
                if (k.Key == ConsoleKey.Backspace) { if (s.Length > 0) { s.Length--; Console.Write("\b \b"); } continue; }
                if (k.Modifiers == ConsoleModifiers.Control && k.Key == ConsoleKey.V) { string c = Clipboard(); s.Append(c); Console.Write(new string('*', c.Length)); continue; }
                if (!char.IsControl(k.KeyChar)) { s.Append(k.KeyChar); Console.Write("*"); }
            }
        }
        static string Clipboard()
        {
            string text = "";
            Thread t = new Thread(delegate () { try { text = System.Windows.Forms.Clipboard.GetText(); } catch (Exception) { } });
            t.SetApartmentState(ApartmentState.STA); t.Start(); t.Join();
            return text.Trim();
        }
        static bool Admin() { return new WindowsPrincipal(WindowsIdentity.GetCurrent()).IsInRole(WindowsBuiltInRole.Administrator); }

        static int Exec(string file, string args)
        {
            ProcessStartInfo i = new ProcessStartInfo(file, args) { UseShellExecute = false, CreateNoWindow = true, RedirectStandardOutput = true, RedirectStandardError = true };
            using (Process p = Process.Start(i)) { p.OutputDataReceived += delegate { }; p.ErrorDataReceived += delegate { }; p.BeginOutputReadLine(); p.BeginErrorReadLine(); p.WaitForExit(); return p.ExitCode; }
        }

        /// <summary>Which of this computer's addresses the phone system sees, or null when it cannot be reached.</summary>
        static string Reach(string address, int port)
        {
            using (TcpClient t = new TcpClient(AddressFamily.InterNetwork))
            {
                try
                {
                    IAsyncResult a = t.BeginConnect(address, port, null, null);
                    if (!a.AsyncWaitHandle.WaitOne(4000)) return null;
                    t.EndConnect(a);
                    return ((IPEndPoint)t.Client.LocalEndPoint).Address.ToString();
                }
                catch (Exception) { return null; }
            }
        }
        static bool IsApi(Config c)
        {
            try { Pbx p = new Pbx(c); bool yes = p.Answers(); if (yes) c.PbxCert = p.SeenCert; return yes; } catch (Exception) { return false; }
        }

        public static int Run(bool install)
        {
            scripted = !install;
            folder = AppDomain.CurrentDomain.BaseDirectory;
            ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
            Console.Title = "Sanad phone link";
            bool ok = false;
            try { ok = Steps(install); }
            catch (Exception x) { Bad("Stopped: " + x.Message); }
            string file = Path.Combine(folder, "result.txt");
            try { File.WriteAllLines(file, report); Line("\nWhat happened is saved in: " + file, ConsoleColor.Cyan); } catch (Exception) { }
            if (install) { Console.WriteLine("Press Enter to close."); Console.ReadLine(); }
            return ok ? 0 : 1;
        }

        static bool Steps(bool install)
        {
            Line("Sanad phone link setup", ConsoleColor.White);
            report.Add("Sanad phone link setup, " + DateTime.Now.ToString("yyyy-MM-dd HH:mm"));
            string given = Path.Combine(folder, "sanad.json");
            if (!File.Exists(given)) { Bad("The file sanad.json is missing. Copy the whole folder, not only this program."); return false; }
            object settings = Json.Read(File.ReadAllText(given));
            Config c = Config.FromMap(settings);
            string expected = c.PbxCert;
            c.PbxCert = "";

            Step("1 of 5. Finding the phone system");
            string mine = null;
            while (true)
            {
                mine = Reach(c.PbxAddress, c.PbxPort);
                if (mine != null && IsApi(c)) break;
                Bad(c.PbxAddress + (mine == null ? " does not answer from this computer." : " answers, but it is not the phone system."));
                Console.WriteLine("Check that this computer is on the office network, by cable or office Wi-Fi.");
                string other = Ask("Press Enter to try again, or type another address for the phone system:");
                if (other == "stop") return false;
                if (other != "") c.PbxAddress = other;
            }
            Good("Found at " + c.PbxAddress + ".");
            if (expected != "" && expected != c.PbxCert)
            {
                Bad("Its security certificate is not the one seen before. That is normal after an update or a reset of the phone system.");
                if (!Yes("Is this certainly the office phone system?")) return false;
            }

            Step("2 of 5. Letting this computer in");
            Say("This computer's address: " + mine);
            Console.WriteLine("In the phone system open Integrations > API Integration and edit the user \"" + c.PbxUser + "\":");
            Console.WriteLine("   Allowed network:  " + mine + "  with  /32   (take any other address out)");
            Console.WriteLine("   Functions:        System, Calls, Call records, Recordings");
            Console.WriteLine("   FRC access:       off");
            Console.WriteLine("   Enabled:          on");
            Ask("Save it there, then press Enter here.");

            Step("3 of 5. Signing in to the phone system");
            Console.WriteLine("Type or paste the password of the user \"" + c.PbxUser + "\". It stays on this computer, encrypted.");
            Pbx pbx = new Pbx(c);
            object scopes = null;
            for (int wrong = 0; ;)
            {
                if (string.IsNullOrEmpty(c.PbxPassword)) c.PbxPassword = Hidden("Password:");
                if (c.PbxPassword == "") { Bad("No password was typed."); if (scripted) return false; continue; }
                Reply a = pbx.SignIn();
                if (a.Code == 200) { scopes = a.Data; break; }
                Bad("Refused: " + a.Why);
                if (a.Code == 401)
                {
                    c.PbxPassword = "";
                    if (++wrong >= 3) { Bad("Stopped after 3 tries, so the phone system does not lock. Set a new password for the user there, then start again."); return false; }
                    continue;
                }
                if (a.Code == 429) { Bad("Too many wrong passwords. Wait 10 minutes, then start again."); return false; }
                if (Ask("Correct it in the phone system (address " + mine + "), then press Enter to try again.") == "stop") return false;
            }
            Good("Signed in.");

            Step("4 of 5. Checking what it may read");
            List<string> may = Json.List(scopes, "scopes").Select(Convert.ToString).ToList();
            while (!(may.Contains("calls") && may.Contains("cdr") && may.Contains("recordings")))
            {
                Bad("Missing functions: " + string.Join(", ", new[] { "calls|Calls", "cdr|Call records", "recordings|Recordings" }.Where(delegate (string f) { return !may.Contains(f.Split('|')[0]); }).Select(delegate (string f) { return f.Split('|')[1]; })));
                if (Ask("Tick them for this user in the phone system and save, then press Enter.") == "stop") return false;
                may = Json.List(pbx.SignIn().Data, "scopes").Select(Convert.ToString).ToList();
            }
            Good("Calls, call records and recordings: allowed.");
            if (may.Contains("queues")) Say("Queues is ticked too. It is not needed.");
            Clock(pbx, may.Contains("system"), c);
            Totals(pbx);

            Step("5 of 5. Joining it to Sanad");
            Reply hello;
            try { hello = new SanadApi(c).Post("/hello", new Dictionary<string, object>()); }
            catch (Exception x) { Bad("Sanad cannot be reached: " + x.Message); Bad("Check this computer's internet, then start again."); return false; }
            if (hello.Code != 200) { Bad("Sanad says: " + hello.Why); return false; }
            Good("Sanad accepts this computer.");
            if (!install) return true;
            return Install(c, mine);
        }

        static void Clock(Pbx pbx, bool allowed, Config c)
        {
            if (!allowed) { Say("System is not ticked, so the clock was not checked. Qatar time is used."); return; }
            string time = Json.Text(pbx.Get("/system").Data, "time");
            DateTimeOffset t;
            if (!DateTimeOffset.TryParse(time, CultureInfo.InvariantCulture, DateTimeStyles.None, out t)) { Say("The phone system did not give its time. Qatar time is used."); return; }
            c.UtcOffset = (t.Offset < TimeSpan.Zero ? "-" : "+") + t.Offset.ToString("hh\\:mm");
            double minutes = (t.UtcDateTime - DateTime.UtcNow).TotalMinutes;
            if (Math.Abs(minutes) > 3) Bad("The phone system's clock is " + Math.Abs(minutes).ToString("0") + " minutes " + (minutes > 0 ? "ahead" : "behind") + " (time zone " + c.UtcOffset + "). Correct it there, or calls may show at the wrong time.");
            else Good("Clock: right (time zone " + c.UtcOffset + ").");
        }

        /// <summary>Counts only: no names and no customers' numbers go in the result file.</summary>
        static void Totals(Pbx pbx)
        {
            Func<string, object> cdr = delegate (string q)
            {
                Reply r = pbx.Get("/cdr?" + q);
                if (r.Code != 200) throw new Exception("Call records: " + r.Why);
                return r.Data;
            };
            int all = Json.Int(cdr("pageSize=1"), "total");
            Say("Calls kept in the phone system: " + all);
            if (all == 0) return;
            Say("Oldest call: " + Json.Text(Json.List(cdr("pageSize=1&page=" + all), "items").FirstOrDefault(), "start"));
            foreach (int days in new[] { 1, 7, 30 })
            {
                string from = "from=" + DateTime.Now.AddDays(-days).ToString("yyyy-MM-dd") + "&pageSize=1";
                Say("Last " + days + (days == 1 ? " day: " : " days: ") + Json.Int(cdr(from + "&direction=inbound"), "total") + " calls in, "
                    + Json.Int(cdr(from + "&direction=inbound&status=no-answer"), "total") + " of them not answered, " + Json.Int(cdr(from + "&direction=outbound"), "total") + " calls out");
            }
            object[] items = Json.List(cdr("pageSize=500"), "items");
            object[] outside = items.Where(delegate (object i) { return Json.Text(i, "direction") != "internal"; }).ToArray();
            object[] inbound = outside.Where(delegate (object i) { return Json.Text(i, "direction") == "inbound"; }).ToArray();
            object[] answered = outside.Where(delegate (object i) { return Json.Text(i, "status") == "answered"; }).ToArray();
            object[] recorded = answered.Where(delegate (object i) { return Json.Get(i, "recording", "available") as bool? == true; }).ToArray();
            Say("In the newest " + items.Length + " calls:");
            Say("  number called, last 4 digits: " + Tally(inbound, delegate (object i) { string n = Json.Text(i, "to"); return n.Length > 4 ? "..." + n.Substring(n.Length - 4) : n; }));
            Say("  digits in callers' numbers: " + Tally(inbound, delegate (object i) { return Json.Text(i, "from", "number").Length.ToString(); }));
            Say("  digits dialled for calls out: " + Tally(outside.Except(inbound), delegate (object i) { return Json.Text(i, "to").Length.ToString(); }));
            Say("  answered in without an extension (menu or forwarded): " + inbound.Count(delegate (object i) { return Json.Text(i, "status") == "answered" && Json.Text(i, "answeredBy") == ""; }));
            Say("  answered: " + answered.Length + ", with a recording: " + recorded.Length);
            if (recorded.Length < answered.Length) Say("  why the others have none: " + Tally(answered.Except(recorded), delegate (object i) { return Json.Text(i, "recording", "reason"); }));
            if (recorded.Length == 0)
            {
                Bad("No recordings found. Turn recording on for the extensions in the phone system. Only calls after that can be heard.");
                return;
            }
            using (HttpWebResponse w = pbx.Open("/recordings/" + Uri.EscapeDataString(Json.Text(recorded[0], "id")), 30000, 43))
            using (Stream s = w.GetResponseStream())
            {
                byte[] b = new byte[44]; int n = 0, got;
                while (n < 44 && (got = s.Read(b, n, 44 - n)) > 0) n += got;
                bool wav = n >= 22 && Encoding.ASCII.GetString(b, 0, 4) == "RIFF" && Encoding.ASCII.GetString(b, 12, 4) == "fmt ";
                int format = wav ? BitConverter.ToUInt16(b, 20) : -1;
                string line = "Recording check: code " + (int)w.StatusCode + ", format " + (wav ? format.ToString() : "not known");
                if ((int)w.StatusCode < 300 && (format == 1 || format == 6 || format == 7)) Good(line + ". Browsers can play it.");
                else Bad(line + ". Browsers may not play this. Send this result to be looked at.");
            }
        }
        static string Tally(IEnumerable<object> list, Func<object, string> by)
        {
            string t = string.Join(", ", list.GroupBy(by).OrderByDescending(delegate (IGrouping<string, object> g) { return g.Count(); }).Take(8).Select(delegate (IGrouping<string, object> g) { return (g.Key == "" ? "none" : g.Key) + " (" + g.Count() + ")"; }));
            return t == "" ? "none" : t;
        }

        static bool Install(Config c, string mine)
        {
            string me = Assembly.GetExecutingAssembly().Location;
            StopService();
            Directory.CreateDirectory(Paths.Program); Directory.CreateDirectory(Paths.Data);
            // Windows itself, administrators, and the small account the service runs as.
            if (Exec("icacls.exe", "\"" + Paths.Data + "\" /inheritance:r /grant:r *S-1-5-18:(OI)(CI)F *S-1-5-32-544:(OI)(CI)F *S-1-5-19:(OI)(CI)M") != 0) { Bad("The settings folder could not be closed to other users, so nothing was saved."); return false; }
            File.Copy(me, Paths.Exe, true);
            c.Save(Paths.Config);
            if (File.Exists(Paths.Status)) File.Delete(Paths.Status);
            string bin = "binPath= \"\\\"" + Paths.Exe + "\\\"\" start= auto obj= \"NT AUTHORITY\\LocalService\"";
            bool exists = ServiceController.GetServices().Any(delegate (ServiceController s) { return s.ServiceName == Service.Id; });
            if (Exec("sc.exe", (exists ? "config " : "create ") + Service.Id + " " + bin + " DisplayName= \"Sanad phone link\"") != 0) { Bad("Windows did not accept the program as a service."); return false; }
            Exec("sc.exe", "description " + Service.Id + " \"Joins the office phone system to Sanad.\"");
            Exec("sc.exe", "failure " + Service.Id + " reset= 86400 actions= restart/10000/restart/60000/restart/300000");
            using (ServiceController s = new ServiceController(Service.Id)) { s.Start(); s.WaitForStatus(ServiceControllerStatus.Running, TimeSpan.FromSeconds(30)); }
            Console.WriteLine("Starting. The first reading of the call records can take a minute...");
            object st = null;
            for (int i = 0; i < 90; i++)
            {
                Thread.Sleep(1000);
                try { st = Json.Read(File.ReadAllText(Paths.Status)); } catch (Exception) { }
                if (On(st, "live") && On(st, "records") && On(st, "plays")) break;
            }
            Say("Calls now: " + Word(st, "live") + ". Call records: " + Word(st, "records") + ". Recordings: " + Word(st, "plays") + ".");
            if (!(On(st, "live") && On(st, "records") && On(st, "plays"))) { Bad("Not everything started. The reason is in " + Paths.Log); return false; }
            Good("Finished. The office phones are joined to Sanad.");
            Console.WriteLine();
            if (Yes("This computer must stay on and awake. Stop it from sleeping while it is plugged in?"))
            {
                Exec("powercfg.exe", "/change standby-timeout-ac 0"); Exec("powercfg.exe", "/change hibernate-timeout-ac 0");
                Say("Sleep while plugged in: turned off.");
            }
            Console.WriteLine();
            Console.WriteLine("Now sign in to Sanad and phone the office number from your mobile. The card should appear.");
            Console.WriteLine("In the office router, keep the address " + mine + " for this computer, so it never changes.");
            Console.WriteLine("Then delete the setup folder from this computer and the USB stick: it holds the link's key.");
            return true;
        }
        static bool On(object st, string k) { return Json.Get(st, k) as bool? == true; }
        static string Word(object st, string k) { return On(st, k) ? "working" : "not yet"; }

        static void StopService()
        {
            try
            {
                using (ServiceController s = new ServiceController(Service.Id))
                    if (s.Status != ServiceControllerStatus.Stopped) { s.Stop(); s.WaitForStatus(ServiceControllerStatus.Stopped, TimeSpan.FromSeconds(30)); Thread.Sleep(1000); }
            }
            catch (InvalidOperationException) { } // not installed yet
        }
        public static int Remove()
        {
            StopService();
            Exec("sc.exe", "delete " + Service.Id);
            try { if (Directory.Exists(Paths.Data)) Directory.Delete(Paths.Data, true); if (Directory.Exists(Paths.Program)) Directory.Delete(Paths.Program, true); }
            catch (Exception x) { Console.WriteLine("Some files are still there: " + x.Message); }
            Console.WriteLine("The Sanad phone link has been removed. Press Enter to close.");
            Console.ReadLine();
            return 0;
        }
        /// <summary>Asks Windows for permission and starts again with it.</summary>
        public static int Elevated(string args, Func<int> go)
        {
            if (Admin()) return go();
            try { Process.Start(new ProcessStartInfo(Assembly.GetExecutingAssembly().Location, args) { UseShellExecute = true, Verb = "runas" }); return 0; }
            catch (Exception) { Console.WriteLine("Windows permission is needed. Press Enter to close, then start it again and choose Yes."); Console.ReadLine(); return 1; }
        }
    }

    static class Program
    {
        static int Main(string[] args)
        {
            string what = args.Length > 0 ? args[0] : "";
            if (what == "" && !Environment.UserInteractive) { ServiceBase.Run(new Service()); return 0; }
            if (what == "run" && args.Length > 1)
            {
                Link link = new Link(Config.FromMap(Json.Read(File.ReadAllText(args[1]))), new Log(null), null);
                link.Start(); Thread.Sleep(Timeout.Infinite); return 0;
            }
            if (what == "check") return Setup.Run(false);
            if (what == "remove") return Setup.Elevated("remove", Setup.Remove);
            return Setup.Elevated("", delegate { return Setup.Run(true); });
        }
    }
}
