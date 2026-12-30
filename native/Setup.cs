using System;
using System.IO;
using System.IO.Compression;
using System.Diagnostics;
using System.Reflection;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

[assembly: AssemblyTitle("ProxyFromSubscription Setup")]
[assembly: AssemblyProduct("ProxyFromSubscription")]
[assembly: AssemblyVersion("1.4.0.0")]

internal static class Setup {
    const string Title = "ProxyFromSubscription";
    const string Host = "org.proxyfromsubscription.xray";
    const string XrayHash = "AE822A90C80378365C4656B6606B3F226D36AA7CD4C1255C37FB8F031FCAB3EB";
    static readonly string[] Browsers = { @"Google\Chrome", @"Microsoft\Edge", "Mozilla" };
    static readonly string Root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), Title, "App");
    static readonly UTF8Encoding Utf8 = new UTF8Encoding(false);

    static string Key(string browser) {
        return @"Software\" + browser + @"\NativeMessagingHosts\" + Host;
    }

    static string Manifest(string root, string browser) {
        return Path.Combine(root, "native", "bin", browser == "Mozilla" ? "firefox.json" : "chrome.json");
    }

    // Chromium получает ID распакованного расширения из абсолютного пути UTF-16LE.
    static string ExtensionId(string root) {
        string path = Path.Combine(root, "dist", "chrome");
        var id = new StringBuilder();
        using (var sha = SHA256.Create()) {
            var hash = sha.ComputeHash(Encoding.Unicode.GetBytes(path));
            for (int i = 0; i < 16; i++) {
                id.Append((char)('a' + (hash[i] >> 4)));
                id.Append((char)('a' + (hash[i] & 15)));
            }
        }
        return id.ToString();
    }

    static void WriteManifests(string root) {
        string exe = Path.Combine(root, "native", "bin", "ProxyHost.exe");
        var json = new JavaScriptSerializer();
        File.WriteAllText(Manifest(root, "Google\\Chrome"), json.Serialize(new {
            name=Host, description=Title, path=exe, type="stdio",
            allowed_origins=new[]{"chrome-extension://" + ExtensionId(root) + "/"}
        }), Utf8);
        File.WriteAllText(Manifest(root, "Mozilla"), json.Serialize(new {
            name=Host, description=Title, path=exe, type="stdio",
            allowed_extensions=new[]{"proxy-from-subscription@local.extension"}
        }), Utf8);
    }

    static void Extract(string root) {
        using (var stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("windows.zip"))
        using (var zip = new ZipArchive(stream, ZipArchiveMode.Read)) {
            foreach (var entry in zip.Entries) {
                string path = Path.GetFullPath(Path.Combine(root, entry.FullName));
                if (!path.StartsWith(root + "\\", StringComparison.OrdinalIgnoreCase))
                    throw new InvalidDataException("Недопустимый путь в архиве.");
                Directory.CreateDirectory(Path.GetDirectoryName(path));
                using (var source = entry.Open())
                using (var target = File.Create(path)) source.CopyTo(target);
            }
        }
        using (var stream = File.OpenRead(Path.Combine(root, "native", "bin", "xray.exe")))
        using (var sha = SHA256.Create()) {
            if (BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "") != XrayHash)
                throw new InvalidDataException("Ошибка проверки SHA-256 для Xray.");
        }
        WriteManifests(root);
    }

    static void CheckRegistration() {
        foreach (var browser in Browsers) {
            using (var key = Registry.CurrentUser.OpenSubKey(Key(browser))) {
                if (key != null && !String.Equals(key.GetValue("") as string, Manifest(Root,browser), StringComparison.OrdinalIgnoreCase))
                    throw new InvalidOperationException("Уже зарегистрирован компонент из другой папки. Для переноса сначала выполните .\\native\\install.ps1 -Uninstall в старой папке.");
            }
        }
    }

    [STAThread]
    static int Main(string[] args) {
        // Проверка сборки без диалогов и без записи в реестр.
        if (args.Length == 1 && args[0] == "--verify") {
            try {
                string temp = Path.Combine(Path.GetTempPath(), "PFS-" + Guid.NewGuid().ToString("N"));
                Extract(temp);
                Console.WriteLine(temp);
                return 0;
            } catch { return 1; }
        }
        Application.EnableVisualStyles();
        try {
            CheckRegistration();
            if (MessageBox.Show("Установить расширение и Xray для текущего пользователя?\n\n" +
                Root + "\n\nБудет зарегистрирован локальный компонент Chrome, Edge и Firefox. Системный прокси останется без изменений.",
                Title, MessageBoxButtons.OKCancel, MessageBoxIcon.Information) != DialogResult.OK) return 0;
            Extract(Root);
            foreach (var browser in Browsers) {
                using (var key = Registry.CurrentUser.CreateSubKey(Key(browser)))
                    key.SetValue("", Manifest(Root, browser), RegistryValueKind.String);
            }
            string dist = Path.Combine(Root, "dist");
            MessageBox.Show("Компонент Xray установлен. Осталось добавить расширение в браузер.\n\n" +
                "Chrome или Edge: откройте chrome://extensions/ или edge://extensions/, включите режим разработчика и выберите «Загрузить распакованное расширение» → папка chrome.\n\n" +
                "Firefox: откройте about:debugging#/runtime/this-firefox и загрузите firefox\\manifest.json как временное дополнение.\n\n" +
                "После нажатия ОК откроется папка с обеими сборками.\n" + dist, Title, MessageBoxButtons.OK, MessageBoxIcon.Information);
            Process.Start(new ProcessStartInfo {FileName=dist, UseShellExecute=true});
            return 0;
        } catch (Exception e) {
            MessageBox.Show(e.Message, Title, MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}
