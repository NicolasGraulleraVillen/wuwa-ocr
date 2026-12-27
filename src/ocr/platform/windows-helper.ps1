# Windows helper of the OCR. It only does three things: capture the game window,
# move the mouse / click / turn the wheel, and read the mouse position. It does not
# read or change the game's memory or files.
#
# Protocol: one command per line on stdin, one reply per line on stdout.
#   window                 -> "ok <x> <y> <width> <height>" (client area on screen) or "none"
#   focus                  -> "ok" (brings the game to the front)
#   elevation              -> "ok <this program> <game>" (yes/no/unknown/no-game: administrator rights)
#   foreground             -> "ok 1" if the game is in the foreground, else "ok 0 <process | title>"
#   capture <file>         -> "ok <width> <height>" (headerless BGRA written to <file>)
#   click <x> <y>          -> "ok"   (coordinates relative to the client area)
#   scroll <x> <y> <n>     -> "ok"   (n > 0 scrolls the list down)
#   cursor                 -> "ok <x> <y>" (relative to the client area)
#   cancelkey              -> "ok 1" if Esc or F8 was pressed since the last query, else "ok 0"
#   exit
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;

public static class WuwaOcr {
  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L; public int T; public int R; public int B; }
  [DllImport("user32.dll")] static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr h, ref POINT p);
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] static extern bool AllowSetForegroundWindow(int pid);
  [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
  [DllImport("user32.dll")] static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT p);
  [DllImport("user32.dll")] static extern short GetAsyncKeyState(int vk);
  [StructLayout(LayoutKind.Sequential)] struct MOUSEINPUT { public int dx; public int dy; public int mouseData; public uint dwFlags; public uint time; public IntPtr dwExtraInfo; }
  [StructLayout(LayoutKind.Sequential)] struct INPUT { public int type; public MOUSEINPUT mi; }
  [DllImport("user32.dll", SetLastError = true)] static extern uint SendInput(uint n, INPUT[] inputs, int size);
  [DllImport("user32.dll")] static extern int GetSystemMetrics(int i);
  const uint MOVE = 0x0001, LEFTDOWN = 0x0002, LEFTUP = 0x0004, WHEEL = 0x0800, ABSOLUTE = 0x8000, VIRTUALDESK = 0x4000;

  static IntPtr hwnd = IntPtr.Zero;
  public static void Init() { SetProcessDPIAware(); }

  public static IntPtr Find() {
    foreach (var name in new[] { "Client-Win64-Shipping", "Wuthering Waves" }) {
      foreach (var p in Process.GetProcessesByName(name)) {
        if (p.MainWindowHandle != IntPtr.Zero) return p.MainWindowHandle;
      }
    }
    foreach (var p in Process.GetProcesses()) {
      try { if (p.MainWindowHandle != IntPtr.Zero && p.MainWindowTitle.StartsWith("Wuthering Waves")) return p.MainWindowHandle; } catch { }
    }
    return IntPtr.Zero;
  }

  /** Client area in screen coordinates; the primary screen if there is no game. */
  public static Rectangle Area() {
    if (hwnd == IntPtr.Zero) hwnd = Find();
    if (hwnd != IntPtr.Zero) {
      RECT r; POINT o = new POINT();
      if (GetClientRect(hwnd, out r) && ClientToScreen(hwnd, ref o) && r.R > 0) return new Rectangle(o.X, o.Y, r.R, r.B);
      hwnd = IntPtr.Zero;
    }
    var b = System.Windows.Forms.Screen.PrimaryScreen.Bounds;
    return b;
  }

  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr OpenProcess(uint access, bool inherit, uint pid);
  [DllImport("kernel32.dll")] static extern bool CloseHandle(IntPtr h);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool OpenProcessToken(IntPtr p, uint access, out IntPtr t);
  [DllImport("advapi32.dll", SetLastError = true)] static extern bool GetTokenInformation(IntPtr t, int cls, out int info, int len, out int ret);

  static string TokenElevated(IntPtr proc) {
    IntPtr tok;
    if (!OpenProcessToken(proc, 0x8, out tok)) return "unknown";
    int elev, ret;
    bool ok = GetTokenInformation(tok, 20, out elev, 4, out ret);
    CloseHandle(tok);
    return ok ? (elev != 0 ? "yes" : "no") : "unknown";
  }

  /**
   * "<this program> <game>": yes/no/unknown depending on administrator rights.
   * Windows does not let a program without them click on one that has them.
   */
  public static string Elevation() {
    string self = TokenElevated(Process.GetCurrentProcess().Handle);
    string game = "no-game";
    if (HasWindow()) {
      uint pid; GetWindowThreadProcessId(hwnd, out pid);
      IntPtr h = OpenProcess(0x1000, false, pid);
      if (h == IntPtr.Zero) game = "unknown";
      else { game = TokenElevated(h); CloseHandle(h); }
    }
    return self + " " + game;
  }

  public static bool HasWindow() { if (hwnd == IntPtr.Zero) hwnd = Find(); return hwnd != IntPtr.Zero; }

  public static void Focus() {
    if (!HasWindow()) return;
    if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
    if (SetForegroundWindow(hwnd) && IsForeground()) return;
    // Windows only lets a window come to the front after a key press:
    // simulate pressing and releasing Alt (does nothing in game) and retry.
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);
  }

  /** true when the game window is the one in the foreground. */
  public static bool IsForeground() { return HasWindow() && GetForegroundWindow() == hwnd; }

  /** Title and process of the foreground window (for the log). */
  public static string ForegroundInfo() {
    var h = GetForegroundWindow();
    foreach (var p in Process.GetProcesses()) {
      try { if (p.MainWindowHandle == h) return p.ProcessName + " | " + p.MainWindowTitle; } catch { }
    }
    return "unknown";
  }

  public static string Capture(string path) {
    var a = Area();
    using (var bmp = new Bitmap(a.Width, a.Height, PixelFormat.Format32bppArgb)) {
      using (var g = Graphics.FromImage(bmp)) g.CopyFromScreen(a.X, a.Y, 0, 0, a.Size);
      var d = bmp.LockBits(new Rectangle(0, 0, a.Width, a.Height), ImageLockMode.ReadOnly, PixelFormat.Format32bppArgb);
      var buf = new byte[a.Width * a.Height * 4];
      for (int y = 0; y < a.Height; y++) Marshal.Copy(d.Scan0 + y * d.Stride, buf, y * a.Width * 4, a.Width * 4);
      bmp.UnlockBits(d);
      File.WriteAllBytes(path, buf);
    }
    return a.Width + " " + a.Height;
  }

  // SendInput, like a real mouse: the game (Unreal) reads the mouse as "raw input"
  // and ignores SetCursorPos/mouse_event without movement, so clicks stayed on the
  // echo that was already selected.
  static void Send(int dx, int dy, int data, uint flags) {
    var inp = new INPUT[1];
    inp[0].type = 0;
    inp[0].mi = new MOUSEINPUT { dx = dx, dy = dy, mouseData = data, dwFlags = flags };
    if (SendInput(1, inp, Marshal.SizeOf(typeof(INPUT))) != 1)
      throw new Exception("SendInput failed (error " + Marshal.GetLastWin32Error() + "). Is the game running as administrator?");
  }

  static void AbsMove(int sx, int sy) {
    int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
    int nx = (int)Math.Round((sx - vx) * 65535.0 / Math.Max(1, vw - 1));
    int ny = (int)Math.Round((sy - vy) * 65535.0 / Math.Max(1, vh - 1));
    Send(nx, ny, 0, MOVE | ABSOLUTE | VIRTUALDESK);
  }

  /** Moves the mouse to the point in steps and wiggles it 1 px so the game registers it. */
  static void MoveTo(int x, int y) {
    var a = Area();
    int tx = a.X + x, ty = a.Y + y;
    POINT c; GetCursorPos(out c);
    for (int i = 1; i <= 4; i++) {
      AbsMove(c.X + (tx - c.X) * i / 4, c.Y + (ty - c.Y) * i / 4);
      System.Threading.Thread.Sleep(10);
    }
    Send(1, 0, 0, MOVE);
    System.Threading.Thread.Sleep(10);
    Send(-1, 0, 0, MOVE);
    System.Threading.Thread.Sleep(10);
    SetCursorPos(tx, ty);
  }

  public static void Click(int x, int y) {
    MoveTo(x, y);
    System.Threading.Thread.Sleep(40);
    Send(0, 0, 0, LEFTDOWN);
    System.Threading.Thread.Sleep(60);
    Send(0, 0, 0, LEFTUP);
  }

  public static void Scroll(int x, int y, int notches) {
    MoveTo(x, y);
    System.Threading.Thread.Sleep(30);
    int n = Math.Abs(notches);
    for (int i = 0; i < n; i++) {
      Send(0, 0, notches > 0 ? -120 : 120, WHEEL);
      System.Threading.Thread.Sleep(25);
    }
  }

  /** true if Esc or F8 was pressed since the last query (works with the game in front). */
  public static bool CancelKey() {
    bool esc = (GetAsyncKeyState(0x1B) & 1) != 0;
    bool f8 = (GetAsyncKeyState(0x77) & 1) != 0;
    return esc || f8;
  }

  public static string Cursor() { POINT p; GetCursorPos(out p); var a = Area(); return (p.X - a.X) + " " + (p.Y - a.Y); }
}
'@ -ReferencedAssemblies System.Drawing, System.Windows.Forms

[WuwaOcr]::Init()
[Console]::Out.WriteLine('ready')
while ($true) {
  $line = [Console]::In.ReadLine()
  if ($null -eq $line) { break }
  $p = $line.Trim() -split '\s+', 2
  try {
    switch ($p[0]) {
      'window' {
        if ([WuwaOcr]::HasWindow()) { $a = [WuwaOcr]::Area(); [Console]::Out.WriteLine("ok $($a.X) $($a.Y) $($a.Width) $($a.Height)") }
        else { [Console]::Out.WriteLine('none') }
      }
      'focus' { [WuwaOcr]::Focus(); [Console]::Out.WriteLine('ok') }
      'elevation' { [Console]::Out.WriteLine('ok ' + [WuwaOcr]::Elevation()) }
      'foreground' { if ([WuwaOcr]::IsForeground()) { [Console]::Out.WriteLine('ok 1') } else { [Console]::Out.WriteLine('ok 0 ' + ([WuwaOcr]::ForegroundInfo() -replace '\s+', ' ')) } }
      'capture' { [Console]::Out.WriteLine('ok ' + [WuwaOcr]::Capture($p[1])) }
      'click' { $a = $p[1] -split ' '; [WuwaOcr]::Click([int]$a[0], [int]$a[1]); [Console]::Out.WriteLine('ok') }
      'scroll' { $a = $p[1] -split ' '; [WuwaOcr]::Scroll([int]$a[0], [int]$a[1], [int]$a[2]); [Console]::Out.WriteLine('ok') }
      'cancelkey' { [Console]::Out.WriteLine('ok ' + [int][WuwaOcr]::CancelKey()) }
      'cursor' { [Console]::Out.WriteLine('ok ' + [WuwaOcr]::Cursor()) }
      'exit' { exit 0 }
      default { [Console]::Out.WriteLine("error unknown command: $($p[0])") }
    }
  } catch {
    [Console]::Out.WriteLine("error $($_.Exception.Message -replace '\s+', ' ')")
  }
}
