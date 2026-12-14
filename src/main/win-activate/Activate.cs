// Raises one window above whatever has the foreground — the answer to Windows' foreground lock.
//
// A process that was not started by the foreground app may not call SetForegroundWindow: the call
// silently fails and the window stays behind (that is what happened to a second launch of Max. File
// Manager from the shell). Attaching to the foreground thread's input queue lifts the restriction,
// and retrying a few times wins the race against the app that still holds the foreground.
//
// Built by scripts/build-activate.mjs into out/main/MfmActivate.exe (csc.exe of the .NET Framework,
// no SDK). Usage:
//   MfmActivate.exe --hwnd 123456      raise that window (decimal or 0x hex)
//   MfmActivate.exe --focus Max. File Manager.exe   raise the visible window of another process
using System;
using System.Diagnostics;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

internal static class Activate
{
    [DllImport("user32.dll")] private static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] private static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] private static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] private static extern IntPtr GetWindowThreadProcessId(IntPtr h, out int pid);
    [DllImport("user32.dll")] private static extern bool AttachThreadInput(IntPtr a, IntPtr b, bool f);
    [DllImport("kernel32.dll")] private static extern IntPtr GetCurrentThreadId();
    [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] private static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetWindowText(IntPtr h, StringBuilder sb, int n);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] private static extern int GetClassName(IntPtr h, StringBuilder sb, int n);
    private delegate bool EnumProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] private static extern bool EnumWindows(EnumProc cb, IntPtr l);

    private static void Raise(IntPtr target)
    {
        // SW_RESTORE would un-maximize a maximized window; only a minimized one needs it
        ShowWindow(target, IsIconic(target) ? 9 : 5);
        IntPtr fg = GetForegroundWindow();
        int pid;
        IntPtr fgThread = GetWindowThreadProcessId(fg, out pid);
        IntPtr me = GetCurrentThreadId();
        bool attached = AttachThreadInput(me, fgThread, true);
        BringWindowToTop(target);
        SetForegroundWindow(target);
        if (attached) AttachThreadInput(me, fgThread, false);
    }

    private static IntPtr FindWindowOf(string exeName)
    {
        int myPid = Process.GetCurrentProcess().Id;
        string wanted = Path.GetFileNameWithoutExtension(exeName);
        IntPtr best = IntPtr.Zero;
        EnumWindows((h, l) =>
        {
            if (!IsWindowVisible(h)) return true;
            var cls = new StringBuilder(64);
            GetClassName(h, cls, cls.Capacity);
            if (cls.ToString() != "Chrome_WidgetWin_1") return true;
            int pid;
            GetWindowThreadProcessId(h, out pid);
            if (pid == myPid) return true;
            try
            {
                Process p = Process.GetProcessById(pid);
                if (!string.Equals(p.ProcessName, wanted, StringComparison.OrdinalIgnoreCase)) return true;
            }
            catch { return true; }
            var title = new StringBuilder(256);
            GetWindowText(h, title, title.Capacity);
            if (title.Length > 0) { best = h; return false; }
            if (best == IntPtr.Zero) best = h;
            return true;
        }, IntPtr.Zero);
        return best;
    }

    private static int Main(string[] args)
    {
        IntPtr target = IntPtr.Zero;
        string byName = null;
        for (int i = 0; i < args.Length - 1; i++)
        {
            if (args[i] == "--hwnd") target = new IntPtr(args[i + 1].StartsWith("0x") || args[i + 1].StartsWith("0X")
                ? Convert.ToInt64(args[i + 1].Substring(2), 16)
                : long.Parse(args[i + 1]));
            else if (args[i] == "--focus") byName = args[i + 1];
        }

        // Keep at it for a few seconds and only stop once we have held the foreground briefly:
        // the app that launched us (a browser, the shell) can take it back right after we win it.
        int stable = 0;
        for (int attempt = 0; attempt < 60; attempt++)
        {
            if (target == IntPtr.Zero && byName != null) target = FindWindowOf(byName);
            if (target != IntPtr.Zero)
            {
                if (GetForegroundWindow() == target)
                {
                    stable++;
                    if (stable >= 10) return 0; // ~0.8 s of uninterrupted foreground
                }
                else
                {
                    stable = 0;
                    Raise(target);
                }
            }
            Thread.Sleep(80);
        }
        return 1;
    }
}
