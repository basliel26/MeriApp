using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows;
using System.Windows.Automation;
using System.Windows.Forms;
using Windows.Globalization;
using Windows.Graphics.Imaging;
using Windows.Media.Ocr;
using Windows.Storage;
using Windows.Storage.Streams;

namespace MeriCapture
{
    internal static class Program
    {
        private const int WH_MOUSE_LL = 14;
        private const int WH_KEYBOARD_LL = 13;

        private const int WM_LBUTTONDOWN = 0x0201;
        private const int WM_RBUTTONDOWN = 0x0204;
        private const int WM_MBUTTONDOWN = 0x0207;
        private const int WM_KEYDOWN = 0x0100;
        private const int WM_SYSKEYDOWN = 0x0104;

        private const uint GA_ROOT = 2;
        private const uint GW_OWNER = 4;
        private const int DWMWA_EXTENDED_FRAME_BOUNDS = 9;
        private const uint WDA_MONITOR = 0x00000001;
        private const uint WDA_EXCLUDEFROMCAPTURE = 0x00000011;

        private delegate IntPtr HookProc(int nCode, IntPtr wParam, IntPtr lParam);
        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int x;
            public int y;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MSLLHOOKSTRUCT
        {
            public POINT pt;
            public uint mouseData;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct KBDLLHOOKSTRUCT
        {
            public uint vkCode;
            public uint scanCode;
            public uint flags;
            public uint time;
            public IntPtr dwExtraInfo;
        }

        [DllImport("user32.dll", SetLastError = true)]
        private static extern IntPtr SetWindowsHookEx(int idHook, HookProc lpfn, IntPtr hMod, uint dwThreadId);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool UnhookWindowsHookEx(IntPtr hhk);

        [DllImport("user32.dll")]
        private static extern IntPtr CallNextHookEx(IntPtr hhk, int nCode, IntPtr wParam, IntPtr lParam);

        [DllImport("kernel32.dll", CharSet = CharSet.Auto, SetLastError = true)]
        private static extern IntPtr GetModuleHandle(string lpModuleName);

        [DllImport("user32.dll")]
        private static extern IntPtr WindowFromPoint(POINT Point);

        [DllImport("user32.dll")]
        private static extern IntPtr GetAncestor(IntPtr hwnd, uint gaFlags);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();

        [DllImport("user32.dll", SetLastError = true)]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hwnd, int dwAttribute, out RECT pvAttribute, int cbAttribute);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetProcessDpiAwarenessContext(IntPtr value);

        [DllImport("user32.dll", SetLastError = true)]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool SetWindowDisplayAffinity(IntPtr hWnd, uint dwAffinity);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll")]
        private static extern uint GetDoubleClickTime();

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsIconic(IntPtr hWnd);

        [DllImport("user32.dll")]
        [return: MarshalAs(UnmanagedType.Bool)]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern IntPtr GetWindow(IntPtr hWnd, uint uCmd);

        private sealed class CaptureJob
        {
            public string Kind; // "click" | "shortcut" | "typing" | "manual"
            public int X;
            public int Y;
            public string Button;
            public string Shortcut;
            public string ManualTitle;
            public long TickMs;
        }

        private static readonly object StdoutLock = new object();
        private static readonly object ConfigLock = new object();
        private static readonly Queue<CaptureJob> JobQueue = new Queue<CaptureJob>();
        private static readonly object QueueLock = new object();
        private static readonly AutoResetEvent JobSignal = new AutoResetEvent(false);
        private static readonly ManualResetEvent WorkerIdle = new ManualResetEvent(true);
        private static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = int.MaxValue };

        private static volatile bool _running = true;
        private static volatile bool _recording = false;
        private static volatile bool _paused = false;
        private static string _outputDir = Path.GetTempPath();
        private static string _captureMode = "monitor"; // "monitor" | "window" | "locked_window" | "region"
        private static long _targetHwnd = 0;
        private static Rectangle _captureRegion = Rectangle.Empty;
        private static bool _captureShortcuts = true;
        private static bool _captureDoubleClicks = true;
        private static bool _captureTypedFields = true;
        private static bool _captureBrowserUrl = true;
        private static readonly HashSet<int> _ignorePids = new HashSet<int>();
        private static readonly HashSet<long> _ignoreHwnds = new HashSet<long>();
        private static readonly HashSet<string> _ignoreShortcuts = new HashSet<string>();

        private static IntPtr _mouseHook = IntPtr.Zero;
        private static IntPtr _keyboardHook = IntPtr.Zero;
        private static HookProc _mouseProc;
        private static HookProc _keyboardProc;
        private static ApplicationContext _appContext;

        private static long _seqCounter = 0;
        private static string _lastStepId = null;
        private static int _lastClickX = 0;
        private static int _lastClickY = 0;
        private static long _lastClickTick = 0;
        private static string _lastClickButton = null;
        private static string _lastClickControl = null;
        private static bool _lastStepWasEdit = false;
        private static string _typingUpgradedStepId = null;

        private static long _lastShortcutTick = 0;
        private static string _lastShortcutKey = null;
        private static long _lastTypingTick = 0;

        [STAThread]
        private static void Main(string[] args)
        {
            EnablePerMonitorDpi();

            try
            {
                _ignorePids.Add(Process.GetCurrentProcess().Id);
            }
            catch { }

            Console.InputEncoding = Encoding.UTF8;
            Console.OutputEncoding = Encoding.UTF8;

            _mouseProc = MouseHookCallback;
            _keyboardProc = KeyboardHookCallback;

            using (Process curProcess = Process.GetCurrentProcess())
            using (ProcessModule curModule = curProcess.MainModule)
            {
                IntPtr hMod = GetModuleHandle(curModule.ModuleName);
                _mouseHook = SetWindowsHookEx(WH_MOUSE_LL, _mouseProc, hMod, 0);
                _keyboardHook = SetWindowsHookEx(WH_KEYBOARD_LL, _keyboardProc, hMod, 0);
            }

            Thread workerThread = new Thread(CaptureWorkerLoop);
            workerThread.IsBackground = true;
            workerThread.SetApartmentState(ApartmentState.MTA);
            workerThread.Start();

            Thread stdinThread = new Thread(StdinLoop);
            stdinThread.IsBackground = true;
            stdinThread.Start();

            Emit(new Dictionary<string, object>
            {
                { "event", "ready" },
                { "pid", Process.GetCurrentProcess().Id },
                { "mouseHook", _mouseHook != IntPtr.Zero },
                { "keyboardHook", _keyboardHook != IntPtr.Zero }
            });

            _appContext = new ApplicationContext();
            Application.Run(_appContext);

            _running = false;
            JobSignal.Set();

            if (_mouseHook != IntPtr.Zero) UnhookWindowsHookEx(_mouseHook);
            if (_keyboardHook != IntPtr.Zero) UnhookWindowsHookEx(_keyboardHook);
        }

        private static void EnablePerMonitorDpi()
        {
            try
            {
                // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = -4
                if (!SetProcessDpiAwarenessContext(new IntPtr(-4)))
                {
                    SetProcessDPIAware();
                }
            }
            catch
            {
                try { SetProcessDPIAware(); } catch { }
            }
        }

        private static IntPtr MouseHookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0 && _recording && !_paused)
            {
                int msg = wParam.ToInt32();
                string button = null;
                if (msg == WM_LBUTTONDOWN) button = "left";
                else if (msg == WM_RBUTTONDOWN) button = "right";
                else if (msg == WM_MBUTTONDOWN) button = "middle";

                if (button != null)
                {
                    MSLLHOOKSTRUCT hookStruct = (MSLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(MSLLHOOKSTRUCT));
                    // Ignore injected synthetic events
                    if ((hookStruct.flags & 0x01) == 0)
                    {
                        EnqueueJob(new CaptureJob
                        {
                            Kind = "click",
                            X = hookStruct.pt.x,
                            Y = hookStruct.pt.y,
                            Button = button,
                            TickMs = Environment.TickCount & int.MaxValue
                        });
                    }
                }
            }
            return CallNextHookEx(_mouseHook, nCode, wParam, lParam);
        }

        private static IntPtr KeyboardHookCallback(int nCode, IntPtr wParam, IntPtr lParam)
        {
            if (nCode >= 0 && _recording && !_paused)
            {
                int msg = wParam.ToInt32();
                if (msg == WM_KEYDOWN || msg == WM_SYSKEYDOWN)
                {
                    KBDLLHOOKSTRUCT kbd = (KBDLLHOOKSTRUCT)Marshal.PtrToStructure(lParam, typeof(KBDLLHOOKSTRUCT));
                    if ((kbd.flags & 0x10) == 0) // not injected
                    {
                        int vk = (int)kbd.vkCode;
                        bool ctrl = (GetAsyncKeyState(0x11) & 0x8000) != 0;  // VK_CONTROL
                        bool alt = (GetAsyncKeyState(0x12) & 0x8000) != 0;   // VK_MENU
                        bool shift = (GetAsyncKeyState(0x10) & 0x8000) != 0; // VK_SHIFT

                        string shortcut = _captureShortcuts ? FormatSpecialShortcut(vk, ctrl, alt, shift) : null;
                        if (shortcut != null)
                        {
                            bool isIgnored = false;
                            lock (ConfigLock)
                            {
                                isIgnored = _ignoreShortcuts.Contains(shortcut.ToUpperInvariant());
                            }
                            if (!isIgnored)
                            {
                                long nowTick = Environment.TickCount & int.MaxValue;
                                if (shortcut != _lastShortcutKey || (nowTick - _lastShortcutTick) > 650)
                                {
                                    _lastShortcutKey = shortcut;
                                    _lastShortcutTick = nowTick;
                                    EnqueueJob(new CaptureJob
                                    {
                                        Kind = "shortcut",
                                        Shortcut = shortcut,
                                        TickMs = nowTick
                                    });
                                }
                            }
                        }
                        else if (_captureTypedFields && _lastStepWasEdit && !ctrl && !alt && IsPrintableOrEditKey(vk))
                        {
                            long nowTick = Environment.TickCount & int.MaxValue;
                            if ((nowTick - _lastTypingTick) > 500)
                            {
                                _lastTypingTick = nowTick;
                                EnqueueJob(new CaptureJob
                                {
                                    Kind = "typing",
                                    TickMs = nowTick
                                });
                            }
                        }
                    }
                }
            }
            return CallNextHookEx(_keyboardHook, nCode, wParam, lParam);
        }

        private static bool IsPrintableOrEditKey(int vk)
        {
            if (vk == 0x08 || vk == 0x20) return true; // Backspace or Space
            if (vk >= 0x30 && vk <= 0x39) return true; // 0-9
            if (vk >= 0x41 && vk <= 0x5A) return true; // A-Z
            if (vk >= 0x60 && vk <= 0x6F) return true; // Numpad
            if (vk >= 0xBA && vk <= 0xDF) return true; // OEM punctuation
            return false;
        }

        private static string FormatSpecialShortcut(int vk, bool ctrl, bool alt, bool shift)
        {
            // Ignore modifier keys by themselves
            if (vk == 0x10 || vk == 0x11 || vk == 0x12 || vk == 0xA0 || vk == 0xA1 || vk == 0xA2 || vk == 0xA3 || vk == 0xA4 || vk == 0xA5 || vk == 0x5B || vk == 0x5C)
            {
                return null;
            }

            // Do not capture default MeriApp global hotkeys
            if (ctrl && shift && !alt && (vk == 0x20 || vk == 0x53 || vk == 0x50))
            {
                return null;
            }

            Keys key = (Keys)vk;
            string keyLabel = null;

            if (key == Keys.Return) keyLabel = "Enter";
            else if (key == Keys.Escape) keyLabel = "Esc";
            else if (key == Keys.Tab && (ctrl || alt || shift)) keyLabel = "Tab";
            else if (key >= Keys.F1 && key <= Keys.F12) keyLabel = key.ToString();
            else if ((ctrl || alt) && ((vk >= 0x30 && vk <= 0x39) || (vk >= 0x41 && vk <= 0x5A)))
            {
                keyLabel = ((char)vk).ToString();
            }

            if (keyLabel == null) return null;

            List<string> parts = new List<string>();
            if (ctrl) parts.Add("Ctrl");
            if (alt) parts.Add("Alt");
            if (shift) parts.Add("Shift");
            parts.Add(keyLabel);

            // Single non-modifier keys only allowed for Enter / Esc / F1-F12
            if (!ctrl && !alt && !shift && key != Keys.Return && key != Keys.Escape && !(key >= Keys.F1 && key <= Keys.F12))
            {
                return null;
            }

            return string.Join("+", parts.ToArray());
        }

        private static void EnqueueJob(CaptureJob job)
        {
            lock (QueueLock)
            {
                if (JobQueue.Count < 32)
                {
                    WorkerIdle.Reset();
                    JobQueue.Enqueue(job);
                    JobSignal.Set();
                }
            }
        }

        private static void CaptureWorkerLoop()
        {
            while (_running)
            {
                CaptureJob job = null;
                lock (QueueLock)
                {
                    if (JobQueue.Count > 0)
                    {
                        job = JobQueue.Dequeue();
                    }
                    else
                    {
                        WorkerIdle.Set();
                    }
                }

                if (job == null)
                {
                    JobSignal.WaitOne(250);
                    continue;
                }

                try
                {
                    ProcessJob(job);
                }
                catch (Exception ex)
                {
                    Emit(new Dictionary<string, object>
                    {
                        { "event", "error" },
                        { "message", ex.Message }
                    });
                }
                finally
                {
                    lock (QueueLock)
                    {
                        if (JobQueue.Count == 0)
                        {
                            WorkerIdle.Set();
                        }
                    }
                }
            }
        }

        private static void ProcessJob(CaptureJob job)
        {
            string outDir;
            string captureMode;
            long targetHwnd;
            Rectangle captureRegion;
            bool captureDoubleClicks;
            bool captureBrowserUrl;
            HashSet<int> ignorePids;
            HashSet<long> ignoreHwnds;

            lock (ConfigLock)
            {
                outDir = _outputDir;
                captureMode = _captureMode;
                targetHwnd = _targetHwnd;
                captureRegion = _captureRegion;
                captureDoubleClicks = _captureDoubleClicks;
                captureBrowserUrl = _captureBrowserUrl;
                ignorePids = new HashSet<int>(_ignorePids);
                ignoreHwnds = new HashSet<long>(_ignoreHwnds);
            }

            if (job.Kind == "typing")
            {
                if (_lastStepId == null || _typingUpgradedStepId == _lastStepId || !_lastStepWasEdit) return;
                try
                {
                    AutomationElement focused = AutomationElement.FocusedElement;
                    if (focused != null && focused.Current.IsPassword) return;
                }
                catch { }

                _typingUpgradedStepId = _lastStepId;
                string typedTitle = string.IsNullOrEmpty(_lastClickControl)
                    ? "Type text in field"
                    : "Type into \"" + _lastClickControl + "\"";

                Emit(new Dictionary<string, object>
                {
                    { "event", "step_upgrade" },
                    { "stepId", _lastStepId },
                    { "action", "type" },
                    { "title", typedTitle }
                });
                return;
            }

            if (!Directory.Exists(outDir))
            {
                Directory.CreateDirectory(outDir);
            }

            if (job.Kind == "manual")
            {
                IntPtr fg = GetForegroundWindow();
                uint fgPid = 0;
                if (fg != IntPtr.Zero) GetWindowThreadProcessId(fg, out fgPid);

                Screen screen = fg != IntPtr.Zero ? Screen.FromHandle(fg) : Screen.PrimaryScreen;
                Rectangle rect = ResolveCaptureRect(captureMode, targetHwnd, captureRegion, fg, screen.Bounds, -1, -1);
                string fileName = NextFileName();
                string fullPath = Path.Combine(outDir, fileName);

                using (Bitmap bmp = CaptureScreenRect(rect))
                {
                    bmp.Save(fullPath, ImageFormat.Png);
                }

                string title = string.IsNullOrEmpty(job.ManualTitle) ? "Screenshot captured" : job.ManualTitle;
                IntPtr infoHwnd = (captureMode == "locked_window" && targetHwnd != 0) ? (IntPtr)targetHwnd : fg;
                uint infoPid = fgPid;
                if (infoHwnd != IntPtr.Zero) GetWindowThreadProcessId(infoHwnd, out infoPid);
                string winTitle = ReadWindowTitle(infoHwnd);
                string procName = ReadProcessName(infoPid);
                string pageDomain = TryExtractBrowserDomain(infoHwnd, procName, captureBrowserUrl);

                string stepId = "step_" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + "_" + Interlocked.Increment(ref _seqCounter);
                Emit(new Dictionary<string, object>
                {
                    { "event", "step" },
                    { "stepId", stepId },
                    { "action", "manual" },
                    { "title", title },
                    { "imageFile", fileName },
                    { "imageWidth", rect.Width },
                    { "imageHeight", rect.Height },
                    { "clickXRatio", 0.5 },
                    { "clickYRatio", 0.5 },
                    { "hasClick", false },
                    { "windowTitle", winTitle },
                    { "processName", procName },
                    { "pageDomain", pageDomain },
                    { "controlName", "" },
                    { "controlType", "" },
                    { "sensitive", false },
                    { "timestamp", DateTime.UtcNow.ToString("o") }
                });
                return;
            }

            if (job.Kind == "shortcut")
            {
                IntPtr fg = GetForegroundWindow();
                if (fg == IntPtr.Zero) return;

                uint fgPid = 0;
                GetWindowThreadProcessId(fg, out fgPid);
                IntPtr fgRoot = GetAncestor(fg, GA_ROOT);
                if (fgRoot == IntPtr.Zero) fgRoot = fg;

                if (ignorePids.Contains((int)fgPid) || ignoreHwnds.Contains(fg.ToInt64()) || ignoreHwnds.Contains(fgRoot.ToInt64()))
                {
                    return;
                }

                if (captureMode == "locked_window" && !IsWindowAllowedLocked(fg, fgRoot, targetHwnd))
                {
                    return;
                }

                // Never capture shortcut events while a password field has focus
                bool focusedIsPassword = false;
                string focusedName = "";
                try
                {
                    AutomationElement focused = AutomationElement.FocusedElement;
                    if (focused != null)
                    {
                        focusedIsPassword = focused.Current.IsPassword;
                        focusedName = CleanLabel(focused.Current.Name);
                    }
                }
                catch { }

                if (focusedIsPassword) return;

                Screen screen = Screen.FromHandle(fgRoot);
                Rectangle rect = ResolveCaptureRect(captureMode, targetHwnd, captureRegion, fgRoot, screen.Bounds, -1, -1);
                string fileName = NextFileName();
                string fullPath = Path.Combine(outDir, fileName);

                using (Bitmap bmp = CaptureScreenRect(rect))
                {
                    bmp.Save(fullPath, ImageFormat.Png);
                }

                string winTitle = ReadWindowTitle(fgRoot);
                string procName = ReadProcessName(fgPid);
                string pageDomain = TryExtractBrowserDomain(fgRoot, procName, captureBrowserUrl);
                string stepTitle = "Press " + job.Shortcut;
                if (!string.IsNullOrEmpty(focusedName))
                {
                    stepTitle += " in \"" + focusedName + "\"";
                }
                else if (!string.IsNullOrEmpty(procName))
                {
                    stepTitle += " in " + FriendlyAppName(procName);
                }

                string stepId = "step_" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + "_" + Interlocked.Increment(ref _seqCounter);
                _lastStepWasEdit = false;
                Emit(new Dictionary<string, object>
                {
                    { "event", "step" },
                    { "stepId", stepId },
                    { "action", "shortcut" },
                    { "shortcut", job.Shortcut },
                    { "title", stepTitle },
                    { "imageFile", fileName },
                    { "imageWidth", rect.Width },
                    { "imageHeight", rect.Height },
                    { "clickXRatio", 0.5 },
                    { "clickYRatio", 0.5 },
                    { "hasClick", false },
                    { "windowTitle", winTitle },
                    { "processName", procName },
                    { "pageDomain", pageDomain },
                    { "controlName", focusedName },
                    { "controlType", "Shortcut" },
                    { "sensitive", false },
                    { "timestamp", DateTime.UtcNow.ToString("o") }
                });
                return;
            }

            // Click job
            if (captureMode == "region" && !captureRegion.IsEmpty && !captureRegion.Contains(job.X, job.Y))
            {
                return;
            }

            POINT pt = new POINT { x = job.X, y = job.Y };
            IntPtr hwnd = WindowFromPoint(pt);
            IntPtr rootHwnd = hwnd != IntPtr.Zero ? GetAncestor(hwnd, GA_ROOT) : IntPtr.Zero;
            if (rootHwnd == IntPtr.Zero) rootHwnd = hwnd;

            uint pid = 0;
            if (rootHwnd != IntPtr.Zero) GetWindowThreadProcessId(rootHwnd, out pid);
            else if (hwnd != IntPtr.Zero) GetWindowThreadProcessId(hwnd, out pid);

            if (ignorePids.Contains((int)pid) ||
                (hwnd != IntPtr.Zero && ignoreHwnds.Contains(hwnd.ToInt64())) ||
                (rootHwnd != IntPtr.Zero && ignoreHwnds.Contains(rootHwnd.ToInt64())))
            {
                return;
            }

            if (captureMode == "locked_window" && !IsWindowAllowedLocked(hwnd, rootHwnd, targetHwnd))
            {
                return;
            }

            // Smart double-click upgrade check
            uint dblMs = GetDoubleClickTime();
            if (dblMs < 200 || dblMs > 900) dblMs = 500;
            if (captureDoubleClicks &&
                job.Button == "left" &&
                _lastStepId != null &&
                _lastClickButton == "left" &&
                (job.TickMs - _lastClickTick) <= (long)dblMs &&
                Math.Abs(job.X - _lastClickX) <= 6 &&
                Math.Abs(job.Y - _lastClickY) <= 6)
            {
                string upgradedTitle = string.IsNullOrEmpty(_lastClickControl)
                    ? "Double-click here"
                    : "Double-click \"" + _lastClickControl + "\"";

                Emit(new Dictionary<string, object>
                {
                    { "event", "step_upgrade" },
                    { "stepId", _lastStepId },
                    { "action", "double_click" },
                    { "title", upgradedTitle }
                });
                _lastClickTick = 0;
                return;
            }

            // Capture screenshot BEFORE menus close or UIA COM delays
            Screen clickedScreen = Screen.FromPoint(new System.Drawing.Point(job.X, job.Y));
            Rectangle captureRect = ResolveCaptureRect(captureMode, targetHwnd, captureRegion, rootHwnd, clickedScreen.Bounds, job.X, job.Y);

            string imgFileName = NextFileName();
            string imgFullPath = Path.Combine(outDir, imgFileName);
            using (Bitmap bitmap = CaptureScreenRect(captureRect))
            {
                bitmap.Save(imgFullPath, ImageFormat.Png);
            }

            // Inspect UI Automation safely
            string controlName = "";
            string controlType = "";
            bool isPassword = false;
            Dictionary<string, double> boxRatio = null;

            InspectElementAt(job.X, job.Y, captureRect, out controlName, out controlType, out isPassword, out boxRatio);

            string windowTitle = ReadWindowTitle(rootHwnd != IntPtr.Zero ? rootHwnd : hwnd);
            string processName = ReadProcessName(pid);
            string clickPageDomain = TryExtractBrowserDomain(rootHwnd != IntPtr.Zero ? rootHwnd : hwnd, processName, captureBrowserUrl);

            double clickXRatio = Clamp01((double)(job.X - captureRect.Left) / Math.Max(1, captureRect.Width));
            double clickYRatio = Clamp01((double)(job.Y - captureRect.Top) / Math.Max(1, captureRect.Height));

            string generatedTitle = BuildClickTitle(job.Button, controlName, controlType, windowTitle, processName, isPassword);
            string newStepId = "step_" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + "_" + Interlocked.Increment(ref _seqCounter);

            _lastStepId = newStepId;
            _lastClickX = job.X;
            _lastClickY = job.Y;
            _lastClickTick = job.TickMs;
            _lastClickButton = job.Button;
            _lastClickControl = controlName;
            _lastStepWasEdit = !isPassword && (controlType == "Edit" || controlType == "Document" || controlType == "ComboBox");
            _typingUpgradedStepId = null;

            Dictionary<string, object> payload = new Dictionary<string, object>
            {
                { "event", "step" },
                { "stepId", newStepId },
                { "action", job.Button == "right" ? "right_click" : (job.Button == "middle" ? "middle_click" : "click") },
                { "button", job.Button },
                { "title", generatedTitle },
                { "imageFile", imgFileName },
                { "imageWidth", captureRect.Width },
                { "imageHeight", captureRect.Height },
                { "clickXRatio", Math.Round(clickXRatio, 5) },
                { "clickYRatio", Math.Round(clickYRatio, 5) },
                { "hasClick", true },
                { "windowTitle", windowTitle },
                { "processName", processName },
                { "pageDomain", clickPageDomain },
                { "controlName", controlName },
                { "controlType", controlType },
                { "sensitive", isPassword },
                { "timestamp", DateTime.UtcNow.ToString("o") }
            };

            if (boxRatio != null)
            {
                payload["targetBox"] = boxRatio;
            }

            Emit(payload);
        }

        private static bool IsWindowAllowedLocked(IntPtr hwnd, IntPtr rootHwnd, long targetHwnd)
        {
            if (targetHwnd == 0) return true;
            IntPtr tPtr = new IntPtr(targetHwnd);
            if (hwnd == tPtr || rootHwnd == tPtr) return true;
            if (rootHwnd != IntPtr.Zero)
            {
                IntPtr owner = GetWindow(rootHwnd, GW_OWNER);
                if (owner == tPtr) return true;

                uint targetPid = 0;
                uint rootPid = 0;
                GetWindowThreadProcessId(tPtr, out targetPid);
                GetWindowThreadProcessId(rootHwnd, out rootPid);
                if (targetPid != 0 && targetPid == rootPid)
                {
                    // Allow child popups/menus belonging to the locked app process
                    return true;
                }
            }
            return false;
        }

        private static Rectangle ResolveCaptureRect(
            string mode,
            long targetHwnd,
            Rectangle captureRegion,
            IntPtr activeRootHwnd,
            Rectangle monitorBounds,
            int clickX,
            int clickY)
        {
            if (mode == "region" && !captureRegion.IsEmpty && captureRegion.Width >= 40 && captureRegion.Height >= 40)
            {
                return captureRegion;
            }

            if (mode == "locked_window" && targetHwnd != 0 && IsWindow((IntPtr)targetHwnd))
            {
                Rectangle lockedRect = GetWindowBounds((IntPtr)targetHwnd);
                Screen lockedScreen = Screen.FromHandle((IntPtr)targetHwnd);
                lockedRect = Rectangle.Intersect(lockedRect, lockedScreen.Bounds);
                if (lockedRect.Width >= 140 && lockedRect.Height >= 100)
                {
                    return lockedRect;
                }
            }

            if (mode == "window" && activeRootHwnd != IntPtr.Zero)
            {
                Rectangle winRect = GetWindowBounds(activeRootHwnd);
                winRect = Rectangle.Intersect(winRect, monitorBounds);
                if (winRect.Width >= 180 && winRect.Height >= 140)
                {
                    if (clickX < 0 || winRect.Contains(clickX, clickY))
                    {
                        return winRect;
                    }
                }
            }

            return monitorBounds;
        }

        private static Rectangle GetWindowBounds(IntPtr hWnd)
        {
            if (hWnd == IntPtr.Zero) return Rectangle.Empty;
            RECT r;
            bool ok = (DwmGetWindowAttribute(hWnd, DWMWA_EXTENDED_FRAME_BOUNDS, out r, Marshal.SizeOf(typeof(RECT))) == 0);
            if (!ok)
            {
                ok = GetWindowRect(hWnd, out r);
            }
            if (!ok) return Rectangle.Empty;
            return Rectangle.FromLTRB(r.Left, r.Top, r.Right, r.Bottom);
        }

        private static Bitmap CaptureScreenRect(Rectangle rect)
        {
            int w = Math.Max(1, rect.Width);
            int h = Math.Max(1, rect.Height);
            Bitmap bmp = new Bitmap(w, h, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.CopyFromScreen(rect.Left, rect.Top, 0, 0, new System.Drawing.Size(w, h), CopyPixelOperation.SourceCopy);
            }
            return bmp;
        }

        private static void InspectElementAt(
            int x,
            int y,
            Rectangle captureRect,
            out string controlName,
            out string controlType,
            out bool isPassword,
            out Dictionary<string, double> boxRatio)
        {
            controlName = "";
            controlType = "";
            isPassword = false;
            boxRatio = null;

            try
            {
                AutomationElement el = AutomationElement.FromPoint(new System.Windows.Point(x, y));
                if (el == null) return;

                isPassword = el.Current.IsPassword;
                controlType = FriendlyControlType(el.Current.ControlType);
                controlName = CleanLabel(el.Current.Name);

                Rect bounds = el.Current.BoundingRectangle;

                // Walk up up to 3 parent elements if clicked inner graphic/text span lacks an accessible label
                if (string.IsNullOrEmpty(controlName))
                {
                    TreeWalker walker = TreeWalker.ControlViewWalker;
                    AutomationElement cur = el;
                    for (int depth = 0; depth < 3; depth++)
                    {
                        AutomationElement parent = walker.GetParent(cur);
                        if (parent == null) break;
                        string pName = CleanLabel(parent.Current.Name);
                        string pType = FriendlyControlType(parent.Current.ControlType);
                        if (!string.IsNullOrEmpty(pName) && pType != "Window" && pType != "Pane")
                        {
                            controlName = pName;
                            controlType = pType;
                            if (!parent.Current.BoundingRectangle.IsEmpty)
                            {
                                bounds = parent.Current.BoundingRectangle;
                            }
                            break;
                        }
                        cur = parent;
                    }
                }

                if (!bounds.IsEmpty && bounds.Width > 2 && bounds.Height > 2 &&
                    bounds.Width < captureRect.Width * 0.85 && bounds.Height < captureRect.Height * 0.85)
                {
                    double bx = Clamp01((bounds.Left - captureRect.Left) / Math.Max(1, captureRect.Width));
                    double by = Clamp01((bounds.Top - captureRect.Top) / Math.Max(1, captureRect.Height));
                    double br = Clamp01((bounds.Right - captureRect.Left) / Math.Max(1, captureRect.Width));
                    double bb = Clamp01((bounds.Bottom - captureRect.Top) / Math.Max(1, captureRect.Height));
                    if (br > bx && bb > by)
                    {
                        boxRatio = new Dictionary<string, double>
                        {
                            { "x", Math.Round(bx, 5) },
                            { "y", Math.Round(by, 5) },
                            { "w", Math.Round(br - bx, 5) },
                            { "h", Math.Round(bb - by, 5) }
                        };
                    }
                }
            }
            catch
            {
                // Best effort only — UIA is optional enrichment
            }
        }

        private static string FriendlyControlType(ControlType ct)
        {
            if (ct == null) return "";
            if (ct == ControlType.Button) return "Button";
            if (ct == ControlType.MenuItem) return "MenuItem";
            if (ct == ControlType.Edit) return "Edit";
            if (ct == ControlType.Document) return "Document";
            if (ct == ControlType.Hyperlink) return "Link";
            if (ct == ControlType.TabItem) return "Tab";
            if (ct == ControlType.CheckBox) return "Checkbox";
            if (ct == ControlType.RadioButton) return "Radio";
            if (ct == ControlType.ComboBox) return "Dropdown";
            if (ct == ControlType.ListItem) return "Item";
            if (ct == ControlType.TreeItem) return "TreeItem";
            if (ct == ControlType.Window) return "Window";
            if (ct == ControlType.Pane) return "Pane";
            string prog = ct.ProgrammaticName ?? "";
            int dot = prog.LastIndexOf('.');
            return dot >= 0 ? prog.Substring(dot + 1) : prog;
        }

        private static string CleanLabel(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string trimmed = string.Join(" ", raw.Trim().Split(new[] { ' ', '\t', '\r', '\n' }, StringSplitOptions.RemoveEmptyEntries));
            if (trimmed.Length > 48)
            {
                trimmed = trimmed.Substring(0, 45).TrimEnd() + "...";
            }
            return trimmed;
        }

        private static string BuildClickTitle(string button, string controlName, string controlType, string windowTitle, string processName, bool isPassword)
        {
            if (isPassword)
            {
                return "Enter password (auto-protected)";
            }

            if (button == "right")
            {
                if (!string.IsNullOrEmpty(controlName)) return "Right-click \"" + controlName + "\"";
                if (!string.IsNullOrEmpty(processName)) return "Right-click in " + FriendlyAppName(processName);
                return "Right-click here";
            }

            if (button == "middle")
            {
                if (!string.IsNullOrEmpty(controlName)) return "Middle-click \"" + controlName + "\"";
                return "Middle-click here";
            }

            if (controlType == "Edit" || controlType == "Document")
            {
                if (!string.IsNullOrEmpty(controlName)) return "Click \"" + controlName + "\" field";
                return "Click text field";
            }

            if (controlType == "Checkbox")
            {
                if (!string.IsNullOrEmpty(controlName)) return "Toggle \"" + controlName + "\"";
                return "Toggle checkbox";
            }

            if (controlType == "Dropdown")
            {
                if (!string.IsNullOrEmpty(controlName)) return "Open \"" + controlName + "\" dropdown";
                return "Open dropdown";
            }

            if (!string.IsNullOrEmpty(controlName))
            {
                return "Click \"" + controlName + "\"";
            }

            if (!string.IsNullOrEmpty(processName))
            {
                return "Click in " + FriendlyAppName(processName);
            }

            if (!string.IsNullOrEmpty(windowTitle))
            {
                return "Click in " + CleanLabel(windowTitle);
            }

            return "Click here";
        }

        private static string FriendlyAppName(string proc)
        {
            if (string.IsNullOrEmpty(proc)) return "App";
            string lower = proc.ToLowerInvariant();
            if (lower == "chrome") return "Chrome";
            if (lower == "msedge") return "Edge";
            if (lower == "firefox") return "Firefox";
            if (lower == "explorer") return "File Explorer";
            if (lower == "code") return "VS Code";
            if (lower == "excel") return "Excel";
            if (lower == "winword") return "Word";
            if (lower == "powerpnt") return "PowerPoint";
            if (lower == "applicationframehost") return "Windows App";
            return char.ToUpperInvariant(proc[0]) + (proc.Length > 1 ? proc.Substring(1) : "");
        }

        private static string ReadWindowTitle(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero) return "";
            try
            {
                StringBuilder sb = new StringBuilder(512);
                GetWindowText(hwnd, sb, sb.Capacity);
                return CleanLabel(sb.ToString());
            }
            catch
            {
                return "";
            }
        }

        private static string ReadProcessName(uint pid)
        {
            if (pid == 0) return "";
            try
            {
                using (Process p = Process.GetProcessById((int)pid))
                {
                    return p.ProcessName;
                }
            }
            catch
            {
                return "";
            }
        }

        private static bool IsBrowserProcess(string procName)
        {
            if (string.IsNullOrEmpty(procName)) return false;
            string l = procName.ToLowerInvariant();
            return l == "chrome" || l == "msedge" || l == "brave" || l == "vivaldi" || l == "opera" || l == "firefox";
        }

        private static string TryExtractBrowserDomain(IntPtr rootHwnd, string procName, bool enabled)
        {
            if (!enabled || rootHwnd == IntPtr.Zero || !IsBrowserProcess(procName)) return "";
            try
            {
                AutomationElement root = AutomationElement.FromHandle(rootHwnd);
                if (root == null) return "";

                int visited = 0;
                Queue<KeyValuePair<AutomationElement, int>> q = new Queue<KeyValuePair<AutomationElement, int>>();
                q.Enqueue(new KeyValuePair<AutomationElement, int>(root, 0));
                TreeWalker walker = TreeWalker.ControlViewWalker;

                while (q.Count > 0 && visited < 120)
                {
                    KeyValuePair<AutomationElement, int> item = q.Dequeue();
                    AutomationElement el = item.Key;
                    int depth = item.Value;
                    visited++;

                    ControlType ct = el.Current.ControlType;
                    if (ct == ControlType.Document) continue; // skip web page DOM

                    if (ct == ControlType.Edit)
                    {
                        string name = (el.Current.Name ?? "").ToLowerInvariant();
                        if (name.Contains("address") || name.Contains("location") || name.Contains("url") || name.Contains("search or enter"))
                        {
                            object vpObj;
                            if (el.TryGetCurrentPattern(ValuePattern.Pattern, out vpObj))
                            {
                                ValuePattern vp = vpObj as ValuePattern;
                                if (vp != null)
                                {
                                    return SanitizeDomainFromUrl(vp.Current.Value);
                                }
                            }
                        }
                    }

                    if (depth >= 6) continue;
                    AutomationElement child = walker.GetFirstChild(el);
                    while (child != null)
                    {
                        if (child.Current.ControlType != ControlType.Document)
                        {
                            q.Enqueue(new KeyValuePair<AutomationElement, int>(child, depth + 1));
                        }
                        child = walker.GetNextSibling(child);
                    }
                }
            }
            catch { }
            return "";
        }

        private static string SanitizeDomainFromUrl(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "";
            string trimmed = raw.Trim();
            if (trimmed.Contains(" ")) return ""; // plain search query, not URL

            string withScheme = trimmed.Contains("://") ? trimmed : ("https://" + trimmed);
            Uri uri;
            if (Uri.TryCreate(withScheme, UriKind.Absolute, out uri))
            {
                if (!string.IsNullOrEmpty(uri.Host))
                {
                    string pathPart = uri.AbsolutePath ?? "";
                    if (pathPart == "/") pathPart = "";
                    if (pathPart.Length > 36) pathPart = pathPart.Substring(0, 36) + "...";
                    return uri.Host + pathPart;
                }
            }
            return "";
        }

        private static List<Dictionary<string, object>> EnumerateSelectableWindows()
        {
            List<Dictionary<string, object>> results = new List<Dictionary<string, object>>();
            HashSet<int> ignorePids;
            HashSet<long> ignoreHwnds;

            lock (ConfigLock)
            {
                ignorePids = new HashSet<int>(_ignorePids);
                ignoreHwnds = new HashSet<long>(_ignoreHwnds);
            }

            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hWnd) || IsIconic(hWnd)) return true;
                long hwndLong = hWnd.ToInt64();
                if (ignoreHwnds.Contains(hwndLong)) return true;

                uint pid = 0;
                GetWindowThreadProcessId(hWnd, out pid);
                if (ignorePids.Contains((int)pid)) return true;

                string title = ReadWindowTitle(hWnd);
                if (string.IsNullOrWhiteSpace(title)) return true;

                Rectangle rect = GetWindowBounds(hWnd);
                if (rect.Width < 120 || rect.Height < 80) return true;

                string proc = ReadProcessName(pid);
                if (proc.Equals("TextInputHost", StringComparison.OrdinalIgnoreCase) ||
                    proc.Equals("ShellExperienceHost", StringComparison.OrdinalIgnoreCase))
                {
                    return true;
                }

                results.Add(new Dictionary<string, object>
                {
                    { "hwnd", hwndLong },
                    { "pid", (int)pid },
                    { "processName", proc },
                    { "friendlyApp", FriendlyAppName(proc) },
                    { "title", title },
                    { "rect", new Dictionary<string, int>
                        {
                            { "x", rect.Left },
                            { "y", rect.Top },
                            { "w", rect.Width },
                            { "h", rect.Height }
                        }
                    }
                });
                return true;
            }, IntPtr.Zero);

            return results;
        }

        private static string NextFileName()
        {
            long id = Interlocked.Increment(ref _seqCounter);
            return "step-" + DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() + "-" + id.ToString("D4") + ".png";
        }

        private static double Clamp01(double v)
        {
            if (double.IsNaN(v) || double.IsInfinity(v)) return 0.5;
            if (v < 0.0) return 0.0;
            if (v > 1.0) return 1.0;
            return v;
        }

        private static void StdinLoop()
        {
            try
            {
                string line;
                while ((line = Console.In.ReadLine()) != null)
                {
                    line = line.Trim();
                    if (line.Length == 0) continue;

                    try
                    {
                        Dictionary<string, object> msg = Json.Deserialize<Dictionary<string, object>>(line);
                        if (msg == null || !msg.ContainsKey("cmd")) continue;
                        HandleCommand(msg);
                    }
                    catch (Exception ex)
                    {
                        Emit(new Dictionary<string, object>
                        {
                            { "event", "error" },
                            { "message", "Bad command: " + ex.Message }
                        });
                    }
                }
            }
            catch { }
            finally
            {
                if (_appContext != null)
                {
                    try { _appContext.ExitThread(); } catch { }
                }
            }
        }

        private static void HandleCommand(Dictionary<string, object> msg)
        {
            string cmd = Convert.ToString(msg["cmd"]);

            if (cmd == "ping")
            {
                Emit(new Dictionary<string, object> { { "event", "pong" } });
                return;
            }

            if (cmd == "ocr")
            {
                string reqId = msg.ContainsKey("requestId") && msg["requestId"] != null ? Convert.ToString(msg["requestId"]) : "";
                string imgPath = msg.ContainsKey("imagePath") && msg["imagePath"] != null ? Convert.ToString(msg["imagePath"]) : "";
                ThreadPool.QueueUserWorkItem(delegate { RunOcrJob(reqId, imgPath); });
                return;
            }

            if (cmd == "list_windows")
            {
                Emit(new Dictionary<string, object>
                {
                    { "event", "windows_list" },
                    { "windows", EnumerateSelectableWindows() }
                });
                return;
            }

            if (cmd == "window_at")
            {
                int wx = msg.ContainsKey("x") ? Convert.ToInt32(msg["x"]) : 0;
                int wy = msg.ContainsKey("y") ? Convert.ToInt32(msg["y"]) : 0;
                IntPtr hwnd = WindowFromPoint(new POINT { x = wx, y = wy });
                IntPtr root = hwnd != IntPtr.Zero ? GetAncestor(hwnd, GA_ROOT) : IntPtr.Zero;
                if (root == IntPtr.Zero) root = hwnd;
                uint pid = 0;
                if (root != IntPtr.Zero) GetWindowThreadProcessId(root, out pid);
                Rectangle bounds = GetWindowBounds(root);
                string proc = ReadProcessName(pid);

                Emit(new Dictionary<string, object>
                {
                    { "event", "window_at_result" },
                    { "hwnd", root != IntPtr.Zero ? root.ToInt64() : 0L },
                    { "pid", (int)pid },
                    { "processName", proc },
                    { "friendlyApp", FriendlyAppName(proc) },
                    { "title", ReadWindowTitle(root) },
                    { "rect", new Dictionary<string, int>
                        {
                            { "x", bounds.Left },
                            { "y", bounds.Top },
                            { "w", bounds.Width },
                            { "h", bounds.Height }
                        }
                    }
                });
                return;
            }

            if (cmd == "configure")
            {
                lock (ConfigLock)
                {
                    if (msg.ContainsKey("outputDir") && msg["outputDir"] != null)
                    {
                        _outputDir = Convert.ToString(msg["outputDir"]);
                    }
                    if (msg.ContainsKey("captureMode") && msg["captureMode"] != null)
                    {
                        string mode = Convert.ToString(msg["captureMode"]);
                        if (mode == "monitor" || mode == "window" || mode == "locked_window" || mode == "region")
                        {
                            _captureMode = mode;
                        }
                    }
                    if (msg.ContainsKey("targetHwnd") && msg["targetHwnd"] != null)
                    {
                        _targetHwnd = Convert.ToInt64(msg["targetHwnd"]);
                    }
                    else if (!msg.ContainsKey("targetHwnd"))
                    {
                        _targetHwnd = 0;
                    }
                    if (msg.ContainsKey("captureRegion") && msg["captureRegion"] != null)
                    {
                        Dictionary<string, object> r = msg["captureRegion"] as Dictionary<string, object>;
                        if (r != null && r.ContainsKey("x") && r.ContainsKey("y") && r.ContainsKey("w") && r.ContainsKey("h"))
                        {
                            _captureRegion = new Rectangle(
                                Convert.ToInt32(r["x"]),
                                Convert.ToInt32(r["y"]),
                                Math.Max(1, Convert.ToInt32(r["w"])),
                                Math.Max(1, Convert.ToInt32(r["h"]))
                            );
                        }
                        else
                        {
                            _captureRegion = Rectangle.Empty;
                        }
                    }
                    if (msg.ContainsKey("captureShortcuts") && msg["captureShortcuts"] != null)
                    {
                        _captureShortcuts = Convert.ToBoolean(msg["captureShortcuts"]);
                    }
                    if (msg.ContainsKey("captureDoubleClicks") && msg["captureDoubleClicks"] != null)
                    {
                        _captureDoubleClicks = Convert.ToBoolean(msg["captureDoubleClicks"]);
                    }
                    if (msg.ContainsKey("captureTypedFields") && msg["captureTypedFields"] != null)
                    {
                        _captureTypedFields = Convert.ToBoolean(msg["captureTypedFields"]);
                    }
                    if (msg.ContainsKey("captureBrowserUrl") && msg["captureBrowserUrl"] != null)
                    {
                        _captureBrowserUrl = Convert.ToBoolean(msg["captureBrowserUrl"]);
                    }
                    if (msg.ContainsKey("ignoreShortcuts") && msg["ignoreShortcuts"] != null)
                    {
                        _ignoreShortcuts.Clear();
                        System.Collections.IEnumerable sList = msg["ignoreShortcuts"] as System.Collections.IEnumerable;
                        if (sList != null)
                        {
                            foreach (object sItem in sList)
                            {
                                string sVal = Convert.ToString(sItem);
                                if (!string.IsNullOrWhiteSpace(sVal))
                                {
                                    _ignoreShortcuts.Add(sVal.Trim().ToUpperInvariant());
                                }
                            }
                        }
                    }
                    if (msg.ContainsKey("ignorePids") && msg["ignorePids"] != null)
                    {
                        _ignorePids.Clear();
                        try { _ignorePids.Add(Process.GetCurrentProcess().Id); } catch { }
                        System.Collections.IEnumerable list = msg["ignorePids"] as System.Collections.IEnumerable;
                        if (list != null)
                        {
                            foreach (object item in list)
                            {
                                _ignorePids.Add(Convert.ToInt32(item));
                            }
                        }
                    }
                    if (msg.ContainsKey("ignoreHwnds") && msg["ignoreHwnds"] != null)
                    {
                        _ignoreHwnds.Clear();
                        System.Collections.IEnumerable list = msg["ignoreHwnds"] as System.Collections.IEnumerable;
                        if (list != null)
                        {
                            foreach (object item in list)
                            {
                                _ignoreHwnds.Add(Convert.ToInt64(item));
                            }
                        }
                    }
                }
                Emit(new Dictionary<string, object> { { "event", "configured" } });
                return;
            }

            if (cmd == "start")
            {
                _lastStepId = null;
                _lastClickTick = 0;
                _lastStepWasEdit = false;
                _typingUpgradedStepId = null;
                _paused = false;
                _recording = true;
                Emit(new Dictionary<string, object> { { "event", "started" } });
                return;
            }

            if (cmd == "pause")
            {
                _paused = true;
                Emit(new Dictionary<string, object> { { "event", "paused" } });
                return;
            }

            if (cmd == "resume")
            {
                _paused = false;
                _recording = true;
                Emit(new Dictionary<string, object> { { "event", "resumed" } });
                return;
            }

            if (cmd == "stop")
            {
                _recording = false;
                _paused = false;
                WorkerIdle.WaitOne(1500);
                Emit(new Dictionary<string, object> { { "event", "stopped" } });
                return;
            }

            if (cmd == "snap")
            {
                string title = msg.ContainsKey("title") && msg["title"] != null ? Convert.ToString(msg["title"]) : "Manual snapshot";
                EnqueueJob(new CaptureJob
                {
                    Kind = "manual",
                    ManualTitle = title,
                    TickMs = Environment.TickCount & int.MaxValue
                });
                return;
            }

            if (cmd == "exclude_hwnd" && msg.ContainsKey("hwnd"))
            {
                long hwndVal = Convert.ToInt64(msg["hwnd"]);
                IntPtr hwndPtr = new IntPtr(hwndVal);
                bool excluded = SetWindowDisplayAffinity(hwndPtr, WDA_EXCLUDEFROMCAPTURE);
                if (!excluded)
                {
                    excluded = SetWindowDisplayAffinity(hwndPtr, WDA_MONITOR);
                }
                Emit(new Dictionary<string, object>
                {
                    { "event", "hwnd_excluded" },
                    { "hwnd", hwndVal },
                    { "ok", excluded }
                });
                return;
            }

            if (cmd == "quit")
            {
                _recording = false;
                WorkerIdle.WaitOne(1500);
                _running = false;
                if (_appContext != null)
                {
                    try { _appContext.ExitThread(); } catch { }
                }
            }
        }

        private static T WaitWinRt<T>(Windows.Foundation.IAsyncOperation<T> op)
        {
            using (ManualResetEvent ev = new ManualResetEvent(false))
            {
                op.Completed = delegate { ev.Set(); };
                if (op.Status == Windows.Foundation.AsyncStatus.Started)
                {
                    ev.WaitOne();
                }
                return op.GetResults();
            }
        }

        private static void RunOcrJob(string requestId, string imagePath)
        {
            try
            {
                if (string.IsNullOrWhiteSpace(imagePath) || !File.Exists(imagePath))
                {
                    Emit(new Dictionary<string, object>
                    {
                        { "event", "ocr_result" },
                        { "requestId", requestId },
                        { "error", "Image file not found" },
                        { "lines", new List<object>() }
                    });
                    return;
                }

                OcrEngine engine = OcrEngine.TryCreateFromUserProfileLanguages();
                if (engine == null)
                {
                    engine = OcrEngine.TryCreateFromLanguage(new Language("en-US"));
                }
                if (engine == null)
                {
                    Emit(new Dictionary<string, object>
                    {
                        { "event", "ocr_result" },
                        { "requestId", requestId },
                        { "error", "Windows OCR engine unavailable for installed languages" },
                        { "lines", new List<object>() }
                    });
                    return;
                }

                string absPath = Path.GetFullPath(imagePath);
                StorageFile file = WaitWinRt(StorageFile.GetFileFromPathAsync(absPath));
                using (IRandomAccessStream stream = WaitWinRt(file.OpenAsync(FileAccessMode.Read)))
                {
                    BitmapDecoder decoder = WaitWinRt(BitmapDecoder.CreateAsync(stream));
                    double imgW = Math.Max(1.0, decoder.PixelWidth);
                    double imgH = Math.Max(1.0, decoder.PixelHeight);
                    SoftwareBitmap sb = WaitWinRt(decoder.GetSoftwareBitmapAsync());
                    try
                    {
                        OcrResult result = WaitWinRt(engine.RecognizeAsync(sb));
                        List<Dictionary<string, object>> lineList = new List<Dictionary<string, object>>();

                        if (result != null && result.Lines != null)
                        {
                            foreach (OcrLine line in result.Lines)
                            {
                                List<Dictionary<string, object>> wordList = new List<Dictionary<string, object>>();
                                if (line.Words != null)
                                {
                                    foreach (OcrWord word in line.Words)
                                    {
                                        Windows.Foundation.Rect r = word.BoundingRect;
                                        wordList.Add(new Dictionary<string, object>
                                        {
                                            { "text", word.Text ?? "" },
                                            { "x", Math.Round(Clamp01(r.X / imgW), 5) },
                                            { "y", Math.Round(Clamp01(r.Y / imgH), 5) },
                                            { "w", Math.Round(Clamp01(r.Width / imgW), 5) },
                                            { "h", Math.Round(Clamp01(r.Height / imgH), 5) }
                                        });
                                    }
                                }
                                lineList.Add(new Dictionary<string, object>
                                {
                                    { "text", line.Text ?? "" },
                                    { "words", wordList }
                                });
                            }
                        }

                        Emit(new Dictionary<string, object>
                        {
                            { "event", "ocr_result" },
                            { "requestId", requestId },
                            { "width", (int)imgW },
                            { "height", (int)imgH },
                            { "lines", lineList }
                        });
                    }
                    finally
                    {
                        if (sb != null) sb.Dispose();
                    }
                }
            }
            catch (Exception ex)
            {
                Emit(new Dictionary<string, object>
                {
                    { "event", "ocr_result" },
                    { "requestId", requestId },
                    { "error", ex.Message },
                    { "lines", new List<object>() }
                });
            }
        }

        private static void Emit(Dictionary<string, object> payload)
        {
            string line = Json.Serialize(payload);
            lock (StdoutLock)
            {
                Console.Out.WriteLine(line);
                Console.Out.Flush();
            }
        }
    }
}
