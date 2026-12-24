# Ayudante del OCR para Windows. Solo hace tres cosas: capturar la ventana del
# juego, mover el ratón / hacer clic / girar la rueda, y leer la posición del
# ratón. No lee ni modifica la memoria ni los ficheros del juego.
#
# Protocolo: una orden por línea en stdin, una respuesta por línea en stdout.
#   window                 -> "ok <x> <y> <ancho> <alto>" (área cliente en pantalla) o "none"
#   focus                  -> "ok" (trae el juego al frente)
#   elevation              -> "ok <este programa> <juego>" (si/no/desconocido/sin-juego: permisos de administrador)
#   foreground             -> "ok 1" si el juego está en primer plano, si no "ok 0 <proceso | título>"
#   capture <fichero>      -> "ok <ancho> <alto>" (BGRA sin cabecera en <fichero>)
#   click <x> <y>          -> "ok"   (coordenadas relativas al área cliente)
#   scroll <x> <y> <n>     -> "ok"   (n > 0 baja la lista)
#   cursor                 -> "ok <x> <y>" (relativas al área cliente)
#   cancelkey              -> "ok 1" si se pulsó Esc o F8 desde la última consulta, si no "ok 0"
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

  /** Área cliente en coordenadas de pantalla; si no hay juego, la pantalla principal. */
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
    if (!OpenProcessToken(proc, 0x8, out tok)) return "desconocido";
    int elev, ret;
    bool ok = GetTokenInformation(tok, 20, out elev, 4, out ret);
    CloseHandle(tok);
    return ok ? (elev != 0 ? "si" : "no") : "desconocido";
  }

  /**
   * "<este programa> <juego>": si/no/desconocido según tengan permisos de administrador.
   * Windows no deja que un programa sin permisos haga clic en uno que los tiene.
   */
  public static string Elevation() {
    string self = TokenElevated(Process.GetCurrentProcess().Handle);
    string game = "sin-juego";
    if (HasWindow()) {
      uint pid; GetWindowThreadProcessId(hwnd, out pid);
      IntPtr h = OpenProcess(0x1000, false, pid);
      if (h == IntPtr.Zero) game = "desconocido";
      else { game = TokenElevated(h); CloseHandle(h); }
    }
    return self + " " + game;
  }

  public static bool HasWindow() { if (hwnd == IntPtr.Zero) hwnd = Find(); return hwnd != IntPtr.Zero; }

  public static void Focus() {
    if (!HasWindow()) return;
    if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
    if (SetForegroundWindow(hwnd) && IsForeground()) return;
    // Windows solo deja traer una ventana al frente tras una pulsación de teclado:
    // se simula pulsar y soltar Alt (no hace nada en el juego) y se reintenta.
    keybd_event(0x12, 0, 0, UIntPtr.Zero);
    keybd_event(0x12, 0, 2, UIntPtr.Zero);
    BringWindowToTop(hwnd);
    SetForegroundWindow(hwnd);
  }

  /** true si la ventana del juego es la que está en primer plano. */
  public static bool IsForeground() { return HasWindow() && GetForegroundWindow() == hwnd; }

  /** Título y proceso de la ventana en primer plano (para el registro). */
  public static string ForegroundInfo() {
    var h = GetForegroundWindow();
    foreach (var p in Process.GetProcesses()) {
      try { if (p.MainWindowHandle == h) return p.ProcessName + " | " + p.MainWindowTitle; } catch { }
    }
    return "desconocida";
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

  // Entrada con SendInput, como un ratón real: el juego (Unreal) lee el ratón
  // como "raw input" y no se entera de SetCursorPos/mouse_event sin movimiento,
  // así que los clics se quedaban en el echo que ya estaba seleccionado.
  static void Send(int dx, int dy, int data, uint flags) {
    var inp = new INPUT[1];
    inp[0].type = 0;
    inp[0].mi = new MOUSEINPUT { dx = dx, dy = dy, mouseData = data, dwFlags = flags };
    if (SendInput(1, inp, Marshal.SizeOf(typeof(INPUT))) != 1)
      throw new Exception("SendInput falló (error " + Marshal.GetLastWin32Error() + "). ¿El juego se ejecuta como administrador?");
  }

  static void AbsMove(int sx, int sy) {
    int vx = GetSystemMetrics(76), vy = GetSystemMetrics(77), vw = GetSystemMetrics(78), vh = GetSystemMetrics(79);
    int nx = (int)Math.Round((sx - vx) * 65535.0 / Math.Max(1, vw - 1));
    int ny = (int)Math.Round((sy - vy) * 65535.0 / Math.Max(1, vh - 1));
    Send(nx, ny, 0, MOVE | ABSOLUTE | VIRTUALDESK);
  }

  /** Lleva el ratón al punto en varios pasos y lo menea 1 px para que el juego registre el movimiento. */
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

  /** true si se ha pulsado Esc o F8 desde la última consulta (funciona con el juego en primer plano). */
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
      default { [Console]::Out.WriteLine("error orden desconocida: $($p[0])") }
    }
  } catch {
    [Console]::Out.WriteLine("error $($_.Exception.Message -replace '\s+', ' ')")
  }
}
