<#
  Super Al-Amin Order Printer
  Runs in the background on the store laptop (icon near the clock), checks for
  new website orders every 15 seconds and prints each one on the receipt printer.
  Starts by itself when Windows starts. Setup steps: printer/README.md

  Install:   double-click Install.cmd (it runs this file with -Install)
  Uninstall: double-click Uninstall.cmd
#>
param([switch]$Install, [switch]$Uninstall, [switch]$Quiet, [switch]$Reprint)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
[Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12

$AppName     = 'Al-Amin Order Printer'
$AppDir      = Join-Path $env:LOCALAPPDATA 'AlAminPrinter'
$AppFile     = Join-Path $AppDir 'AlAminPrinter.ps1'
$SettingsFile= Join-Path $AppDir 'settings.json'
$LogFile     = Join-Path $AppDir 'log.txt'
$PrintedFile = Join-Path $AppDir 'printed.txt'
$PidFile     = Join-Path $AppDir 'running.pid'
$Launcher    = Join-Path $AppDir 'start.vbs'
$TaskName    = 'Al-Amin Order Printer watchdog'
$DefaultUrl  = 'https://script.google.com/macros/s/AKfycby6T80ltjKTV6QB8qJdACKgMUqqd8JmxJ3Dn1SM1lIZ0UjAnUIwPqDmZDysoaJ-v14r/exec'
$OrderPage   = 'https://alaminmarket.com/admin/'
$CheckEverySeconds = 15

function Show-Msg($text, $icon = 'Information') {
  [void][System.Windows.Forms.MessageBox]::Show($text, $AppName, 'OK', $icon)
}

function Write-Log($text) {
  try {
    if (-not (Test-Path $AppDir)) { New-Item -ItemType Directory -Path $AppDir -Force | Out-Null }
    if ((Test-Path $LogFile) -and (Get-Item $LogFile).Length -gt 1MB) { Move-Item $LogFile "$LogFile.old" -Force }
    Add-Content -Path $LogFile -Value ((Get-Date -Format 'yyyy-MM-dd HH:mm:ss') + '  ' + $text) -Encoding UTF8
  } catch { }
}

$ReprintLnk = Join-Path ([Environment]::GetFolderPath('Desktop')) 'Reprint an order.lnk'
function Get-ShortcutPaths {
  @( (Join-Path ([Environment]::GetFolderPath('Startup')) "$AppName.lnk"),
     (Join-Path ([Environment]::GetFolderPath('Desktop')) "$AppName.lnk") )
}

function Stop-Running {
  if (Test-Path $PidFile) {
    try {
      $old = [int](Get-Content $PidFile -ErrorAction Stop | Select-Object -First 1)
      $p = Get-Process -Id $old -ErrorAction SilentlyContinue
      if ($p -and $p.ProcessName -match 'powershell') { Stop-Process -Id $old -Force; Start-Sleep -Milliseconds 800 }
    } catch { }
    Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
  }
}

# ---------------- Install / uninstall ----------------
if ($Install) {
  try {
    New-Item -ItemType Directory -Path $AppDir -Force | Out-Null
    Stop-Running
    Copy-Item -LiteralPath $PSCommandPath -Destination $AppFile -Force
    Unblock-File -LiteralPath $AppFile -ErrorAction SilentlyContinue
    $ws = New-Object -ComObject WScript.Shell
    foreach ($path in Get-ShortcutPaths) {
      $lnk = $ws.CreateShortcut($path)
      $lnk.TargetPath = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
      $lnk.Arguments = "-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$AppFile`""
      $lnk.WorkingDirectory = $AppDir
      $lnk.WindowStyle = 7
      $lnk.IconLocation = (Join-Path $env:WINDIR 'System32\shell32.dll') + ',16'
      $lnk.Description = 'Prints new website orders on the receipt printer'
      $lnk.Save()
    }
    # Desktop icon that opens the Reprint window
    $lnk = $ws.CreateShortcut($ReprintLnk)
    $lnk.TargetPath = Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe'
    $lnk.Arguments = "-NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$AppFile`" -Reprint"
    $lnk.WorkingDirectory = $AppDir
    $lnk.WindowStyle = 7
    $lnk.IconLocation = (Join-Path $env:WINDIR 'System32\shell32.dll') + ',16'
    $lnk.Description = 'Print an order ticket again'
    $lnk.Save()
    # Hidden launcher, used by the watchdog so no window flashes
    $vbs = 'Set sh = CreateObject("WScript.Shell")' + "`r`n" +
           'sh.Run "powershell.exe -NoProfile -STA -WindowStyle Hidden -ExecutionPolicy Bypass -File ""' + $AppFile + '"" -Quiet", 0, False'
    Set-Content -Path $Launcher -Value $vbs -Encoding ASCII
    # Watchdog: every 5 minutes (and at sign-in) start the app again if it isn't running
    $tr = 'wscript.exe \"' + $Launcher + '\"'
    & schtasks.exe /Create /F /TN $TaskName /SC MINUTE /MO 5 /TR $tr | Out-Null
    if ($LASTEXITCODE -ne 0) { Write-Log 'Watchdog task could not be created' }
    # Keep the laptop awake while it is plugged in (screen can still turn off)
    & powercfg.exe /change standby-timeout-ac 0 2>$null | Out-Null
    & powercfg.exe /change hibernate-timeout-ac 0 2>$null | Out-Null
    # Closing the lid while plugged in doesn't put it to sleep
    & powercfg.exe /setacvalueindex SCHEME_CURRENT SUB_BUTTONS LIDACTION 0 2>$null | Out-Null
    & powercfg.exe /setactive SCHEME_CURRENT 2>$null | Out-Null
    Write-Log 'Installed'
    Show-Msg "Installed!`n`nClick OK and the setup window opens. After that, the printer app runs by itself near the clock (bottom right) and starts every time this computer starts."
    Start-Process -FilePath (Join-Path $env:WINDIR 'System32\WindowsPowerShell\v1.0\powershell.exe') `
      -ArgumentList @('-NoProfile', '-STA', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', "`"$AppFile`"") -WindowStyle Hidden
  } catch {
    Show-Msg ("Install didn't finish: " + $_.Exception.Message) 'Error'
  }
  exit
}

if ($Uninstall) {
  & schtasks.exe /Delete /F /TN $TaskName 2>$null | Out-Null
  Stop-Running
  foreach ($path in @(Get-ShortcutPaths) + $ReprintLnk) { Remove-Item -LiteralPath $path -Force -ErrorAction SilentlyContinue }
  Remove-Item -LiteralPath $AppDir -Recurse -Force -ErrorAction SilentlyContinue
  Show-Msg 'Al-Amin Order Printer was removed from this computer.'
  exit
}

# ---------------- Settings ----------------
function Load-Settings {
  $s = [ordered]@{ url = $DefaultUrl; printer = ''; key = ''; copies = 1; sound = $true }
  if (Test-Path $SettingsFile) {
    try {
      $j = Get-Content $SettingsFile -Raw -Encoding UTF8 | ConvertFrom-Json
      if ($j.url) { $s.url = [string]$j.url }
      if ($j.printer) { $s.printer = [string]$j.printer }
      if ($j.copies) { $s.copies = [int]$j.copies }
      if ($null -ne $j.sound) { $s.sound = [bool]$j.sound }
      if ($j.keyEnc) {
        # The key is stored encrypted for this Windows user only
        $sec = ConvertTo-SecureString ([string]$j.keyEnc)
        $bstr = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
        try { $s.key = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($bstr) }
        finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr) }
      }
    } catch { Write-Log ('Settings could not be read: ' + $_.Exception.Message) }
  }
  return $s
}

function Save-Settings($s) {
  $enc = ''
  if ($s.key) { $enc = ConvertTo-SecureString $s.key -AsPlainText -Force | ConvertFrom-SecureString }
  $out = [ordered]@{ url = $s.url; printer = $s.printer; keyEnc = $enc; copies = $s.copies; sound = $s.sound }
  ($out | ConvertTo-Json) | Set-Content -Path $SettingsFile -Encoding UTF8
}

$script:S = Load-Settings
$script:Printed = New-Object System.Collections.Generic.List[string]
if (Test-Path $PrintedFile) { foreach ($line in (Get-Content $PrintedFile -Encoding UTF8)) { if ($line) { $script:Printed.Add($line) } } }

function Remember-Printed($id) {
  $script:Printed.Add($id)
  while ($script:Printed.Count -gt 300) { $script:Printed.RemoveAt(0) }
  try { Set-Content -Path $PrintedFile -Value $script:Printed -Encoding UTF8 } catch { }
}

# ---------------- Talking to the order sheet ----------------
function Invoke-Api($body, $url = $script:S.url, $key = $script:S.key) {
  $body['printer'] = 1
  $body['key'] = $key
  $json = $body | ConvertTo-Json -Compress -Depth 5
  $req = [Net.HttpWebRequest]::Create($url)
  $req.Method = 'POST'
  $req.ContentType = 'text/plain;charset=utf-8'
  $req.Timeout = 25000
  $req.ReadWriteTimeout = 25000
  $req.AllowAutoRedirect = $true
  $bytes = [Text.Encoding]::UTF8.GetBytes($json)
  $req.ContentLength = $bytes.Length
  $stream = $req.GetRequestStream()
  try { $stream.Write($bytes, 0, $bytes.Length) } finally { $stream.Close() }
  $resp = $req.GetResponse()
  try {
    $reader = New-Object IO.StreamReader($resp.GetResponseStream(), [Text.Encoding]::UTF8)
    $text = $reader.ReadToEnd()
  } finally { $resp.Close() }
  try { return ($text | ConvertFrom-Json) }
  catch { throw 'The order sheet sent back something unexpected. Is the newest Code.gs deployed?' }
}

function Explain-Error($code) {
  switch ($code) {
    'wrong_key' { 'The print key does not match PRINT_KEY in the order sheet script.' }
    'not_set'   { 'Printing is off in the order sheet: add PRINT_KEY to Code.gs (line 32) and deploy.' }
    'locked'    { 'Too many wrong keys. Printing is locked for 15 minutes.' }
    default     { "The order sheet had a problem ($code)." }
  }
}

# ---------------- Printing ----------------
$F = @{
  shop   = New-Object System.Drawing.Font('Arial', 9,  [System.Drawing.FontStyle]::Bold)
  banner = New-Object System.Drawing.Font('Arial', 15, [System.Drawing.FontStyle]::Bold)
  num    = New-Object System.Drawing.Font('Arial', 24, [System.Drawing.FontStyle]::Bold)
  mode   = New-Object System.Drawing.Font('Arial', 19, [System.Drawing.FontStyle]::Bold)
  when   = New-Object System.Drawing.Font('Arial', 13, [System.Drawing.FontStyle]::Bold)
  name   = New-Object System.Drawing.Font('Arial', 13, [System.Drawing.FontStyle]::Bold)
  item   = New-Object System.Drawing.Font('Arial', 12, [System.Drawing.FontStyle]::Bold)
  kitem  = New-Object System.Drawing.Font('Arial', 15, [System.Drawing.FontStyle]::Bold)
  kcut   = New-Object System.Drawing.Font('Arial', 13, [System.Drawing.FontStyle]::Regular)
  kpack  = New-Object System.Drawing.Font('Arial', 13, [System.Drawing.FontStyle]::Bold)
  knote  = New-Object System.Drawing.Font('Arial', 12, ([System.Drawing.FontStyle]::Bold -bor [System.Drawing.FontStyle]::Italic))
  bold   = New-Object System.Drawing.Font('Arial', 11, [System.Drawing.FontStyle]::Bold)
  text   = New-Object System.Drawing.Font('Arial', 10, [System.Drawing.FontStyle]::Regular)
  small  = New-Object System.Drawing.Font('Arial', 8,  [System.Drawing.FontStyle]::Regular)
}

function New-Line($text, $font, $center = $false, $indent = 0, $gap = 2) {
  @{ t = [string]$text; f = $font; c = $center; i = $indent; gap = $gap; rule = $false }
}
function New-Rule { @{ t = ''; f = $null; c = $false; i = 0; gap = 0; rule = $true } }

# Turns one order into the lines of the paper ticket
function Build-Lines($t, $isTest = $false) {
  $L = New-Object System.Collections.ArrayList
  [void]$L.Add((New-Line 'SUPER AL-AMIN HALAL MARKET' $F.shop $true))
  if ($isTest)          { [void]$L.Add((New-Line 'TEST PRINT - NOT AN ORDER' $F.banner $true)) }
  elseif ($t.update)    { [void]$L.Add((New-Line '** UPDATED ORDER **' $F.banner $true))
                          [void]$L.Add((New-Line 'Replaces the earlier ticket for this order' $F.text $true)) }
  else                  { [void]$L.Add((New-Line 'NEW ORDER' $F.banner $true)) }
  [void]$L.Add((New-Line $t.num $F.num $true 0 0))
  [void]$L.Add((New-Line ([string]$t.mode).ToUpper() $F.mode $true 0 0))
  if ($t.day)  { [void]$L.Add((New-Line $t.day  $F.when $true 0 0)) }
  if ($t.time) { [void]$L.Add((New-Line $t.time $F.when $true)) }
  [void]$L.Add((New-Rule))
  if ($t.channel -and $t.channel -ne 'Website') {
    $via = if ($t.channel -eq 'WhatsApp') { 'WhatsApp' } else { 'text message' }
    [void]$L.Add((New-Line "Customer chose to send this by $via. Check that it arrived; if not, call them." $F.bold $false 0 6))
  }
  $blank = $true
  $first = $true
  foreach ($raw in ([string]$t.ticket -split "`r?`n")) {
    $line = $raw.TrimEnd()
    if ($first) { $first = $false; if ($line -match '^(New|UPDATED) (meat )?order') { continue } }
    if ($line -match '^(Pickup|Delivery): ') { continue }      # already printed big at the top
    if ($line -eq '') { if (-not $blank) { [void]$L.Add((New-Line '' $F.text $false 0 6)) }; $blank = $true; continue }
    $blank = $false
    if     ($line -match '^#ITEM ')               { [void]$L.Add((New-Line $line.Substring(6) $F.kitem $false 0 1)) }
    elseif ($line -match '^#CUT ')                { [void]$L.Add((New-Line $line.Substring(5) $F.kcut $false 0 1)) }
    elseif ($line -match '^#PACK ')               { [void]$L.Add((New-Line $line.Substring(6) $F.kpack $false 0 1)) }
    elseif ($line -match '^#NOTE ')               { [void]$L.Add((New-Line ('Note: ' + $line.Substring(6)) $F.knote $false 0 1)) }
    elseif ($line -match '^(Name|Phone): ')       { [void]$L.Add((New-Line $line $F.name)) }
    elseif ($line -match '^\d+\) ')               { [void]$L.Add((New-Line $line $F.item $false 0 4)) }
    elseif ($line -match '^\s+Special request:')  { [void]$L.Add((New-Line $line.Trim() $F.bold $false 14 4)) }
    elseif ($line -match '^(Notes|Address): ')    { [void]$L.Add((New-Line $line $F.bold)) }
    elseif ($line -match '^\*\*')                 { [void]$L.Add((New-Line $line $F.bold)) }
    else                                          { [void]$L.Add((New-Line $line $F.text)) }
  }
  [void]$L.Add((New-Rule))
  [void]$L.Add((New-Line ('Printed ' + (Get-Date -Format 'ddd MMM d, h:mm tt')) $F.small $true))
  return ,$L
}

# Draws ticket lines from index $st.i down the page. $u = drawing units per 1/100 inch.
# Returns $true when the page is full and more lines are left.
function Render-Lines($g, $st, $left, $top, $right, $bottom, $u) {
  $y = [single]$top
  $width = $right - $left
  $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::Black, [single](2 * $u))
  while ($st.i -lt $st.lines.Count) {
    $ln = $st.lines[$st.i]
    if ($ln.rule) {
      if ($y + 10 * $u -gt $bottom) { $st.y = $y; return $true }
      $g.DrawLine($pen, [single]$left, [single]($y + 5 * $u), [single]$right, [single]($y + 5 * $u))
      $y += 10 * $u; $st.i++; continue
    }
    if ($ln.t -eq '') { $y += $ln.gap * $u; $st.i++; continue }
    $fmt = New-Object System.Drawing.StringFormat
    if ($ln.c) { $fmt.Alignment = [System.Drawing.StringAlignment]::Center }
    $w = [int]($width - $ln.i * $u)
    $size = $g.MeasureString($ln.t, $ln.f, $w, $fmt)
    if (($y + $size.Height -gt $bottom) -and ($y -gt $top)) { $st.y = $y; return $true }
    $rect = New-Object System.Drawing.RectangleF(([single]($left + $ln.i * $u)), $y, ([single]$w), ([single]($size.Height + 2)))
    $g.DrawString($ln.t, $ln.f, [System.Drawing.Brushes]::Black, $rect, $fmt)
    $y += $size.Height + $ln.gap * $u
    $st.i++
  }
  $st.y = $y
  return $false
}

# Turns a picture of the ticket into Star printer commands (fast, in C#)
$script:RasterReady = $false
try {
  Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @"
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public static class AlAminStarRaster {
  static void W(MemoryStream ms, params byte[] b) { ms.Write(b, 0, b.Length); }
  static void S(MemoryStream ms, string s) { foreach (char c in s) ms.WriteByte((byte)c); }
  public static byte[] Build(Bitmap bmp, int height, int copies) {
    int w = bmp.Width, bpl = (w + 7) / 8;
    if (height > bmp.Height) height = bmp.Height;
    BitmapData d = bmp.LockBits(new Rectangle(0, 0, w, height), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
    int stride = d.Stride;
    byte[] px = new byte[stride * height];
    Marshal.Copy(d.Scan0, px, 0, px.Length);
    bmp.UnlockBits(d);
    MemoryStream ms = new MemoryStream();
    byte[] line = new byte[bpl];
    for (int c = 0; c < copies; c++) {
      W(ms, 27, 42, 114, 65);               // ESC * r A   start raster mode
      S(ms, "\x1b*rP0\0");                  // continuous paper
      S(ms, "\x1b*rE13\0");                 // cut the paper at the end
      for (int y = 0; y < height; y++) {
        Array.Clear(line, 0, bpl);
        int last = 0, row = y * stride;
        for (int x = 0; x < w; x++) {
          int i = row + x * 3;
          if (px[i] + px[i + 1] + px[i + 2] < 480) { line[x >> 3] |= (byte)(0x80 >> (x & 7)); last = (x >> 3) + 1; }
        }
        if (last == 0) last = 1;            // blank line: one white byte
        W(ms, 98, (byte)(last & 255), (byte)(last >> 8));
        ms.Write(line, 0, last);
      }
      for (int f = 0; f < 24; f++) W(ms, 98, 1, 0, 0);   // a little space before the cut
      W(ms, 27, 42, 114, 66);               // ESC * r B   end raster mode (prints and cuts)
    }
    return ms.ToArray();
  }
}
"@
  $script:RasterReady = $true
} catch { Write-Log ('Direct printing not available: ' + $_.Exception.Message) }

# Printing straight to the printer's port (Bluetooth COM port), skipping Windows printing
function Print-Direct($port, $lines, $copies) {
  if (-not $script:RasterReady) { throw 'Direct printing could not start on this computer. Open the log and send it for help.' }
  $W = 576                                          # 72 mm at 203 dots per inch
  $bmp = New-Object System.Drawing.Bitmap($W, 9000, [System.Drawing.Imaging.PixelFormat]::Format24bppRgb)
  $bmp.SetResolution(203, 203)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  try {
    $g.Clear([System.Drawing.Color]::White)
    $g.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    $u = 2.03                                       # pixels per 1/100 inch
    $st = @{ lines = $lines; i = 0; y = 0 }
    [void](Render-Lines $g $st 8 6 ($W - 8) 8990 $u)
    $height = [int][Math]::Ceiling($st.y) + 8
    $data = [AlAminStarRaster]::Build($bmp, $height, [int]$copies)
  } finally { $g.Dispose(); $bmp.Dispose() }

  $sp = $null; $lastErr = $null
  for ($try = 1; $try -le 4 -and -not $sp; $try++) {
    try {
      $p = New-Object System.IO.Ports.SerialPort($port, 115200)
      $p.WriteTimeout = 30000
      $p.Handshake = [System.IO.Ports.Handshake]::None
      $p.Open()
      $sp = $p
    } catch { $lastErr = $_.Exception.Message; Start-Sleep -Seconds 3 }
  }
  if (-not $sp) { throw "Can't connect to the printer on $port. Check that it is on and close to the computer. ($lastErr)" }
  try {
    for ($o = 0; $o -lt $data.Length; $o += 2048) {
      $sp.Write($data, $o, [Math]::Min(2048, $data.Length - $o))
    }
    $wait = 0
    while ($sp.BytesToWrite -gt 0 -and $wait -lt 300) { Start-Sleep -Milliseconds 100; $wait++ }
    Start-Sleep -Seconds 2
  } finally { $sp.Close(); $sp.Dispose() }
}

function Get-PortName($name) { if ([string]$name -match '^(COM\d+)') { return $Matches[1] } else { return $null } }

function Print-Ticket($t, $isTest = $false) {
  $name = $script:S.printer
  if (-not $name) { throw 'No printer chosen yet. Open Settings.' }
  $copies = [Math]::Max(1, [Math]::Min(3, [int]$script:S.copies))
  $lines = Build-Lines $t $isTest
  $port = Get-PortName $name
  if ($port) { Print-Direct $port $lines $copies; return }

  $doc = New-Object System.Drawing.Printing.PrintDocument
  $doc.PrinterSettings.PrinterName = $name
  if (-not $doc.PrinterSettings.IsValid) { throw "Windows can't find the printer `"$name`". Check that it is on and paired, or pick it again in Settings." }
  $doc.DocumentName = 'Order ' + $t.num
  $doc.PrintController = New-Object System.Drawing.Printing.StandardPrintController   # no pop-up while printing
  $doc.PrinterSettings.Copies = [int16]$copies
  $script:PST = @{ lines = $lines; i = 0; y = 0 }
  $doc.add_BeginPrint({ $script:PST.i = 0 })
  $doc.add_PrintPage({
    param($sender, $e)
    $e.Graphics.TextRenderingHint = [System.Drawing.Text.TextRenderingHint]::AntiAliasGridFit
    # The drawing starts at the corner of the printable area, so measure from there
    $pa = $e.PageSettings.PrintableArea
    $e.HasMorePages = [bool](Render-Lines $e.Graphics $script:PST 3 2 ($pa.Width - 3) ($pa.Height - 4) 1)
  })
  try { $doc.Print() } finally { $doc.Dispose() }
}

function Get-StuckJobs {
  # Print jobs waiting more than 2 minutes usually mean the printer is off or not connected
  try {
    $n = $script:S.printer
    if (Get-PortName $n) { return 0 }
    $jobs = @(Get-CimInstance Win32_PrintJob -ErrorAction Stop | Where-Object { $_.Name -like "$n,*" })
    $old = @($jobs | Where-Object { $_.TimeSubmitted -and ((Get-Date) - $_.TimeSubmitted).TotalMinutes -gt 2 })
    return $old.Count
  } catch { return 0 }
}


# ---------------- Reprint window ----------------
function Show-Reprint {
  if (-not $script:S.key -or -not $script:S.printer) { Show-Msg 'The printer app is not set up yet. Right-click the printer icon near the clock > Settings.' 'Warning'; return }
  $form = New-Object System.Windows.Forms.Form
  $form.Text = 'Reprint an order'
  $form.Size = New-Object System.Drawing.Size(560, 560)
  $form.StartPosition = 'CenterScreen'
  $form.TopMost = $true
  $form.Font = New-Object System.Drawing.Font('Segoe UI', 12)

  $head = New-Object System.Windows.Forms.Label
  $head.Text = '1. Tap the order     2. Press REPRINT'
  $head.Font = New-Object System.Drawing.Font('Segoe UI', 14, [System.Drawing.FontStyle]::Bold)
  $head.SetBounds(15, 12, 520, 32); $form.Controls.Add($head)

  $list = New-Object System.Windows.Forms.ListBox
  $list.Font = New-Object System.Drawing.Font('Segoe UI', 13)
  $list.IntegralHeight = $false
  $list.SetBounds(15, 52, 515, 330); $form.Controls.Add($list)

  $btn = New-Object System.Windows.Forms.Button
  $btn.Text = 'REPRINT'
  $btn.Font = New-Object System.Drawing.Font('Segoe UI', 18, [System.Drawing.FontStyle]::Bold)
  $btn.BackColor = [System.Drawing.Color]::FromArgb(0, 122, 61); $btn.ForeColor = [System.Drawing.Color]::White
  $btn.FlatStyle = 'Flat'
  $btn.SetBounds(15, 392, 330, 64); $form.Controls.Add($btn)

  $btnRefresh = New-Object System.Windows.Forms.Button
  $btnRefresh.Text = 'Refresh list'
  $btnRefresh.SetBounds(360, 392, 170, 64); $form.Controls.Add($btnRefresh)

  $msg = New-Object System.Windows.Forms.Label
  $msg.SetBounds(15, 464, 515, 50); $form.Controls.Add($msg)

  $script:RecentTickets = @()
  $load = {
    $list.Items.Clear()
    $msg.ForeColor = [System.Drawing.Color]::Black; $msg.Text = 'Loading orders...'; $form.Refresh()
    try {
      $r = Invoke-Api @{ action = 'recent' }
      if (-not $r.ok) { $msg.ForeColor = [System.Drawing.Color]::DarkRed; $msg.Text = (Explain-Error $r.error); return }
      $script:RecentTickets = @(@($r.tickets) | Where-Object { $null -ne $_ })
      foreach ($t in $script:RecentTickets) {
        $at = ''
        try { $at = ([datetime]::Parse([string]$t.sentAt)).ToLocalTime().ToString('ddd h:mm tt') } catch { }
        $tag = if ($t.update) { ' (UPDATED)' } else { '' }
        [void]$list.Items.Add(('{0}   {1}{2}   -   {3} {4}   [{5}]' -f $t.num, $t.name, $tag, $t.mode, $t.time, $at))
      }
      if ($list.Items.Count -gt 0) { $list.SelectedIndex = 0; $msg.Text = 'Newest order is at the top.' }
      else { $msg.Text = 'No orders yet.' }
    } catch { $msg.ForeColor = [System.Drawing.Color]::DarkRed; $msg.Text = "Couldn't load orders: " + $_.Exception.Message }
  }
  $doPrint = {
    $i = $list.SelectedIndex
    if ($i -lt 0) { $msg.ForeColor = [System.Drawing.Color]::DarkRed; $msg.Text = 'Tap an order in the list first.'; return }
    $t = $script:RecentTickets[$i]
    try {
      $keepCopies = $script:S.copies; $script:S.copies = 1
      try { Print-Ticket $t } finally { $script:S.copies = $keepCopies }
      Write-Log ('Reprinted ' + $t.num)
      $msg.ForeColor = [System.Drawing.Color]::FromArgb(0, 110, 50)
      $msg.Text = 'Printing order ' + $t.num + ' (' + $t.name + ') again.'
    } catch { $msg.ForeColor = [System.Drawing.Color]::DarkRed; $msg.Text = $_.Exception.Message }
  }
  $btn.Add_Click($doPrint)
  $list.Add_DoubleClick($doPrint)
  $btnRefresh.Add_Click($load)
  $form.Add_Shown($load)
  [void]$form.ShowDialog()
  $form.Dispose()
}

if ($Reprint) { Show-Reprint; exit }   # opened from the "Reprint an order" desktop icon

# ---------------- Only one copy at a time ----------------
$createdNew = $false
$script:Mutex = New-Object System.Threading.Mutex($true, 'Local\AlAminOrderPrinter', [ref]$createdNew)
if (-not $createdNew) {
  if ($Quiet) { exit }    # watchdog check: already running, nothing to do
  Show-Msg "The order printer is already running.`n`nLook for the green printer icon near the clock (bottom right). If you don't see it, click the small ^ arrow there."
  exit
}
New-Item -ItemType Directory -Path $AppDir -Force | Out-Null
Set-Content -Path $PidFile -Value $PID

# ---------------- Tray icon ----------------
function New-TrayIcon($color) {
  $bmp = New-Object System.Drawing.Bitmap(32, 32)
  $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.SmoothingMode = 'AntiAlias'
  $g.FillEllipse((New-Object System.Drawing.SolidBrush($color)), 1, 1, 30, 30)
  $white = [System.Drawing.Brushes]::White
  $g.FillRectangle($white, 9, 7, 14, 6)       # paper
  $g.FillRectangle($white, 6, 13, 20, 9)      # printer body
  $g.FillRectangle((New-Object System.Drawing.SolidBrush($color)), 10, 18, 12, 2)
  $g.FillRectangle($white, 9, 22, 14, 4)      # ticket
  $g.Dispose()
  return [System.Drawing.Icon]::FromHandle($bmp.GetHicon())
}
$IconOk    = New-TrayIcon ([System.Drawing.Color]::FromArgb(0, 122, 61))
$IconWarn  = New-TrayIcon ([System.Drawing.Color]::FromArgb(214, 120, 0))
$IconPause = New-TrayIcon ([System.Drawing.Color]::FromArgb(120, 120, 120))

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $IconOk
$tray.Text = $AppName
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miStatus = $menu.Items.Add('Starting...'); $miStatus.Enabled = $false
[void]$menu.Items.Add('-')
$miRe     = $menu.Items.Add('REPRINT AN ORDER...')
$miRe.Font = New-Object System.Drawing.Font($miRe.Font, [System.Drawing.FontStyle]::Bold)
$miNow    = $menu.Items.Add('Check for orders now')
$miTest   = $menu.Items.Add('Print a test ticket')
$miPause  = $menu.Items.Add('Pause printing')
[void]$menu.Items.Add('-')
$miSet    = $menu.Items.Add('Settings...')
$miPage   = $menu.Items.Add('Open staff order page')
$miLog    = $menu.Items.Add('Open log (for help)')
[void]$menu.Items.Add('-')
$miExit   = $menu.Items.Add('Stop the printer app')
$tray.ContextMenuStrip = $menu

$script:Paused = $false
$script:Busy = $false
$script:LastOk = $null
$script:ProblemShown = ''

function Set-Status($text, $kind = 'ok') {
  $miStatus.Text = $text
  $short = "$AppName`n$text"
  if ($short.Length -gt 63) { $short = $short.Substring(0, 63) }
  $tray.Text = $short
  if ($script:Paused) { $tray.Icon = $IconPause }
  elseif ($kind -eq 'ok') { $tray.Icon = $IconOk; $script:ProblemShown = '' }
  else {
    $tray.Icon = $IconWarn
    if ($script:ProblemShown -ne $text) {     # tell staff once per new problem
      $script:ProblemShown = $text
      $tray.ShowBalloonTip(10000, 'Orders are not printing', $text, [System.Windows.Forms.ToolTipIcon]::Warning)
      Write-Log "Problem: $text"
    }
  }
}

function Check-Orders([switch]$Manual) {
  if ($script:Busy) { return }
  if ($script:Paused -and -not $Manual) { return }
  if (-not $script:S.key -or -not $script:S.printer) { Set-Status 'Not set up yet. Right-click > Settings.' 'warn'; return }
  $script:Busy = $true
  try {
    $r = Invoke-Api @{ action = 'next' }
    if (-not $r.ok) { Set-Status (Explain-Error $r.error) 'warn'; return }
    $done = New-Object System.Collections.Generic.List[string]
    foreach ($t in @($r.tickets)) {
      if ($null -eq $t) { continue }
      if (-not $script:Printed.Contains([string]$t.id)) {
        Print-Ticket $t
        Remember-Printed ([string]$t.id)
        Write-Log ("Printed " + $t.num + " (" + $t.name + ")")
        if ($script:S.sound) { [System.Media.SystemSounds]::Exclamation.Play() }
        $tray.ShowBalloonTip(6000, ('Printed order ' + $t.num), ([string]$t.name + ' - ' + $t.mode + ' ' + $t.day + ' ' + $t.time), [System.Windows.Forms.ToolTipIcon]::Info)
      }
      $done.Add([string]$t.id)
    }
    if ($done.Count -gt 0) { [void](Invoke-Api @{ action = 'done'; ids = [string[]]$done.ToArray() }) }
    $script:LastOk = Get-Date
    $stuck = Get-StuckJobs
    if ($stuck -gt 0) { Set-Status "Printer isn't printing. Check it's on and connected ($stuck waiting)." 'warn' }
    elseif ($script:Paused) { Set-Status ('Paused. Checked ' + (Get-Date -Format 'h:mm tt')) }
    else { Set-Status ('Working. Last check ' + (Get-Date -Format 'h:mm:ss tt')) }
  } catch {
    $msg = $_.Exception.Message
    if ($_.Exception -is [System.Net.WebException] -or $_.Exception.InnerException -is [System.Net.WebException]) {
      $msg = "Can't reach the order sheet (is the internet down?). Will keep trying."
    }
    Set-Status $msg 'warn'
    Write-Log ('Error: ' + $_.Exception.Message)
  } finally {
    $script:Busy = $false
  }
}

# ---------------- Settings window ----------------
function Pick-Printer($item) { $port = Get-PortName $item; if ($port) { return $port } else { return [string]$item } }
function Show-Settings {
  $form = New-Object System.Windows.Forms.Form
  $form.Text = "$AppName - Settings"
  $form.Size = New-Object System.Drawing.Size(470, 400)
  $form.StartPosition = 'CenterScreen'
  $form.FormBorderStyle = 'FixedDialog'
  $form.MaximizeBox = $false
  $form.TopMost = $true
  $form.Font = New-Object System.Drawing.Font('Segoe UI', 10)

  $y = 15
  $intro = New-Object System.Windows.Forms.Label
  $intro.Text = 'New website orders print automatically on this printer. This app starts by itself with Windows.'
  $intro.SetBounds(15, $y, 430, 42); $form.Controls.Add($intro); $y += 50

  $l1 = New-Object System.Windows.Forms.Label; $l1.Text = 'Receipt printer (Bluetooth Star: pick the COM port, e.g. COM3)'; $l1.SetBounds(15, $y, 430, 22); $form.Controls.Add($l1); $y += 24
  $cbo = New-Object System.Windows.Forms.ComboBox
  $cbo.DropDownStyle = 'DropDownList'; $cbo.SetBounds(15, $y, 425, 28)
  # Bluetooth printers print best straight to their COM port
  foreach ($c in ([System.IO.Ports.SerialPort]::GetPortNames() | Sort-Object -Unique)) { [void]$cbo.Items.Add("$c - Bluetooth printer (direct)") }
  foreach ($p in [System.Drawing.Printing.PrinterSettings]::InstalledPrinters) { [void]$cbo.Items.Add($p) }
  foreach ($item in $cbo.Items) {
    if ($script:S.printer -and ($item -eq $script:S.printer -or ((Get-PortName $script:S.printer) -and (Get-PortName $item) -eq (Get-PortName $script:S.printer)))) { $cbo.SelectedItem = $item; break }
  }
  if (-not $cbo.SelectedItem) { foreach ($p in $cbo.Items) { if ($p -match 'Star|TSP') { $cbo.SelectedItem = $p; break } } }
  $form.Controls.Add($cbo); $y += 40

  $l2 = New-Object System.Windows.Forms.Label; $l2.Text = 'Print key (the PRINT_KEY you put in the order sheet script)'; $l2.SetBounds(15, $y, 430, 22); $form.Controls.Add($l2); $y += 24
  $txt = New-Object System.Windows.Forms.TextBox
  $txt.UseSystemPasswordChar = $true; $txt.Text = $script:S.key; $txt.SetBounds(15, $y, 425, 28)
  $form.Controls.Add($txt); $y += 40

  $chk2 = New-Object System.Windows.Forms.CheckBox; $chk2.Text = 'Print 2 copies of each order'
  $chk2.Checked = ([int]$script:S.copies -ge 2); $chk2.SetBounds(15, $y, 425, 26); $form.Controls.Add($chk2); $y += 28
  $chkS = New-Object System.Windows.Forms.CheckBox; $chkS.Text = 'Play a sound when an order prints'
  $chkS.Checked = [bool]$script:S.sound; $chkS.SetBounds(15, $y, 425, 26); $form.Controls.Add($chkS); $y += 40

  $btnTest = New-Object System.Windows.Forms.Button; $btnTest.Text = 'Print a test ticket'
  $btnTest.SetBounds(15, $y, 200, 36); $form.Controls.Add($btnTest)
  $btnSave = New-Object System.Windows.Forms.Button; $btnSave.Text = 'Save and start'
  $btnSave.SetBounds(240, $y, 200, 36); $form.Controls.Add($btnSave)
  $form.AcceptButton = $btnSave; $y += 46

  $status = New-Object System.Windows.Forms.Label; $status.SetBounds(15, $y, 430, 60); $status.ForeColor = [System.Drawing.Color]::FromArgb(150, 0, 0)
  $form.Controls.Add($status)

  $btnTest.Add_Click({
    try {
      if (-not $cbo.SelectedItem) { $status.Text = 'Pick the printer first.'; return }
      $keep = $script:S.printer; $keepCopies = $script:S.copies
      $script:S.printer = Pick-Printer $cbo.SelectedItem; $script:S.copies = 1
      try { Print-Ticket (Get-TestTicket) $true } finally { $script:S.printer = $keep; $script:S.copies = $keepCopies }
      $status.ForeColor = [System.Drawing.Color]::FromArgb(0, 110, 50)
      $status.Text = 'Test sent to the printer. Did a ticket come out?'
    } catch { $status.ForeColor = [System.Drawing.Color]::FromArgb(150, 0, 0); $status.Text = $_.Exception.Message }
  })
  $btnSave.Add_Click({
    $status.ForeColor = [System.Drawing.Color]::FromArgb(150, 0, 0)
    if (-not $cbo.SelectedItem) { $status.Text = 'Pick the printer first.'; return }
    $key = $txt.Text.Trim()
    if ($key.Length -lt 8) { $status.Text = 'Type the print key (at least 8 characters).'; return }
    $status.Text = 'Checking the key...'; $form.Refresh()
    try {
      $r = Invoke-Api @{ action = 'check' } $script:S.url $key
      if (-not $r.ok) { $status.Text = (Explain-Error $r.error); return }
    } catch { $status.Text = "Couldn't reach the order sheet: " + $_.Exception.Message; return }
    $script:S.printer = Pick-Printer $cbo.SelectedItem
    $script:S.key = $key
    $script:S.copies = if ($chk2.Checked) { 2 } else { 1 }
    $script:S.sound = $chkS.Checked
    Save-Settings $script:S
    Write-Log ('Settings saved. Printer: ' + $script:S.printer)
    $form.DialogResult = 'OK'
    $form.Close()
  })
  [void]$form.ShowDialog()
  $form.Dispose()
}

function Get-TestTicket {
  [pscustomobject]@{
    id = 'test'; num = 'TEST-001'; channel = 'Website'; mode = 'Pickup'; update = $false
    day = (Get-Date -Format 'ddd MMM d'); time = '3-5 PM'; name = 'Test Customer'
    ticket = "Name: Test Customer`nPhone: (310) 555-0100`n`n" +
             "#ITEM 5 lb  Chicken Breast`n#CUT Cut into small pieces`n#PACK 1 lb packs = 5 bags`n`n" +
             "#ITEM 3 lb  Goat`n#CUT Curry cut, small pieces`n#PACK All in one bag`n#NOTE Extra fat removed`n`n" +
             "Estimated total: `$44.97 (final price by weight)`nNotes: This is only a test."
  }
}

# ---------------- Menu actions ----------------
$miNow.Add_Click({ Check-Orders -Manual })
$miTest.Add_Click({
  try { Print-Ticket (Get-TestTicket) $true; $tray.ShowBalloonTip(4000, 'Test ticket sent', 'A test ticket should print now.', [System.Windows.Forms.ToolTipIcon]::Info) }
  catch { Show-Msg $_.Exception.Message 'Warning' }
})
$miRe.Add_Click({ Show-Reprint })
$tray.Add_DoubleClick({ Show-Reprint })
$miPause.Add_Click({
  $script:Paused = -not $script:Paused
  $miPause.Text = if ($script:Paused) { 'Resume printing' } else { 'Pause printing' }
  if ($script:Paused) { Set-Status 'Paused. New orders will print when you resume.' }
  else { Set-Status 'Resumed.'; Check-Orders }
})
$miSet.Add_Click({ Show-Settings; Check-Orders })
$miPage.Add_Click({ Start-Process $OrderPage })
$miLog.Add_Click({ if (Test-Path $LogFile) { Start-Process notepad.exe $LogFile } else { Show-Msg 'The log is empty.' } })
$miExit.Add_Click({
  $a = [System.Windows.Forms.MessageBox]::Show("Stop the printer app for now?`n`nIt starts again by itself within 5 minutes (it's meant to run all the time). To pause printing instead, use 'Pause printing'.", $AppName, 'YesNo', 'Warning')
  if ($a -eq 'Yes') { $script:Ctx.ExitThread() }
})
$tray.Add_MouseClick({ param($s, $e) if ($e.Button -eq [System.Windows.Forms.MouseButtons]::Left) { $menu.Show([System.Windows.Forms.Cursor]::Position) } })

# ---------------- Start ----------------
$tray.Visible = $true
Write-Log 'Started'
if ((-not $script:S.key -or -not $script:S.printer) -and -not $Quiet) { Show-Settings }

$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = $CheckEverySeconds * 1000
$timer.Add_Tick({ try { Check-Orders } catch { Write-Log ('Tick error: ' + $_.Exception.Message) } })
$timer.Start()
Check-Orders
if ($script:S.key -and $script:S.printer) {
  $tray.ShowBalloonTip(5000, 'Order printer is on', 'New website orders will print automatically.', [System.Windows.Forms.ToolTipIcon]::Info)
}

$script:Ctx = New-Object System.Windows.Forms.ApplicationContext
try { [System.Windows.Forms.Application]::Run($script:Ctx) }
finally {
  $timer.Stop()
  $tray.Visible = $false
  $tray.Dispose()
  Remove-Item $PidFile -Force -ErrorAction SilentlyContinue
  Write-Log 'Stopped'
  $script:Mutex.ReleaseMutex()
}
