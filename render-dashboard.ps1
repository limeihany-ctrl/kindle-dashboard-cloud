param([string]$ApiUrl = 'http://127.0.0.1:8090/api/dashboard')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$data = Invoke-RestMethod -Uri $ApiUrl -TimeoutSec 30
$width = 600
$height = 800
$bmp = [Drawing.Bitmap]::new($width, $height)
$g = [Drawing.Graphics]::FromImage($bmp)
$g.Clear([Drawing.Color]::White)
$g.TextRenderingHint = [Drawing.Text.TextRenderingHint]::AntiAliasGridFit
$black = [Drawing.Brushes]::Black
$pen = [Drawing.Pen]::new([Drawing.Color]::Black, 2)
$thin = [Drawing.Pen]::new([Drawing.Color]::Black, 1)
$fontName = 'Microsoft YaHei'

function Font([float]$size, [Drawing.FontStyle]$style = [Drawing.FontStyle]::Regular) {
  [Drawing.Font]::new($fontName, $size, $style, [Drawing.GraphicsUnit]::Pixel)
}
function Text([string]$value, [float]$x, [float]$y, [Drawing.Font]$font) {
  $g.DrawString($value, $font, $black, $x, $y)
}
function Line([float]$y, [Drawing.Pen]$linePen = $thin) { $g.DrawLine($linePen, 30, $y, 570, $y) }
function U([string]$hex) { -join ($hex.Split(',') | ForEach-Object { [char][Convert]::ToInt32($_, 16) }) }

$now = Get-Date
$week = @((U '661F,671F,65E5'),(U '661F,671F,4E00'),(U '661F,671F,4E8C'),(U '661F,671F,4E09'),(U '661F,671F,56DB'),(U '661F,671F,4E94'),(U '661F,671F,516D'))
Text 'BEIJING' 30 24 (Font 15 Bold)
Text (("{0:yyyy-M-d}  " -f $now) + $week[[int]$now.DayOfWeek]) 30 50 (Font 25 Bold)
Line 88 $pen

Text (U '5317,4EAC,5929,6C14') 30 108 (Font 14 Bold)
Text (([string][math]::Round($data.weather.temp)) + ' C') 30 129 (Font 66 Bold)
Text ([string]$data.weather.label) 36 207 (Font 18 Bold)
$g.DrawLine($thin, 295, 102, 295, 241)
Text ('CODEX ' + (U '5269,4F59,989D,5EA6')) 322 108 (Font 14 Bold)
Text (([string]$data.quota.percent) + '%') 322 137 (Font 55 Bold)
$g.DrawRectangle($thin, 322, 207, 220, 10)
$meterWidth = [math]::Round(218 * [math]::Max(0, [math]::Min(100, [double]$data.quota.percent)) / 100)
if ($meterWidth -gt 0) { $g.FillRectangle($black, 323, 208, $meterWidth, 8) }
Line 242

Text ((U '4ECA,65E5,5F85,529E') + ' / TODO') 30 262 (Font 15 Bold)
$todoY = 294
$todos = @($data.todos)
if ($todos.Count -eq 0) { Text ('Dashboard Todo.md: ' + (U '6682,65E0,5F85,529E')) 30 $todoY (Font 18 Regular) }
foreach ($todo in $todos | Select-Object -First 6) {
  $g.DrawRectangle($pen, 32, $todoY + 5, 15, 15)
  Text ([string]$todo) 60 $todoY (Font 19 Regular)
  $todoY += 38
}
$wordTop = [math]::Max(485, $todoY + 10)
Line $wordTop
Text (([string]$data.word.mode) + ' / WORD') 30 ($wordTop + 22) (Font 14 Bold)
$wordText = [string]$data.word.word
$wordSize = if ($wordText.Length -gt 12) { 28 } elseif ($wordText.Length -gt 9) { 31 } else { 35 }
$wordFont = Font $wordSize Bold
Text $wordText 30 ($wordTop + 50) $wordFont
$wordWidth = $g.MeasureString($wordText, $wordFont).Width
$phoneticX = [math]::Min(405, 38 + $wordWidth)
Text ([string]$data.word.phonetic) $phoneticX ($wordTop + 65) (Font 16 Regular)
Text ([string]$data.word.meaning) 30 ($wordTop + 105) (Font 20 Bold)
Text ([string]$data.word.example) 30 ($wordTop + 143) (Font 17 Italic)
Text ([string]$data.word.translation) 30 ($wordTop + 179) (Font 16 Regular)
Line 758
Text (([string]$data.word.mode) + '  ' + ([string]$data.word.progress) + '  CH ' + ([string]$data.word.chapterProgress)) 30 769 (Font 12 Bold)
Text ((U '66F4,65B0') + (" {0:HH:mm}" -f $now)) 495 769 (Font 12 Regular)

$temp = Join-Path $root ("dashboard.{0}.tmp.png" -f $PID)
$target = Join-Path $root 'dashboard.png'
$bmp.Save($temp, [Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose(); $pen.Dispose(); $thin.Dispose()
for ($attempt = 0; $attempt -lt 20; $attempt++) {
  try {
    Move-Item -LiteralPath $temp -Destination $target -Force
    break
  } catch {
    if ($attempt -eq 19) { throw }
    Start-Sleep -Milliseconds 100
  }
}
Get-Item -LiteralPath $target | Select-Object FullName, Length, LastWriteTime
