// Windows «Show in folder» stand-in for Max. File Manager.
//
// Browsers and editors call SHOpenFolderAndSelectItems(folder, file). Windows first runs the
// folder's default verb (`Max. File Manager.exe "%1"`), so the app only receives the folder, and
// then looks the opened window up in the shell window list (IShellWindows): it asks it through
// IServiceProvider for its IShellView and calls IShellView::SelectItem for the file. Explorer is
// that window normally; a third-party app normally has none, so the call waits 20 s, fails with
// E_ABORT and nothing is selected.
//
// This tiny helper is a hidden stand-in for that window. It registers itself for one folder,
// answers the caller's QueryService with a raw IShellView vtable (a managed CCW returned through
// QueryService crashes CLR's COM marshaller), and prints every selected path to stdout so the app
// can select and scroll to it. It lives for a few seconds at most and never shows a window.
//
// Built by scripts/build-reveal.mjs with the csc.exe that ships with the .NET Framework.
using System;
using System.Collections.Generic;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

[ComImport, Guid("00020400-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IDispatch
{
    [PreserveSig] int GetTypeInfoCount(out uint pctinfo);
    [PreserveSig] int GetTypeInfo(uint iTInfo, uint lcid, IntPtr ppTInfo);
    [PreserveSig] int GetIDsOfNames(ref Guid riid, [MarshalAs(UnmanagedType.LPArray, ArraySubType = UnmanagedType.LPWStr)] string[] rgszNames, uint cNames, uint lcid, [Out] int[] rgDispId);
    [PreserveSig] int Invoke(int dispIdMember, ref Guid riid, uint lcid, ushort wFlags, IntPtr pDispParams, IntPtr pVarResult, IntPtr pExcepInfo, out uint puArgErr);
}

// The vtable order is the documented dual-interface order (IWebBrowser then IWebBrowserApp).
// Only get_HWND and get_Document are called by the shell lookup, but keeping all slots present
// means a caller that asks further never runs off the vtable.
[ComImport, Guid("0002DF05-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IWebBrowserApp
{
    [PreserveSig] int GetTypeInfoCount(out uint pctinfo);
    [PreserveSig] int GetTypeInfo(uint iTInfo, uint lcid, IntPtr ppTInfo);
    [PreserveSig] int GetIDsOfNames(ref Guid riid, [MarshalAs(UnmanagedType.LPArray, ArraySubType = UnmanagedType.LPWStr)] string[] rgszNames, uint cNames, uint lcid, [Out] int[] rgDispId);
    [PreserveSig] int Invoke(int dispIdMember, ref Guid riid, uint lcid, ushort wFlags, IntPtr pDispParams, IntPtr pVarResult, IntPtr pExcepInfo, out uint puArgErr);
    [PreserveSig] int GoBack();
    [PreserveSig] int GoForward();
    [PreserveSig] int GoHome();
    [PreserveSig] int GoSearch();
    [PreserveSig] int Navigate([MarshalAs(UnmanagedType.BStr)] string URL, IntPtr Flags, IntPtr TargetFrameName, IntPtr PostData, IntPtr Headers);
    [PreserveSig] int Refresh();
    [PreserveSig] int Refresh2(IntPtr Level);
    [PreserveSig] int Stop();
    [PreserveSig] int get_Application(out IntPtr ppDisp);
    [PreserveSig] int get_Parent(out IntPtr ppDisp);
    [PreserveSig] int get_Container(out IntPtr ppDisp);
    [PreserveSig] int get_Document(out IntPtr ppDisp);
    [PreserveSig] int get_TopLevelContainer(out short pBool);
    [PreserveSig] int get_Type(out IntPtr Type);
    [PreserveSig] int get_Left(out int pl);
    [PreserveSig] int put_Left(int Left);
    [PreserveSig] int get_Top(out int pl);
    [PreserveSig] int put_Top(int Top);
    [PreserveSig] int get_Width(out int pl);
    [PreserveSig] int put_Width(int Width);
    [PreserveSig] int get_Height(out int pl);
    [PreserveSig] int put_Height(int Height);
    [PreserveSig] int get_LocationName(out IntPtr LocationName);
    [PreserveSig] int get_LocationURL(out IntPtr LocationURL);
    [PreserveSig] int get_Busy(out short pBool);
    [PreserveSig] int Quit();
    [PreserveSig] int ClientToWindow(ref int pcx, ref int pcy);
    [PreserveSig] int PutProperty([MarshalAs(UnmanagedType.BStr)] string Property, IntPtr vtValue);
    [PreserveSig] int GetProperty([MarshalAs(UnmanagedType.BStr)] string Property, IntPtr pvtValue);
    [PreserveSig] int get_Name(out IntPtr Name);
    [PreserveSig] int get_HWND(out IntPtr pHWND);
    [PreserveSig] int get_FullName(out IntPtr FullName);
    [PreserveSig] int get_Path(out IntPtr Path);
    [PreserveSig] int get_Visible(out short pBool);
    [PreserveSig] int put_Visible(short Value);
    [PreserveSig] int get_StatusBar(out short pBool);
    [PreserveSig] int put_StatusBar(short Value);
    [PreserveSig] int get_StatusText(out IntPtr StatusText);
    [PreserveSig] int put_StatusText([MarshalAs(UnmanagedType.BStr)] string StatusText);
    [PreserveSig] int get_ToolBar(out int Value);
    [PreserveSig] int put_ToolBar(int Value);
    [PreserveSig] int get_MenuBar(out short Value);
    [PreserveSig] int put_MenuBar(short Value);
    [PreserveSig] int get_FullScreen(out short pbFullScreen);
    [PreserveSig] int put_FullScreen(short bFullScreen);
}

[ComImport, Guid("6D5140C1-7436-11CE-8034-00AA006009FA"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IServiceProvider
{
    // void** at the ABI; we return a raw IShellView/IFolderView COM pointer ourselves.
    [PreserveSig] int QueryService(ref Guid service, ref Guid riid, out IntPtr ppv);
}

[ComImport, Guid("85CB6900-4D95-11CF-960C-0080C7F4EE85"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IShellWindows
{
    [PreserveSig] int GetTypeInfoCount(out uint pctinfo);
    [PreserveSig] int GetTypeInfo(uint iTInfo, uint lcid, IntPtr ppTInfo);
    [PreserveSig] int GetIDsOfNames(ref Guid riid, [MarshalAs(UnmanagedType.LPArray, ArraySubType = UnmanagedType.LPWStr)] string[] rgszNames, uint cNames, uint lcid, [Out] int[] rgDispId);
    [PreserveSig] int Invoke(int dispIdMember, ref Guid riid, uint lcid, ushort wFlags, IntPtr pDispParams, IntPtr pVarResult, IntPtr pExcepInfo, out uint puArgErr);
    [PreserveSig] int get_Count(out int count);
    [PreserveSig] int Item([MarshalAs(UnmanagedType.Struct)] ref object index, [MarshalAs(UnmanagedType.IDispatch)] out object folder);
    [PreserveSig] int _NewEnum(out IntPtr ppunk);
    [PreserveSig] int Register(IDispatch pid, int hWnd, int swClass, out int plCookie);
    [PreserveSig] int RegisterPending(int lThreadId, [MarshalAs(UnmanagedType.Struct)] ref object pvarloc, [MarshalAs(UnmanagedType.Struct)] ref object pvarlocRoot, int swClass, out int plCookie);
    [PreserveSig] int Revoke(int lCookie);
    [PreserveSig] int OnNavigate(int lCookie, [MarshalAs(UnmanagedType.Struct)] ref object pvarLoc);
    [PreserveSig] int OnActivated(int lCookie, short fActive);
    [PreserveSig] int FindWindowSW([MarshalAs(UnmanagedType.Struct)] ref object pvarLoc, [MarshalAs(UnmanagedType.Struct)] ref object pvarLocRoot, int swClass, out int phwnd, int swfwOptions, [MarshalAs(UnmanagedType.IDispatch)] out object ppdispOut);
    [PreserveSig] int OnCreated(int lCookie, IntPtr punk);
    [PreserveSig] int ProcessAttachDetach(short fAttach);
}

[ComVisible(true)]
[ClassInterface(ClassInterfaceType.AutoDispatch)]
[Guid("57B1C2D3-9A45-4E6F-8B77-1234567890AB")]
public class RevealStandIn : IWebBrowserApp, IDispatch, IServiceProvider
{
    public static IntPtr Hwnd;
    public static IntPtr FolderPidl;
    public static string LogFile;
    public static readonly object OutLock = new object();

    public static void Emit(string p)
    {
        try
        {
            lock (OutLock)
            {
                Console.Out.WriteLine(p);
                Console.Out.Flush();
            }
        }
        catch { /* the parent may be gone; nothing else to do */ }
    }

    public static void Log(string s)
    {
        if (string.IsNullOrEmpty(LogFile)) return;
        try { File.AppendAllText(LogFile, DateTime.Now.ToString("HH:mm:ss.fff") + " " + s + Environment.NewLine); }
        catch { }
    }

    static int Fail() { return unchecked((int)0x80004001); } // E_NOTIMPL

    public int GetTypeInfoCount(out uint p) { p = 0; return 1; }
    public int GetTypeInfo(uint a, uint b, IntPtr p) { return Fail(); }
    public int GetIDsOfNames(ref Guid a, string[] b, uint c, uint d, int[] e) { return unchecked((int)0x80020006); }
    public int Invoke(int a, ref Guid b, uint c, ushort d, IntPtr e, IntPtr f, IntPtr g, out uint h) { h = 0; return unchecked((int)0x80020003); }

    public int GoBack() { return Fail(); }
    public int GoForward() { return Fail(); }
    public int GoHome() { return Fail(); }
    public int GoSearch() { return Fail(); }
    public int Navigate(string a, IntPtr b, IntPtr c, IntPtr d, IntPtr e) { return Fail(); }
    public int Refresh() { return 0; }
    public int Refresh2(IntPtr a) { return 0; }
    public int Stop() { return 0; }
    public int get_Application(out IntPtr p) { p = Marshal.GetIDispatchForObject(this); return 0; }
    public int get_Parent(out IntPtr p) { p = Marshal.GetIDispatchForObject(this); return 0; }
    public int get_Container(out IntPtr p) { p = Marshal.GetIDispatchForObject(this); return 0; }
    public int get_Document(out IntPtr p) { p = Marshal.GetIDispatchForObject(this); return 0; }
    public int get_TopLevelContainer(out short p) { p = -1; return 0; }
    public int get_Type(out IntPtr p) { p = Marshal.StringToBSTR("MfmReveal"); return 0; }
    public int get_Left(out int p) { p = 0; return 0; }
    public int put_Left(int v) { return Fail(); }
    public int get_Top(out int p) { p = 0; return 0; }
    public int put_Top(int v) { return Fail(); }
    public int get_Width(out int p) { p = 0; return 0; }
    public int put_Width(int v) { return Fail(); }
    public int get_Height(out int p) { p = 0; return 0; }
    public int put_Height(int v) { return Fail(); }
    public int get_LocationName(out IntPtr p) { p = Marshal.StringToBSTR(""); return 0; }
    public int get_LocationURL(out IntPtr p) { p = Marshal.StringToBSTR(""); return 0; }
    public int get_Busy(out short p) { p = 0; return 0; }
    public int Quit() { return 0; }
    public int ClientToWindow(ref int x, ref int y) { return 0; }
    public int PutProperty(string a, IntPtr b) { return Fail(); }
    public int GetProperty(string a, IntPtr b) { return Fail(); }
    public int get_Name(out IntPtr p) { p = Marshal.StringToBSTR("MfmReveal"); return 0; }
    public int get_HWND(out IntPtr p) { p = Hwnd; return 0; }
    public int get_FullName(out IntPtr p) { p = Marshal.StringToBSTR(""); return 0; }
    public int get_Path(out IntPtr p) { p = Marshal.StringToBSTR(""); return 0; }
    public int get_Visible(out short p) { p = 0; return 0; }
    public int put_Visible(short v) { return Fail(); }
    public int get_StatusBar(out short p) { p = 0; return 0; }
    public int put_StatusBar(short v) { return Fail(); }
    public int get_StatusText(out IntPtr p) { p = Marshal.StringToBSTR(""); return 0; }
    public int put_StatusText(string s) { return Fail(); }
    public int get_ToolBar(out int p) { p = 0; return 0; }
    public int put_ToolBar(int v) { return Fail(); }
    public int get_MenuBar(out short p) { p = 0; return 0; }
    public int put_MenuBar(short v) { return Fail(); }
    public int get_FullScreen(out short p) { p = 0; return 0; }
    public int put_FullScreen(short v) { return Fail(); }

    public int QueryService(ref Guid service, ref Guid riid, out IntPtr ppv)
    {
        ppv = IntPtr.Zero;
        if (riid == RawShellView.IID_IShellView || riid == RawShellView.IID_IOleWindow || riid == RawShellView.IID_IUnknown)
            ppv = RawShellView.IShellViewPtr;
        else if (riid == RawShellView.IID_IFolderView)
            ppv = RawShellView.IFolderViewPtr;
        else
            return unchecked((int)0x80004002); // E_NOINTERFACE
        return 0;
    }
}

/// <summary>
/// Raw COM vtables for IShellView and IFolderView. A managed CCW returned through QueryService
/// makes the CLR marshaller fail across the process boundary, so these two interfaces are tiny
/// hand-built vtables over unmanaged memory. They live for the whole helper lifetime.
/// </summary>
public static class RawShellView
{
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int QI(IntPtr self, IntPtr riid, IntPtr ppv);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int RefFn(IntPtr self);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int GetWin(IntPtr self, IntPtr phwnd);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int SelectFn(IntPtr self, IntPtr pidl, uint flags);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int GetObj(IntPtr self, uint item, IntPtr riid, IntPtr ppv);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int OutInt(IntPtr self, IntPtr outPtr);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int SelectAndPos(IntPtr self, uint count, IntPtr apidl, IntPtr apt, uint flags);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Stub0(IntPtr self);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Stub1(IntPtr self, IntPtr a1);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Stub2(IntPtr self, IntPtr a1, IntPtr a2);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Stub3(IntPtr self, IntPtr a1, IntPtr a2, IntPtr a3);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)] delegate int Stub4(IntPtr self, IntPtr a1, IntPtr a2, IntPtr a3, IntPtr a4);

    public static readonly Guid IID_IUnknown = new Guid("00000000-0000-0000-C000-000000000046");
    public static readonly Guid IID_IShellView = new Guid("000214E3-0000-0000-C000-000000000046");
    public static readonly Guid IID_IOleWindow = new Guid("00000114-0000-0000-C000-000000000046");
    public static readonly Guid IID_IFolderView = new Guid("CDE725B0-CCC9-4519-917E-325D72FAB4CE");

    static readonly List<Delegate> Keep = new List<Delegate>();
    static IntPtr _viewVtbl;
    static IntPtr _folderVtbl;
    public static IntPtr IShellViewPtr;
    public static IntPtr IFolderViewPtr;

    static IntPtr Add(Delegate d) { Keep.Add(d); return Marshal.GetFunctionPointerForDelegate(d); }
    static IntPtr AllocInt(IntPtr value) { IntPtr p = Marshal.AllocHGlobal(IntPtr.Size); Marshal.WriteIntPtr(p, value); return p; }

    static RawShellView()
    {
        // IShellView: IUnknown(3) + IOleWindow(2) + 11 IShellView methods
        var v = new IntPtr[16];
        v[0] = Add(new QI(ViewQI));
        v[1] = Add(new RefFn(AddRef));
        v[2] = Add(new RefFn(Release));
        v[3] = Add(new GetWin(GetWindow));
        v[4] = Add(new Stub1((s, a) => unchecked((int)0x80004001)));
        v[5] = Add(new Stub2((s, a, b) => unchecked((int)0x80004005)));
        v[6] = Add(new Stub1((s, a) => 0));
        v[7] = Add(new Stub1((s, a) => 0));
        v[8] = Add(new Stub0(s => 0));
        v[9] = Add(new Stub4((s, a, b, c, d) => unchecked((int)0x80004001)));
        v[10] = Add(new Stub0(s => 0));
        v[11] = Add(new Stub1((s, a) => 0));
        v[12] = Add(new Stub3((s, a, b, c) => unchecked((int)0x80004001)));
        v[13] = Add(new Stub0(s => 0));
        v[14] = Add(new SelectFn(SelectItem));
        v[15] = Add(new GetObj(GetItemObject));
        _viewVtbl = WriteVtbl(v);
        IShellViewPtr = AllocInt(_viewVtbl);

        // IFolderView: IUnknown(3) + 14 methods
        var f = new IntPtr[17];
        f[0] = Add(new QI(FolderQI));
        f[1] = Add(new RefFn(AddRef));
        f[2] = Add(new RefFn(Release));
        f[3] = Add(new OutInt(GetViewMode));
        f[4] = Add(new Stub1((s, a) => 0));
        f[5] = Add(new Stub2((s, a, b) => unchecked((int)0x80004002)));
        f[6] = Add(new Stub2((s, a, b) => unchecked((int)0x80004001)));
        f[7] = Add(new OutInt(ZeroInt));
        f[8] = Add(new Stub3((s, a, b, c) => unchecked((int)0x80004002)));
        f[9] = Add(new OutInt(MinusOne));
        f[10] = Add(new OutInt(MinusOne));
        f[11] = Add(new Stub3((s, a, b, c) => unchecked((int)0x80004001)));
        f[12] = Add(new Stub1((s, a) => unchecked((int)0x80004001)));
        f[13] = Add(new Stub1((s, a) => unchecked((int)0x80004001)));
        f[14] = Add(new Stub0(s => unchecked((int)0x80004001)));
        f[15] = Add(new Stub2((s, a, b) => unchecked((int)0x80004001)));
        f[16] = Add(new SelectAndPos(SelectAndPositionItems));
        _folderVtbl = WriteVtbl(f);
        IFolderViewPtr = AllocInt(_folderVtbl);
    }

    static IntPtr WriteVtbl(IntPtr[] funcs)
    {
        IntPtr table = Marshal.AllocHGlobal(IntPtr.Size * funcs.Length);
        for (int i = 0; i < funcs.Length; i++) Marshal.WriteIntPtr(table, i * IntPtr.Size, funcs[i]);
        return table;
    }

    static int AddRef(IntPtr self) { return 1; }
    static int Release(IntPtr self) { return 1; }

    static int QICommon(IntPtr self, IntPtr riid, IntPtr ppv, IntPtr selfPtr, Guid own)
    {
        if (ppv != IntPtr.Zero) Marshal.WriteIntPtr(ppv, IntPtr.Zero);
        Guid g = Marshal.PtrToStructure<Guid>(riid);
        if (g == IID_IUnknown || g == own)
        {
            if (ppv != IntPtr.Zero) Marshal.WriteIntPtr(ppv, selfPtr);
            return 0;
        }
        return unchecked((int)0x80004002);
    }
    static int ViewQI(IntPtr self, IntPtr riid, IntPtr ppv)
    {
        Guid g = Marshal.PtrToStructure<Guid>(riid);
        if (ppv != IntPtr.Zero) Marshal.WriteIntPtr(ppv, IntPtr.Zero);
        if (g == IID_IUnknown || g == IID_IShellView || g == IID_IOleWindow)
        {
            if (ppv != IntPtr.Zero) Marshal.WriteIntPtr(ppv, IShellViewPtr);
            return 0;
        }
        return unchecked((int)0x80004002);
    }
    static int FolderQI(IntPtr self, IntPtr riid, IntPtr ppv)
    {
        return QICommon(self, riid, ppv, IFolderViewPtr, IID_IFolderView);
    }
    static int GetWindow(IntPtr self, IntPtr phwnd)
    {
        if (phwnd != IntPtr.Zero) Marshal.WriteIntPtr(phwnd, RevealStandIn.Hwnd);
        return 0;
    }
    static int ZeroInt(IntPtr self, IntPtr p) { if (p != IntPtr.Zero) Marshal.WriteInt32(p, 0); return 0; }
    static int MinusOne(IntPtr self, IntPtr p) { if (p != IntPtr.Zero) Marshal.WriteInt32(p, -1); return 0; }
    static int GetViewMode(IntPtr self, IntPtr p) { if (p != IntPtr.Zero) Marshal.WriteInt32(p, 1); return 0; }

    static void Record(IntPtr childPidl, uint flags)
    {
        try
        {
            if (childPidl == IntPtr.Zero || RevealStandIn.FolderPidl == IntPtr.Zero) return;
            IntPtr full = ILCombine(RevealStandIn.FolderPidl, childPidl);
            if (full == IntPtr.Zero) return;
            var sb = new StringBuilder(32768);
            bool ok = SHGetPathFromIDListW(full, sb);
            ILFree(full);
            if (!ok) return;
            string p = sb.ToString();
            if (p.Length > 0)
            {
                RevealStandIn.Log("selected " + p + " flags=0x" + flags.ToString("x"));
                RevealStandIn.Emit(p);
            }
        }
        catch { }
    }

    static int SelectItem(IntPtr self, IntPtr pidl, uint flags)
    {
        uint wanted = 0x1D; // SVSI_SELECT | SVSI_DESELECTOTHERS | SVSI_ENSUREVISIBLE | SVSI_FOCUSED | SVSI_EDIT
        if (pidl != IntPtr.Zero && (flags & wanted) != 0) Record(pidl, flags);
        return 0;
    }

    static int SelectAndPositionItems(IntPtr self, uint count, IntPtr apidl, IntPtr apt, uint flags)
    {
        if (apidl == IntPtr.Zero) return 0;
        for (int i = 0; i < count; i++)
        {
            IntPtr pidl = Marshal.ReadIntPtr(apidl, i * IntPtr.Size);
            if (pidl != IntPtr.Zero) Record(pidl, flags);
        }
        return 0;
    }

    static int GetItemObject(IntPtr self, uint item, IntPtr riid, IntPtr ppv)
    {
        if (ppv != IntPtr.Zero) Marshal.WriteIntPtr(ppv, IntPtr.Zero);
        if (riid == IntPtr.Zero) return unchecked((int)0x80004003);
        Guid g = Marshal.PtrToStructure<Guid>(riid);
        if (g == IID_IShellView || g == IID_IOleWindow || g == IID_IUnknown)
        {
            if (ppv != IntPtr.Zero) Marshal.WriteIntPtr(ppv, IShellViewPtr);
            return 0;
        }
        if (g == IID_IFolderView)
        {
            if (ppv != IntPtr.Zero) Marshal.WriteIntPtr(ppv, IFolderViewPtr);
            return 0;
        }
        return unchecked((int)0x80004002);
    }

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern bool SHParseDisplayName(string name, IntPtr pbc, out IntPtr pidl, uint sfgaoIn, out uint sfgaoOut);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern bool SHGetPathFromIDListW(IntPtr pidl, StringBuilder path);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHGetDesktopFolder(out IShellFolder psf);
    [DllImport("shell32.dll")] static extern IntPtr ILCombine(IntPtr a, IntPtr b);
    [DllImport("shell32.dll")] static extern void ILFree(IntPtr pidl);
    [DllImport("shell32.dll")] static extern uint ILGetSize(IntPtr pidl);
    [DllImport("shell32.dll")] static extern bool ILIsEqual(IntPtr a, IntPtr b);

    [ComImport, Guid("000214E6-0000-0000-C000-000000000046"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    internal interface IShellFolder
    {
        [PreserveSig] int ParseDisplayName(IntPtr hwnd, IntPtr pbc, [MarshalAs(UnmanagedType.LPWStr)] string name, out uint eaten, out IntPtr pidl, IntPtr attrs);
        [PreserveSig] int EnumObjects(IntPtr hwnd, uint flags, out IntPtr e);
        [PreserveSig] int BindToObject(IntPtr pidl, IntPtr pbc, ref Guid riid, out IntPtr ppv);
        [PreserveSig] int BindToStorage(IntPtr pidl, IntPtr pbc, ref Guid riid, out IntPtr ppv);
        [PreserveSig] int CompareIDs(IntPtr lp, IntPtr a, IntPtr b);
        [PreserveSig] int CreateViewObject(IntPtr hwnd, ref Guid riid, out IntPtr ppv);
        [PreserveSig] int GetAttributesOf(uint cidl, IntPtr[] apidl, ref uint attrs);
        [PreserveSig] int GetUIObjectOf(IntPtr hwnd, uint cidl, IntPtr[] apidl, ref Guid riid, IntPtr res, out IntPtr ppv);
        [PreserveSig] int GetDisplayNameOf(IntPtr pidl, uint flags, IntPtr name);
        [PreserveSig] int SetNameOf(IntPtr hwnd, IntPtr pidl, [MarshalAs(UnmanagedType.LPWStr)] string name, uint flags, out IntPtr ppidl);
    }
}

public static class RevealProgram
{
    const int LIFETIME_MS = 3500;
    const uint WM_TIMER = 0x0113;

    delegate IntPtr WndProcFn(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WNDCLASSW
    {
        public uint style;
        public IntPtr lpfnWndProc;
        public int cbClsExtra;
        public int cbWndExtra;
        public IntPtr hInstance;
        public IntPtr hIcon;
        public IntPtr hCursor;
        public IntPtr hbrBackground;
        public string lpszMenuName;
        public string lpszClassName;
    }
    [StructLayout(LayoutKind.Sequential)]
    struct MSG
    {
        public IntPtr hwnd;
        public uint message;
        public IntPtr wParam;
        public IntPtr lParam;
        public uint time;
        public int ptX;
        public int ptY;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern ushort RegisterClassW(ref WNDCLASSW wc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern IntPtr CreateWindowExW(uint exStyle, string className, string windowName, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr inst, IntPtr param);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProcW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool GetMessageW(out MSG msg, IntPtr hwnd, uint min, uint max);
    [DllImport("user32.dll")] static extern bool TranslateMessage(ref MSG msg);
    [DllImport("user32.dll")] static extern IntPtr DispatchMessageW(ref MSG msg);
    [DllImport("user32.dll")] static extern IntPtr SetTimer(IntPtr hwnd, IntPtr id, uint elapse, IntPtr proc);
    [DllImport("user32.dll")] static extern bool KillTimer(IntPtr hwnd, IntPtr id);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandleW(string name);
    [DllImport("kernel32.dll")] static extern uint GetCurrentThreadId();
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern int SHParseDisplayName(string name, IntPtr pbc, out IntPtr pidl, uint sfgaoIn, out uint sfgaoOut);
    [DllImport("shell32.dll")] static extern int SHGetDesktopFolder(out RawShellView.IShellFolder psf);
    [DllImport("shell32.dll")] static extern IntPtr ILCombine(IntPtr a, IntPtr b);
    [DllImport("shell32.dll")] static extern void ILFree(IntPtr pidl);
    [DllImport("shell32.dll")] static extern uint ILGetSize(IntPtr pidl);
    [DllImport("shell32.dll")] static extern bool ILIsEqual(IntPtr a, IntPtr b);

    static IntPtr WndProc(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        return DefWindowProcW(hWnd, msg, wParam, lParam);
    }

    [STAThread]
    public static int Main(string[] args)
    {
        if (args.Length < 1) return 2;
        string folder = args[0];
        string log = args.Length > 1 ? args[1] : null;
        if (!Directory.Exists(folder)) return 2;
        RevealStandIn.LogFile = log;
        try { Console.OutputEncoding = new UTF8Encoding(false); } catch { }
        RevealStandIn.Log("start " + folder);

        WndProcFn wndProc = WndProc;
        IntPtr inst = GetModuleHandleW(null);
        var wc = new WNDCLASSW();
        wc.lpfnWndProc = Marshal.GetFunctionPointerForDelegate(wndProc);
        wc.hInstance = inst;
        wc.lpszClassName = "MfmRevealShell";
        RegisterClassW(ref wc);
        IntPtr hwnd = CreateWindowExW(0, "MfmRevealShell", "", 0, 0, 0, 0, 0, IntPtr.Zero, IntPtr.Zero, inst, IntPtr.Zero);
        if (hwnd == IntPtr.Zero) { RevealStandIn.Log("no hwnd err=" + Marshal.GetLastWin32Error()); return 3; }
        RevealStandIn.Hwnd = hwnd;

        var locations = new List<IntPtr>();
        var pendingCookies = new List<int>();
        var cookies = new List<int>();
        try
        {
            IntPtr p1; uint sf;
            int hr = SHParseDisplayName(folder, IntPtr.Zero, out p1, 0, out sf);
            if (hr == 0) locations.Add(p1);
            RawShellView.IShellFolder desktop;
            if (SHGetDesktopFolder(out desktop) == 0)
            {
                uint eaten; IntPtr p2;
                string dirSlash = folder.TrimEnd('\\') + "\\";
                if (desktop.ParseDisplayName(IntPtr.Zero, IntPtr.Zero, dirSlash, out eaten, out p2, IntPtr.Zero) == 0)
                {
                    if (locations.Count == 0 || !ILIsEqual(locations[0], p2)) locations.Add(p2);
                    else ILFree(p2);
                }
            }
            if (locations.Count == 0) { RevealStandIn.Log("no pidl"); return 4; }
            RevealStandIn.FolderPidl = ILCombine(locations[0], IntPtr.Zero);

            var shellWindows = (IShellWindows)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39")));
            var standIn = new RevealStandIn();
            int threadId = unchecked((int)GetCurrentThreadId());
            foreach (IntPtr loc in locations)
            {
                int size = (int)ILGetSize(loc);
                byte[] bytes = new byte[size];
                Marshal.Copy(loc, bytes, 0, size);
                object varLoc = bytes;
                object varRoot = null;
                int pending;
                hr = shellWindows.RegisterPending(threadId, ref varLoc, ref varRoot, 1 /*SWC_BROWSER*/, out pending);
                if (hr != 0) continue;
                pendingCookies.Add(pending);
                int cookie;
                hr = shellWindows.Register((IDispatch)standIn, hwnd.ToInt32(), 1, out cookie);
                if (hr != 0) continue;
                cookies.Add(cookie);
                object nav = bytes;
                shellWindows.OnNavigate(cookie, ref nav);
            }
            if (cookies.Count == 0) { RevealStandIn.Log("register failed"); return 5; }
            RevealStandIn.Log("registered count=" + cookies.Count);

            SetTimer(IntPtr.Zero, IntPtr.Zero, LIFETIME_MS, IntPtr.Zero);
            MSG msg;
            while (GetMessageW(out msg, IntPtr.Zero, 0, 0))
            {
                if (msg.message == WM_TIMER && msg.hwnd == IntPtr.Zero) break;
                TranslateMessage(ref msg);
                DispatchMessageW(ref msg);
            }
            return 0;
        }
        catch (Exception e)
        {
            RevealStandIn.Log("error " + e);
            return 6;
        }
        finally
        {
            try
            {
                var shellWindows = (IShellWindows)Activator.CreateInstance(Type.GetTypeFromCLSID(new Guid("9BA05972-F6A8-11CF-A442-00A0C90A8F39")));
                foreach (int c in cookies)
                {
                    try { shellWindows.Revoke(c); } catch { }
                }
                foreach (int p in pendingCookies)
                {
                    if (!cookies.Contains(p))
                    {
                        try { shellWindows.Revoke(p); } catch { }
                    }
                }
            }
            catch { }
            if (RevealStandIn.FolderPidl != IntPtr.Zero) { try { ILFree(RevealStandIn.FolderPidl); } catch { } }
            foreach (IntPtr loc in locations) { try { ILFree(loc); } catch { } }
            if (hwnd != IntPtr.Zero) { try { } catch { } }
            GC.KeepAlive(wndProc);
        }
    }
}
