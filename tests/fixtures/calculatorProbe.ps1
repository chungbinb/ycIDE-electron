[Console]::OutputEncoding = [Text.Encoding]::UTF8
$ProgressPreference = 'SilentlyContinue'
$ErrorActionPreference = 'Stop'
Add-Type -Namespace ycIDE -Name Controls -MemberDefinition @"
[System.Runtime.InteropServices.DllImport("user32.dll", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr FindWindowEx(System.IntPtr parent, System.IntPtr after, string cls, string title);
[System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="SendMessageW", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr Read(System.IntPtr hwnd, uint msg, int length, System.Text.StringBuilder buffer);
[System.Runtime.InteropServices.DllImport("user32.dll", EntryPoint="SendMessageW", CharSet=System.Runtime.InteropServices.CharSet.Unicode)]
public static extern System.IntPtr Send(System.IntPtr hwnd, uint msg, int value, string text);
"@
$process = Get-Process -Id $processId
for ($i = 0; $i -lt 80; $i++) {
  $process.Refresh()
  if ($process.HasExited) { throw "exit $($process.ExitCode)" }
  $window = $process.MainWindowHandle
  if ($window -ne [IntPtr]::Zero) { break }
  Start-Sleep -Milliseconds 50
}
if ($process.MainWindowTitle -eq '标准计算器') {
  $zero = [IntPtr]::Zero
  $display = [ycIDE.Controls]::FindWindowEx($window, $zero, 'Static', '0')
  if ($display -eq $zero) { throw 'display missing' }
  function Test-Keys([string]$sequence, [string]$expected) {
    foreach ($key in $sequence.Split(' ')) {
      $button = [ycIDE.Controls]::FindWindowEx($window, $zero, 'Button', $key)
      if ($button -eq $zero) { throw "button missing: $key" }
      $null = [ycIDE.Controls]::Send($button, 245, 0, $null)
    }
    $buffer = New-Object System.Text.StringBuilder 512
    $null = [ycIDE.Controls]::Read($display, 13, 512, $buffer)
    if ($buffer.ToString() -cne $expected) { throw "$sequence expected=$expected actual=$buffer" }
  }
  Test-Keys '0 0 1 2 . . 3 0' '12.30'
  Test-Keys '⌫' '12.3'
  Test-Keys '+ 7 . 7 =' '20'
  Test-Keys '=' '27.7'
  Test-Keys '2 + 3 × 4 =' '20'
  Test-Keys '8 + − 3 =' '5'
  Test-Keys 'C 2 0 0 + 1 0 % =' '220'
  Test-Keys 'C 8 × 2 5 % =' '2'
  Test-Keys 'C 9 √x x² ±' '-9'
  Test-Keys '√x' '计算错误'
  Test-Keys '5 1/x' '0.2'
  Test-Keys 'C 9 ÷ 0 =' '计算错误'
  Test-Keys '7 + 9 CE 6 =' '13'
  Test-Keys 'C 4 ⌫ . 5 × 8 =' '4'
  Test-Keys 'C 5 × ± 2 . 5 =' '-12.5'
  Test-Keys 'C 1 ± 2 +' '-12'
  Test-Keys '4 =' '-8'
  Test-Keys 'C 2 0 0 − 1 0 % =' '180'
  Test-Keys 'C 0 1/x' '计算错误'
  Test-Keys 'C 1 2 3 4 5 6 7 8 9 0 1 2 3 4 5 6' '123456789012345'
  exit 0
}
if ($process.MainWindowTitle -ne '科学计算器') { throw 'window missing' }
$zero = [IntPtr]::Zero
$x = [ycIDE.Controls]::FindWindowEx($window, $zero, 'Edit', [NullString]::Value)
$y = [ycIDE.Controls]::FindWindowEx($window, $x, 'Edit', [NullString]::Value)
$display = [ycIDE.Controls]::FindWindowEx($window, $zero, 'Static', '0')
if ($x -eq $zero -or $y -eq $zero -or $display -eq $zero) { throw "control missing $x $y $display" }
function Test-ButtonResult($name, $expected, $handle = $display) {
  $button = [ycIDE.Controls]::FindWindowEx($window, $zero, 'Button', $name)
  if ($button -eq $zero) { throw "button missing: $name" }
  $null = [ycIDE.Controls]::Send($button, 245, 0, $null)
  $buffer = New-Object System.Text.StringBuilder 512
  $null = [ycIDE.Controls]::Read($handle, 13, 512, $buffer)
  if ($buffer.ToString() -cne $expected) { throw "$name expected=$expected actual=$buffer" }
}
function Set-Operands([string]$left, [string]$right) {
  $null = [ycIDE.Controls]::Send($x, 12, 0, $left)
  $null = [ycIDE.Controls]::Send($y, 12, 0, $right)
}
Test-ButtonResult 'X ^ Y' '8'
Set-Operands '2.5' '4'
Test-ButtonResult 'X + Y' '6.5'
Test-ButtonResult 'X − Y' '-1.5'
Test-ButtonResult 'X × Y' '10'
Test-ButtonResult 'X ÷ Y' '0.625'
Test-ButtonResult 'X²' '6.25'
Test-ButtonResult '1 / X' '0.4'
Test-ButtonResult '结果 → X' '0.4' $x
Test-ButtonResult '结果 → Y' '0.4' $y
Test-ButtonResult '清零' '0'
Test-ButtonResult 'sin X' '0'
Test-ButtonResult 'cos X' '1'
Test-ButtonResult 'tan X' '0'
Test-ButtonResult 'atan X' '0'
Test-ButtonResult 'exp X' '1'
Test-ButtonResult 'π' '3.14159265358979'
Set-Operands '180' '0'
Test-ButtonResult '度 → 弧度' '3.14159265358979'
Test-ButtonResult 'X ÷ Y' '运算无效或结果超出范围'
Set-Operands '30' '1'
Test-ButtonResult '度 → 弧度' '0.523598775598299'
Test-ButtonResult '结果 → X' '0.523598775598299' $x
Test-ButtonResult 'sin X' '0.5'
Set-Operands '1000' '1'
Test-ButtonResult 'exp X' '运算无效或结果超出范围'
Set-Operands '100' '1'
Test-ButtonResult '√X' '10'
Test-ButtonResult 'log10 X' '2'
Set-Operands '1' '1'
Test-ButtonResult 'ln X' '0'
Set-Operands '-4' '1'
Test-ButtonResult '√X' '运算无效或结果超出范围'
Set-Operands '12abc' '1'
Test-ButtonResult 'X + Y' '请输入有效数值'
Set-Operands '' '1'
Test-ButtonResult 'X + Y' '请输入有效数值'
Set-Operands ('9' * 300) '1'
Test-ButtonResult 'X + Y' '请输入有效数值'
Set-Operands '1e2' '2'
Test-ButtonResult 'X ÷ Y' '50'
if (-not $process.CloseMainWindow() -or -not $process.WaitForExit(2000)) { throw 'close failed' }
