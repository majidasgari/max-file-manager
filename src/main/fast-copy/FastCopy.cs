// Compiled by scripts/build-fast-copy.mjs via csc.exe (ships with Windows 10/11).
// Uses Win32 CopyFile2 with a progress/cancel callback and a native worker thread pool.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

static class FastCopy
{
    private const uint COPYFILE2_CALLBACK_CHUNK_FINISHED = 2;
    private const uint COPYFILE2_PROGRESS_CONTINUE = 0;
    private const uint COPYFILE2_PROGRESS_CANCEL = 1;

    [UnmanagedFunctionPointer(CallingConvention.Winapi)]
    private delegate uint CopyFile2ProgressRoutine(IntPtr pMessage, IntPtr pvCallbackContext);

    [StructLayout(LayoutKind.Sequential)]
    private struct COPYFILE2_EXTENDED_PARAMETERS
    {
        public uint dwSize;
        public uint dwCopyFlags;
        public IntPtr pfCancel;
        public IntPtr pProgressRoutine;
        public IntPtr pvCallbackContext;
    }

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern int CopyFile2(
        string pwszExistingFileName,
        string pwszNewFileName,
        ref COPYFILE2_EXTENDED_PARAMETERS pExtendedParameters);

    private struct TaskItem
    {
        public char Kind;
        public string Src;
        public string Dst;
    }

    private static readonly List<TaskItem> Tasks = new List<TaskItem>();
    private static readonly object OutLock = new object();
    private static bool _checkExists;
    private static int _threads = 8;
    private static int _nextIdx = -1;
    private static volatile bool _paused;
    private static volatile bool _cancelled;
    private static long _bytesPending;

    private static string Unescape(string s)
    {
        if (s.IndexOf('\\') < 0) return s;
        var sb = new StringBuilder(s.Length);
        for (int i = 0; i < s.Length; i++)
        {
            if (s[i] == '\\' && i + 1 < s.Length)
            {
                char c = s[++i];
                if (c == 'n') sb.Append('\n');
                else if (c == 'r') sb.Append('\r');
                else if (c == 't') sb.Append('\t');
                else sb.Append(c);
            }
            else
            {
                sb.Append(s[i]);
            }
        }
        return sb.ToString();
    }

    private static void FlushBytes(bool force)
    {
        long b = Interlocked.Read(ref _bytesPending);
        if (b <= 0) return;
        if (!force && b < (512 << 10)) return;
        b = Interlocked.Exchange(ref _bytesPending, 0);
        if (b > 0)
        {
            lock (OutLock)
            {
                Console.Out.Write("B ");
                Console.Out.WriteLine(b);
                Console.Out.Flush();
            }
        }
    }

    private static void EmitDone(int idx, bool overwrote, long size)
    {
        FlushBytes(true);
        lock (OutLock)
        {
            Console.Out.Write("F ");
            Console.Out.Write(idx);
            Console.Out.Write(overwrote ? " 1 " : " 0 ");
            Console.Out.WriteLine(size);
            Console.Out.Flush();
        }
    }

    private static void EmitErr(int idx, string msg)
    {
        lock (OutLock)
        {
            Console.Out.Write("E ");
            Console.Out.Write(idx);
            Console.Out.Write(' ');
            Console.Out.WriteLine(msg.Replace('\r', ' ').Replace('\n', ' '));
            Console.Out.Flush();
        }
    }

    private static string LongPath(string p)
    {
        if (p.StartsWith(@"\\?\")) return p;
        if (p.StartsWith(@"\\")) return @"\\?\UNC\" + p.Substring(2);
        return @"\\?\" + p;
    }

    private static readonly int ChunkSizeOffset =
        // Type (4) + dwPadding (4) + dwStreamNumber (4) + dwFlags (4) + hSource (ptr) + hDest (ptr) + uliChunkNumber (8)
        8 + 8 + (IntPtr.Size * 2) + 8;

    private static uint OnProgress(IntPtr pMessage, IntPtr pvCallbackContext)
    {
        while (_paused && !_cancelled) Thread.Sleep(50);
        if (_cancelled) return COPYFILE2_PROGRESS_CANCEL;

        uint msgType = (uint)Marshal.ReadInt32(pMessage, 0);
        if (msgType == COPYFILE2_CALLBACK_CHUNK_FINISHED)
        {
            long chunkBytes = Marshal.ReadInt64(pMessage, ChunkSizeOffset);
            if (chunkBytes > 0)
            {
                Interlocked.Add(ref _bytesPending, chunkBytes);
                FlushBytes(false);
            }
        }
        return _cancelled ? COPYFILE2_PROGRESS_CANCEL : COPYFILE2_PROGRESS_CONTINUE;
    }

    private static readonly CopyFile2ProgressRoutine ProgressDelegate = OnProgress;
    private static readonly IntPtr ProgressPtr = Marshal.GetFunctionPointerForDelegate(ProgressDelegate);

    private static void CopyOne(int idx, TaskItem t)
    {
        try
        {
            string src = LongPath(t.Src);
            string dst = LongPath(t.Dst);
            bool replaced = _checkExists && File.Exists(dst);

            long size = 0;
            try { size = new FileInfo(src).Length; } catch { }

            var p = new COPYFILE2_EXTENDED_PARAMETERS
            {
                dwSize = (uint)Marshal.SizeOf(typeof(COPYFILE2_EXTENDED_PARAMETERS)),
                dwCopyFlags = 0,
                pfCancel = IntPtr.Zero,
                pProgressRoutine = ProgressPtr,
                pvCallbackContext = IntPtr.Zero
            };

            int hr = CopyFile2(src, dst, ref p);
            if (hr != 0)
            {
                if (_cancelled) return;
                EmitErr(idx, Marshal.GetExceptionForHR(hr).Message);
                return;
            }
            EmitDone(idx, replaced, size);
        }
        catch (Exception ex)
        {
            if (!_cancelled) EmitErr(idx, ex.Message);
        }
    }

    private static void Worker()
    {
        while (!_cancelled)
        {
            while (_paused && !_cancelled) Thread.Sleep(50);
            if (_cancelled) break;
            int idx = Interlocked.Increment(ref _nextIdx);
            if (idx >= Tasks.Count) break;
            CopyOne(idx, Tasks[idx]);
        }
    }

    private static void ControlLoop()
    {
        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            if (line.Length == 0) continue;
            if (line[0] == 'P') _paused = true;
            else if (line[0] == 'R') _paused = false;
            else if (line[0] == 'C')
            {
                _cancelled = true;
                break;
            }
        }
    }

    static int Main(string[] args)
    {
        Console.InputEncoding = Encoding.UTF8;
        Console.OutputEncoding = Encoding.UTF8;

        for (int i = 0; i < args.Length; i++)
        {
            if (args[i] == "--threads" && i + 1 < args.Length)
            {
                int.TryParse(args[++i], out _threads);
                if (_threads < 1) _threads = 1;
                if (_threads > 32) _threads = 32;
            }
            else if (args[i] == "--check-exists")
            {
                _checkExists = true;
            }
        }

        string line;
        while ((line = Console.In.ReadLine()) != null)
        {
            if (line == "GO") break;
            if (line.Length < 4 || line[1] != '\t') continue;
            int tab2 = line.IndexOf('\t', 2);
            if (tab2 < 0) continue;
            Tasks.Add(new TaskItem
            {
                Kind = line[0],
                Src = Unescape(line.Substring(2, tab2 - 2)),
                Dst = Unescape(line.Substring(tab2 + 1))
            });
        }

        if (Tasks.Count > 0)
        {
            var ctl = new Thread(ControlLoop) { IsBackground = true };
            ctl.Start();

            int n = Math.Min(_threads, Tasks.Count);
            var workers = new Thread[n];
            for (int i = 0; i < n; i++)
            {
                workers[i] = new Thread(Worker);
                workers[i].Start();
            }
            for (int i = 0; i < n; i++) workers[i].Join();
            FlushBytes(true);
        }

        lock (OutLock)
        {
            Console.Out.WriteLine("D");
            Console.Out.Flush();
        }
        return 0;
    }
}
