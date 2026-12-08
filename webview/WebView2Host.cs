// WebView2Host —— AutoLearn v2.0 界面壳（备用方案源码）
// 说明：当前发布版直接调用 WebView2 Evergreen 运行时 msedgewebview2.exe --app 开窗（见 src/ui.js），
//       无需编译。此文件是"真嵌入 WebView2 控件"的 WinForms 宿主源码，留作后续升级。
//       在装有 .NET Framework 4 编译器的机器上，进入本目录执行：
//   csc /nologo /target:winexe /platform:x64 /out:WebView2Host.exe ^
//     /r:Microsoft.Web.WebView2.Core.dll /r:Microsoft.Web.WebView2.WinForms.dll WebView2Host.cs
// （需同目录放置 WebView2 SDK 1.0.4370.26 的两个托管 DLL 与 x64 WebView2Loader.dll）
using System;
using System.IO;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        // --check：只探测 Evergreen 运行时是否可用
        if (args.Length == 1 && args[0] == "--check")
        {
            try
            {
                Console.WriteLine(CoreWebView2Environment.GetAvailableBrowserVersionString());
                return 0;
            }
            catch (Exception e)
            {
                Console.WriteLine("NO_RUNTIME " + e.Message);
                return 2;
            }
        }

        // 其余参数：第一个非 -- 开头的当作 URL
        string url = "http://127.0.0.1:17380/";
        foreach (var a in args)
        {
            if (a != null && !a.StartsWith("--") && a.Length > 0) { url = a; break; }
        }

        try
        {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            var exeDir = AppDomain.CurrentDomain.BaseDirectory;
            var root = Path.GetFullPath(Path.Combine(exeDir, ".."));
            var dataDir = Path.Combine(root, "webview2-data");
            Directory.CreateDirectory(dataDir);

            var form = new Form
            {
                Text = "AutoLearn",
                Width = 1220,
                Height = 840,
                StartPosition = FormStartPosition.CenterScreen,
                MinimumSize = new System.Drawing.Size(980, 660)
            };
            var iconPath = Path.Combine(root, "assets", "icon.ico");
            if (File.Exists(iconPath)) { try { form.Icon = new System.Drawing.Icon(iconPath); } catch { } }

            var wv = new WebView2 { Dock = DockStyle.Fill };
            form.Controls.Add(wv);
            form.Load += async (s, e) =>
            {
                try
                {
                    var env = await CoreWebView2Environment.CreateAsync(null, dataDir);
                    await wv.EnsureCoreWebView2Async(env);
                    // 页面里点「退出」会调用 window.close()，这里同步关窗
                    wv.CoreWebView2.WindowCloseRequested += (s2, e2) => form.Close();
                    wv.CoreWebView2.Settings.AreDefaultContextMenusEnabled = true;
                    wv.CoreWebView2.Settings.IsZoomControlEnabled = true;
                    wv.CoreWebView2.Settings.IsStatusBarEnabled = false;
                    wv.Source = new Uri(url);
                }
                catch (Exception ex)
                {
                    MessageBox.Show("WebView2 初始化失败：\n" + ex.Message +
                        "\n\n可到 https://developer.microsoft.com/microsoft-edge/webview2/ 安装 Evergreen 运行时，" +
                        "或改用 AutoLearn-cli.exe --ui（回退 Edge 模式）。",
                        "AutoLearn", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                    form.Close();
                }
            };

            Application.Run(form);
            return 0;
        }
        catch (Exception ex)
        {
            MessageBox.Show(ex.Message, "AutoLearn", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
