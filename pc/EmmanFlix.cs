// EmmanFlix para PC (Windows) — launcher nativo do app.
//
// Abre o EmmanFlix em uma janela própria (modo aplicativo do Microsoft Edge ou
// do Google Chrome, com perfil separado e sem barra de endereço). Se o servidor
// local (http://127.0.0.1:3000) não estiver rodando, sobe o `node server.js`
// do projeto automaticamente (na mesma pasta do .exe ou na pasta do projeto) e
// encerra esse servidor quando a janela é fechada. Se o servidor já estiver no
// ar (por exemplo pelo supervisor), só abre a janela — e não mexe nele.
//
// Configuração: %APPDATA%\EmmanFlix\config.txt (url = ...)
// Argumentos:   --url=http://...   (ou variável de ambiente EMMANFLIX_URL)
// Compilar com: pc\build-pc.ps1  (csc.exe do .NET Framework 4.x, C# 5)

using System;
using System.Diagnostics;
using System.IO;
using System.Management;
using System.Net;
using System.Text;
using System.Threading;
using System.Windows.Forms;

[assembly: System.Reflection.AssemblyTitle("EmmanFlix")]
[assembly: System.Reflection.AssemblyProduct("EmmanFlix")]
[assembly: System.Reflection.AssemblyCompany("EmmanFlix")]
[assembly: System.Reflection.AssemblyDescription("EmmanFlix — streaming pessoal (app para PC em janela própria)")]
[assembly: System.Reflection.AssemblyVersion("1.0.0.0")]
[assembly: System.Reflection.AssemblyFileVersion("1.0.0.0")]

namespace EmmanFlixPC
{
    internal static class Program
    {
        private const string AppName = "EmmanFlix";
        private const string DefaultLocalUrl = "http://127.0.0.1:3000";
        private const string PublicUrl = "https://emmanflix.squareweb.app";
        // Pasta do projeto usada como reserva quando o .exe está fora do repositório
        // (ex.: atalho/cópia na Área de Trabalho).
        private const string ProjectDirFallback = @"C:\Users\emmanuel\cinelivre";
        private const int HealthTimeoutMs = 900;
        private const int ServerStartTimeoutMs = 25000;
        private static readonly object LogLock = new object();

        [STAThread]
        private static int Main(string[] args)
        {
            try
            {
                return Run(args);
            }
            catch (Exception ex)
            {
                try
                {
                    MessageBox.Show("Não foi possível abrir o EmmanFlix:\n\n" + ex.Message,
                        AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                }
                catch { }
                return 1;
            }
        }

        private static int Run(string[] args)
        {
            string dataDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), AppName);
            string configDir = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), AppName);
            try { Directory.CreateDirectory(dataDir); } catch { }
            try { Directory.CreateDirectory(configDir); } catch { }
            string configFile = Path.Combine(configDir, "config.txt");
            EnsureConfig(configFile);

            string url = NormalizeUrl(FirstNonEmpty(
                GetUrlArg(args),
                Environment.GetEnvironmentVariable("EMMANFLIX_URL"),
                ReadConfig(configFile, "url"),
                DefaultLocalUrl));
            bool local = IsLocal(url);
            Process server = null;

            if (local && !IsHealthy(url))
            {
                server = TryStartLocalServer(url, dataDir);
                if (server != null && !WaitForHealth(url, server, ServerStartTimeoutMs))
                {
                    KillQuiet(server);
                    server = null;
                }
                if (!IsHealthy(url))
                {
                    DialogResult r = MessageBox.Show(
                        "O servidor local do EmmanFlix não respondeu em " + url + ".\n\n" +
                        "Abrir a versão online (" + PublicUrl + ")?\n\n" +
                        "Para usar outro endereço, rode com --url=http://... ou edite:\n" + configFile,
                        AppName, MessageBoxButtons.YesNo, MessageBoxIcon.Question);
                    if (r != DialogResult.Yes)
                    {
                        KillQuiet(server);
                        return 2;
                    }
                    url = PublicUrl;
                    local = false;
                }
            }

            string browser = FindBrowser();
            if (browser == null)
            {
                // Sem Edge/Chrome: abre no navegador padrão do Windows.
                try
                {
                    Process.Start(url);
                }
                catch (Exception ex)
                {
                    MessageBox.Show("Não foi possível abrir o navegador:\n\n" + ex.Message,
                        AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                    KillQuiet(server);
                    return 3;
                }
                KillQuiet(server);
                return 0;
            }

            string profileDir = Path.Combine(dataDir, "Browser");
            try { Directory.CreateDirectory(profileDir); } catch { }
            Process app;
            try
            {
                app = Process.Start(BuildStartInfo(browser, url, profileDir));
            }
            catch (Exception ex)
            {
                MessageBox.Show("Não foi possível abrir a janela do EmmanFlix:\n\n" + ex.Message,
                    AppName, MessageBoxButtons.OK, MessageBoxIcon.Error);
                KillQuiet(server);
                return 4;
            }
            AppendLog(Path.Combine(dataDir, "app.log"),
                "[app] janela aberta em " + browser + " para " + url + (server != null ? " (servidor local iniciado pelo app)" : ""));
            WaitForWindowClose(app, browser, profileDir);
            if (local)
            {
                // Se o servidor foi iniciado por este app, encerra junto com a janela.
                KillQuiet(server);
                AppendLog(Path.Combine(dataDir, "app.log"), "[app] janela fechada; servidor local encerrado");
            }
            return 0;
        }

        // ------------------------------------------------------------------
        // URL / configuração
        // ------------------------------------------------------------------

        private static string GetUrlArg(string[] args)
        {
            if (args == null) return null;
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i] ?? "";
                if (a.StartsWith("--url=", StringComparison.OrdinalIgnoreCase))
                {
                    string v = a.Substring(6).Trim();
                    if (v.Length > 0) return v;
                }
                else if (a.Equals("--url", StringComparison.OrdinalIgnoreCase) && i + 1 < args.Length)
                {
                    return (args[i + 1] ?? "").Trim();
                }
            }
            return null;
        }

        private static string FirstNonEmpty(params string[] values)
        {
            foreach (string v in values)
            {
                if (!string.IsNullOrEmpty(v) && v.Trim().Length > 0) return v.Trim();
            }
            return "";
        }

        private static string NormalizeUrl(string raw)
        {
            string s = (raw ?? "").Trim();
            if (s.Length == 0) s = DefaultLocalUrl;
            if (s.IndexOf("://", StringComparison.Ordinal) < 0)
            {
                bool localish = s.StartsWith("localhost", StringComparison.OrdinalIgnoreCase)
                    || s.StartsWith("127.", StringComparison.Ordinal)
                    || s.StartsWith("192.168.", StringComparison.Ordinal)
                    || s.StartsWith("10.", StringComparison.Ordinal)
                    || s.IndexOf('.') < 0;
                s = (localish ? "http://" : "https://") + s;
            }
            return s;
        }

        private static bool IsLocal(string url)
        {
            try
            {
                Uri u = new Uri(url);
                if (u.IsLoopback) return true;
                string h = u.Host.ToLowerInvariant();
                return h == "localhost" || h == "127.0.0.1" || h == "::1";
            }
            catch
            {
                return false;
            }
        }

        private static void EnsureConfig(string path)
        {
            try
            {
                if (File.Exists(path)) return;
                File.WriteAllText(path,
                    "# EmmanFlix para PC\r\n" +
                    "# url = endereço do servidor EmmanFlix usado pelo app.\r\n" +
                    "# Em branco/ausente: servidor local do PC (http://127.0.0.1:3000),\r\n" +
                    "# iniciado automaticamente se estiver parado.\r\n" +
                    "# Para usar o servidor online: url=" + PublicUrl + "\r\n" +
                    "url=" + DefaultLocalUrl + "\r\n",
                    new UTF8Encoding(false));
            }
            catch { }
        }

        private static string ReadConfig(string path, string key)
        {
            try
            {
                if (!File.Exists(path)) return null;
                foreach (string raw in File.ReadAllLines(path))
                {
                    string line = raw.Trim();
                    if (line.Length == 0 || line.StartsWith("#")) continue;
                    int eq = line.IndexOf('=');
                    if (eq <= 0) continue;
                    if (line.Substring(0, eq).Trim().Equals(key, StringComparison.OrdinalIgnoreCase))
                    {
                        string value = line.Substring(eq + 1).Trim();
                        // Ignora o exemplo comentado que aparece sem "#".
                        if (value.Length > 0) return value;
                    }
                }
            }
            catch { }
            return null;
        }

        // ------------------------------------------------------------------
        // Saúde do servidor
        // ------------------------------------------------------------------

        private static bool IsHealthy(string baseUrl)
        {
            HttpWebResponse resp = null;
            try
            {
                HttpWebRequest req = (HttpWebRequest)WebRequest.Create(baseUrl.TrimEnd('/') + "/api/health");
                req.Method = "GET";
                req.Timeout = HealthTimeoutMs;
                req.ReadWriteTimeout = HealthTimeoutMs;
                req.Proxy = null;
                req.KeepAlive = false;
                req.AllowAutoRedirect = false;
                req.UserAgent = "EmmanFlixPC/1.0";
                resp = (HttpWebResponse)req.GetResponse();
                if ((int)resp.StatusCode != 200) return false;
                using (Stream s = resp.GetResponseStream())
                using (StreamReader sr = new StreamReader(s, Encoding.UTF8))
                {
                    string body = sr.ReadToEnd();
                    return body.IndexOf("\"ok\":true", StringComparison.OrdinalIgnoreCase) >= 0;
                }
            }
            catch
            {
                return false;
            }
            finally
            {
                if (resp != null)
                {
                    try { resp.Close(); } catch { }
                }
            }
        }

        private static bool WaitForHealth(string url, Process server, int timeoutMs)
        {
            for (int waited = 0; waited < timeoutMs; waited += 250)
            {
                if (IsHealthy(url)) return true;
                try
                {
                    if (server != null && server.HasExited) return false;
                }
                catch { }
                Thread.Sleep(250);
            }
            return IsHealthy(url);
        }

        // ------------------------------------------------------------------
        // Servidor local (node server.js)
        // ------------------------------------------------------------------

        private static string FindProjectDir()
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory;
            if (!string.IsNullOrEmpty(exeDir)) exeDir = exeDir.TrimEnd('\\');
            string parent = "";
            string grandParent = "";
            try { parent = Path.GetDirectoryName(exeDir) ?? ""; } catch { }
            try { grandParent = parent.Length > 0 ? (Path.GetDirectoryName(parent) ?? "") : ""; } catch { }
            string[] candidates = new string[] { exeDir, parent, grandParent, ProjectDirFallback };
            foreach (string dir in candidates)
            {
                if (string.IsNullOrEmpty(dir)) continue;
                try
                {
                    if (File.Exists(Path.Combine(dir, "server.js"))) return dir;
                }
                catch { }
            }
            return null;
        }

        private static string FindNode()
        {
            string pathVar = Environment.GetEnvironmentVariable("PATH") ?? "";
            foreach (string part in pathVar.Split(';'))
            {
                string dir = part.Trim().Trim('"');
                if (dir.Length == 0) continue;
                try
                {
                    string cand = Path.Combine(dir, "node.exe");
                    if (File.Exists(cand)) return cand;
                }
                catch { }
            }
            string pf = Environment.GetEnvironmentVariable("ProgramFiles") ?? @"C:\Program Files";
            string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? @"C:\Program Files (x86)";
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] known = new string[]
            {
                Path.Combine(pf, @"nodejs\node.exe"),
                Path.Combine(pf86, @"nodejs\node.exe"),
                Path.Combine(local, @"Programs\nodejs\node.exe")
            };
            foreach (string k in known)
            {
                if (File.Exists(k)) return k;
            }
            return null;
        }

        private static Process TryStartLocalServer(string url, string dataDir)
        {
            string logPath = Path.Combine(dataDir, "server.log");
            try
            {
                string projectDir = FindProjectDir();
                if (projectDir == null)
                {
                    AppendLog(logPath, "[app] server.js não encontrado perto do executável nem em " + ProjectDirFallback);
                    return null;
                }
                string node = FindNode();
                if (node == null)
                {
                    AppendLog(logPath, "[app] node.exe não encontrado no PATH nem em Program Files");
                    return null;
                }
                try
                {
                    FileInfo fi = new FileInfo(logPath);
                    if (fi.Exists && fi.Length > 1024 * 1024)
                    {
                        File.Copy(logPath, Path.Combine(dataDir, "server.old.log"), true);
                        File.Delete(logPath);
                    }
                }
                catch { }

                int port = 0;
                try
                {
                    Uri u = new Uri(url);
                    port = u.Port;
                }
                catch { }

                ProcessStartInfo psi = new ProcessStartInfo(node, "server.js");
                psi.WorkingDirectory = projectDir;
                psi.UseShellExecute = false;
                psi.CreateNoWindow = true;
                psi.RedirectStandardOutput = true;
                psi.RedirectStandardError = true;
                psi.StandardOutputEncoding = Encoding.UTF8;
                psi.StandardErrorEncoding = Encoding.UTF8;
                if (port > 0)
                {
                    try { psi.EnvironmentVariables["PORT"] = port.ToString(); } catch { }
                }
                AppendLog(logPath, "[app] iniciando servidor local: \"" + node + "\" server.js em " + projectDir
                    + (port > 0 ? " (porta " + port + ")" : ""));

                Process p = new Process();
                p.StartInfo = psi;
                p.OutputDataReceived += delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data != null) AppendLog(logPath, e.Data);
                };
                p.ErrorDataReceived += delegate(object s, DataReceivedEventArgs e)
                {
                    if (e.Data != null) AppendLog(logPath, e.Data);
                };
                if (!p.Start()) return null;
                p.BeginOutputReadLine();
                p.BeginErrorReadLine();
                return p;
            }
            catch (Exception ex)
            {
                AppendLog(logPath, "[app] falha ao iniciar o servidor local: " + ex.Message);
                return null;
            }
        }

        private static void KillQuiet(Process p)
        {
            if (p == null) return;
            try
            {
                if (!p.HasExited)
                {
                    p.Kill();
                    p.WaitForExit(3000);
                }
            }
            catch { }
            try { p.Dispose(); } catch { }
        }

        private static void AppendLog(string path, string line)
        {
            try
            {
                lock (LogLock)
                {
                    File.AppendAllText(path,
                        DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + line + "\r\n",
                        Encoding.UTF8);
                }
            }
            catch { }
        }

        // ------------------------------------------------------------------
        // Janela do app (Edge/Chrome em modo --app com perfil próprio)
        // ------------------------------------------------------------------

        private static string FindBrowser()
        {
            string pf = Environment.GetEnvironmentVariable("ProgramFiles") ?? @"C:\Program Files";
            string pf86 = Environment.GetEnvironmentVariable("ProgramFiles(x86)") ?? @"C:\Program Files (x86)";
            string local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
            string[] candidates = new string[]
            {
                Path.Combine(pf86, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(local, @"Microsoft\Edge\Application\msedge.exe"),
                Path.Combine(pf, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(pf86, @"Google\Chrome\Application\chrome.exe"),
                Path.Combine(local, @"Google\Chrome\Application\chrome.exe")
            };
            foreach (string c in candidates)
            {
                if (File.Exists(c)) return c;
            }
            return null;
        }

        private static ProcessStartInfo BuildStartInfo(string browser, string url, string profileDir)
        {
            StringBuilder a = new StringBuilder();
            a.Append("--app=").Append(url).Append(' ');
            a.Append("--user-data-dir=\"").Append(profileDir).Append("\" ");
            a.Append("--window-size=1440,900 --no-first-run --no-default-browser-check ");
            a.Append("--disable-features=msEdgeFirstRunExperience ");
            a.Append("--disable-background-mode ");
            a.Append("--autoplay-policy=no-user-gesture-required");
            string extra = Environment.GetEnvironmentVariable("EMMANFLIX_BROWSER_ARGS");
            if (!string.IsNullOrEmpty(extra)) a.Append(' ').Append(extra);
            ProcessStartInfo psi = new ProcessStartInfo(browser, a.ToString());
            psi.UseShellExecute = false;
            return psi;
        }

        /// <summary>
        /// Espera a janela do app fechar. O Edge/Chrome pode abrir a janela em outro
        /// processo e encerrar na hora o processo que foi iniciado; por isso, depois que
        /// o processo iniciado termina, confere se ainda existe algum processo do
        /// navegador usando o perfil do app (consulta via WMI).
        /// </summary>
        private static void WaitForWindowClose(Process app, string browser, string profileDir)
        {
            if (app != null)
            {
                try { app.WaitForExit(); } catch { }
                try { app.Dispose(); } catch { }
            }
            string browserName = Path.GetFileNameWithoutExtension(browser);
            Thread.Sleep(900);
            while (true)
            {
                if (HasBrowserWithProfile(browserName, profileDir))
                {
                    Thread.Sleep(1000);
                    continue;
                }
                // Segunda checagem: evita encerrar o servidor no intervalo entre o
                // processo inicial sair e a janela do navegador começar.
                Thread.Sleep(800);
                if (!HasBrowserWithProfile(browserName, profileDir)) return;
                Thread.Sleep(400);
            }
        }

        private static bool HasBrowserWithProfile(string browserName, string profileDir)
        {
            try
            {
                string query = "SELECT ProcessId, CommandLine FROM Win32_Process WHERE Name='"
                    + browserName.Replace("'", "") + ".exe'";
                using (ManagementObjectSearcher searcher = new ManagementObjectSearcher(query))
                using (ManagementObjectCollection results = searcher.Get())
                {
                    foreach (ManagementObject mo in results)
                    {
                        try
                        {
                            string cmd = mo["CommandLine"] as string;
                            if (!string.IsNullOrEmpty(cmd)
                                && cmd.IndexOf(profileDir, StringComparison.OrdinalIgnoreCase) >= 0)
                            {
                                return true;
                            }
                        }
                        finally
                        {
                            try { mo.Dispose(); } catch { }
                        }
                    }
                }
            }
            catch { }
            return false;
        }
    }
}
