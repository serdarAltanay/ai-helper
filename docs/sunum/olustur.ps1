# Yonga tanıtım sunumunu PowerPoint ile üretir (bu bilgisayardaki PowerPoint'i COM üzerinden kullanır; indirme yok).
#
#   powershell -ExecutionPolicy Bypass -File docs\sunum\olustur.ps1 [-Resimler <klasör>]
#
# Çıktı: docs\sunum\Yonga-Tanitim.pptx. -Resimler verilirse her slayt ayrıca PNG olarak o klasöre yazılır (kontrol için).
# Ekran görüntüleri docs\sunum\ekran\ altındadır; arayüz değişince yeniden alınıp bu betik tekrar çalıştırılır.
param([string]$Resimler = '')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$KOK = Split-Path -Parent $MyInvocation.MyCommand.Path
$EKRAN = Join-Path $KOK 'ekran'
$CIKTI = Join-Path $KOK 'Yonga-Tanitim.pptx'
$TOPLAM = 15

# --- Renkler (arayüzdeki styles.css ile aynı) ve yazı tipleri ---
$BG = '141413'; $SURF = '1B1A18'; $SURF2 = '23221F'; $LINE = '2E2D29'; $LINE2 = '45433D'
$TX = 'EBE7DF'; $TX2 = 'B3ADA2'; $TX3 = '8A847A'; $AC = 'D47A4B'; $AC2 = 'E08C5F'; $INK = '1B0F08'
$CODE = '0E0E0D'; $ACSOFT = '2A1D15'
$HF = 'Cambria'; $BF = 'Segoe UI'; $MF = 'Consolas'

function C([string]$hex) {
  $r = [Convert]::ToInt32($hex.Substring(0, 2), 16); $g = [Convert]::ToInt32($hex.Substring(2, 2), 16); $b = [Convert]::ToInt32($hex.Substring(4, 2), 16)
  return [int]($r + 256 * $g + 65536 * $b)
}

# `kod` → Consolas + vurgu rengi, **kalın** → kalın. Konumlar paragraf içinde 1'den başlar.
function Parse-Markup([string]$text) {
  $sb = New-Object System.Text.StringBuilder; $spans = @(); $mono = -1; $bold = -1; $i = 0
  while ($i -lt $text.Length) {
    if ($text[$i] -eq [char]'`') {
      if ($mono -lt 0) { $mono = $sb.Length } else { $spans += , @{ s = $mono + 1; l = $sb.Length - $mono; k = 'mono' }; $mono = -1 }
      $i++; continue
    }
    if ($i + 1 -lt $text.Length -and $text[$i] -eq [char]'*' -and $text[$i + 1] -eq [char]'*') {
      if ($bold -lt 0) { $bold = $sb.Length } else { $spans += , @{ s = $bold + 1; l = $sb.Length - $bold; k = 'bold' }; $bold = -1 }
      $i += 2; continue
    }
    [void]$sb.Append($text[$i]); $i++
  }
  return @{ plain = $sb.ToString(); spans = $spans }
}

# Paragraf dizisinden metin kutusu. Paragraf: @{ t; size; color; bold; font; after; bullet; align; raw }
function Add-Rich($s, [single]$l, [single]$t, [single]$w, [single]$h, $paras, [int]$anchor = 1, [string]$name = '') {
  $sh = $s.Shapes.AddTextbox(1, $l, $t, $w, $h)
  if ($name) { $sh.Name = $name }
  $tf = $sh.TextFrame; $tf.WordWrap = -1; $tf.AutoSize = 0
  $tf.MarginLeft = 0; $tf.MarginRight = 0; $tf.MarginTop = 0; $tf.MarginBottom = 0; $tf.VerticalAnchor = $anchor
  $parsed = @(); $texts = @()
  foreach ($p in $paras) {
    if ($p.raw) { $r = @{ plain = $p.t; spans = @() } } else { $r = Parse-Markup $p.t }
    $r.plain = $r.plain.Replace([string][char]0xA6, [string][char]0xA0)  # ¦ → bölünmez boşluk (ör. 512¦MB)
    $parsed += , $r; $texts += $r.plain
  }
  $tr = $tf.TextRange; $tr.Text = ($texts -join "`r")
  $anyBullet = $false; $off = 0
  for ($i = 0; $i -lt $paras.Count; $i++) {
    $p = $paras[$i]; $pr = $tr.Paragraphs($i + 1)
    $f = $pr.Font
    $f.Name = [string]$(if ($p.font) { $p.font } else { $BF }); $f.Size = [single]$(if ($p.size) { $p.size } else { 14 })
    $f.Color.RGB = [int](C $(if ($p.color) { $p.color } else { $TX })); $f.Bold = [int]$(if ($p.bold) { -1 } else { 0 })
    $pf = $pr.ParagraphFormat
    $pf.Alignment = [int]$(if ($p.align) { $p.align } else { 1 })
    $pf.LineRuleAfter = 0; $pf.SpaceAfter = [single]$(if ($null -ne $p.after) { $p.after } else { 0 })
    $pf.LineRuleBefore = 0; $pf.SpaceBefore = 0
    if ($p.bullet) {
      $anyBullet = $true; $pf.Bullet.Visible = -1; $pf.Bullet.Character = 9632
      $pf.Bullet.Font.Color.RGB = (C $AC); $pf.Bullet.RelativeSize = 0.55
    } else { $pf.Bullet.Visible = 0 }
    foreach ($sp in $parsed[$i].spans) {
      $c = $tr.Characters([int]($off + $sp.s), [int]$sp.l)
      if ($sp.k -eq 'mono') { $c.Font.Name = $MF; $c.Font.Color.RGB = (C $AC2) } else { $c.Font.Bold = -1; $c.Font.Color.RGB = (C $TX) }
    }
    $off += $parsed[$i].plain.Length + 1
  }
  if ($anyBullet) { $sh.TextFrame.Ruler.Levels(1).FirstMargin = 0; $sh.TextFrame.Ruler.Levels(1).LeftMargin = 16 }
  # Metin kutusu metne göre küçülmesin: dikey hizalama (orta/alt) ancak sabit yükseklikte çalışır.
  $sh.TextFrame2.AutoSize = 0; $sh.Height = $h
  return $sh
}

function Add-Text($s, $text, $l, $t, $w, $h, $size = 14, $color = $TX, $font = $BF, [switch]$bold, [int]$align = 1, [int]$anchor = 1) {
  return Add-Rich $s $l $t $w $h @(@{ t = $text; size = $size; color = $color; font = $font; bold = [bool]$bold; align = $align }) $anchor
}

function Add-Label($s, $text, $l, $t, $w, $color = $TX3, $size = 10) {
  $sh = Add-Rich $s $l $t $w ($size + 6) @(@{ t = $text; size = $size; color = $color; font = $MF; raw = $true })
  $sh.TextFrame2.TextRange.Font.Spacing = 1.2
  return $sh
}

function Add-Box($s, [single]$l, [single]$t, [single]$w, [single]$h, $fill = $SURF, $line = $LINE, [single]$weight = 0.75, [switch]$dash) {
  $sh = $s.Shapes.AddShape(1, $l, $t, $w, $h)
  if ($fill) { $sh.Fill.Visible = -1; $sh.Fill.Solid(); $sh.Fill.ForeColor.RGB = (C $fill) } else { $sh.Fill.Visible = 0 }
  if ($line) { $sh.Line.Visible = -1; $sh.Line.ForeColor.RGB = (C $line); $sh.Line.Weight = $weight } else { $sh.Line.Visible = 0 }
  if ($dash) { $sh.Line.DashStyle = 4 }
  $sh.Shadow.Visible = 0
  return $sh
}

function Add-Num($s, [single]$l, [single]$t, [single]$size, $n) {
  $b = Add-Box $s $l $t $size $size $AC $null
  $tf = $b.TextFrame; $tf.MarginLeft = 0; $tf.MarginRight = 0; $tf.MarginTop = 0; $tf.MarginBottom = 0; $tf.VerticalAnchor = 3
  $tr = $tf.TextRange; $tr.Text = "$n"; $tr.Font.Name = $BF; $tr.Font.Size = [single][Math]::Round($size * 0.55); $tr.Font.Bold = -1
  $tr.Font.Color.RGB = (C $INK); $tr.ParagraphFormat.Alignment = 2
  return $b
}

function Add-Arrow($s, [single]$x1, [single]$y1, [single]$x2, [single]$y2) {
  $ln = $s.Shapes.AddLine($x1, $y1, $x2, $y2)
  $ln.Line.ForeColor.RGB = (C '6F6A61'); $ln.Line.Weight = 1.25; $ln.Line.EndArrowheadStyle = 2
  return $ln
}

# Resmi (maxW × maxH) kutusuna en-boy oranını koruyarak sığdırır; ince çerçeve ve alternatif metin ekler.
function Add-Pic($s, $file, $l, $t, $maxW, $maxH, [string]$alt, [switch]$center) {
  $path = Join-Path $EKRAN $file
  $img = [System.Drawing.Image]::FromFile($path); $pw = $img.Width; $ph = $img.Height; $img.Dispose()
  $k = [Math]::Min($maxW / $pw, $maxH / $ph); $w = $pw * $k; $h = $ph * $k
  if ($center) { $l = $l + ($maxW - $w) / 2; $t = $t + ($maxH - $h) / 2 }
  $pic = $s.Shapes.AddPicture($path, 0, -1, [single]$l, [single]$t, [single]$w, [single]$h)
  $pic.Line.Visible = -1; $pic.Line.ForeColor.RGB = (C $LINE2); $pic.Line.Weight = 0.75
  $pic.AlternativeText = $alt; $pic.Name = "Ekran: $file"
  return $pic
}

function Add-Logo($s, [single]$l, [single]$t, [single]$size, [single]$gap) {
  [void](Add-Box $s $l $t $size $size $AC $null)
  [void](Add-Box $s ($l + $size + $gap) $t $size $size $AC $null)
  [void](Add-Box $s $l ($t + $size + $gap) $size $size $AC $null)
  $in = $size * 0.22
  [void](Add-Box $s ($l + $size + $gap + $in) ($t + $size + $gap + $in) ($size - 2 * $in) ($size - 2 * $in) $null $AC ([Math]::Max(0.75, $size * 0.09)))
}

function Add-Code($s, $l, $t, $w, $h, [string[]]$lines, $size = 11.5) {
  [void](Add-Box $s $l $t $w $h $CODE $LINE)
  $paras = @()
  foreach ($ln in $lines) {
    $col = $(if ($ln.TrimStart().StartsWith('#')) { $TX3 } else { $TX })
    $paras += , @{ t = $ln; size = $size; color = $col; font = $MF; raw = $true; after = 2 }
  }
  return Add-Rich $s ($l + 14) ($t + 12) ($w - 28) ($h - 24) $paras
}

$script:no = 0
function New-Slide($kicker, $title, $notes) {
  $script:no++
  $s = $pres.Slides.AddSlide($pres.Slides.Count + 1, $layout)
  $ti = $s.Shapes.Title
  $ti.Left = 48; $ti.Top = 50; $ti.Width = 864; $ti.Height = 48
  $tf = $ti.TextFrame; $tf.MarginLeft = 0; $tf.MarginRight = 0; $tf.MarginTop = 0; $tf.MarginBottom = 0; $tf.VerticalAnchor = 1; $tf.WordWrap = -1
  $tr = $tf.TextRange; $tr.Text = $title; $tr.Font.Name = $HF; $tr.Font.Size = 30; $tr.Font.Bold = 0; $tr.Font.Color.RGB = (C $TX)
  $tr.ParagraphFormat.Alignment = 1
  [void](Add-Label $s $kicker 48 30 600 $AC 10.5)
  # alt bilgi: küçük logo + ad, sayfa numarası
  Add-Logo $s 48 516 4.5 1.5
  [void](Add-Label $s 'YONGA' 62 512 120 $TX3 9)
  [void](Add-Rich $s 812 512 100 16 @(@{ t = ('{0:00} / {1:00}' -f $script:no, $TOPLAM); size = 9; color = $TX3; font = $MF; align = 3; raw = $true }))
  if ($notes) { $s.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = $notes }
  return $s
}

# ------------------------------------------------------------------------------------------------
$calisiyordu = @(Get-Process POWERPNT -ErrorAction SilentlyContinue).Count -gt 0
$app = New-Object -ComObject PowerPoint.Application
$pres = $app.Presentations.Add(0)
# Hata olursa gizli PowerPoint açık kalmasın (önceden açık olan PowerPoint'e dokunulmaz).
trap { $pres.Close(); if (-not $calisiyordu) { $app.Quit() }; break }
$pres.PageSetup.SlideWidth = 960; $pres.PageSetup.SlideHeight = 540

$th = $pres.SlideMaster.Theme
$th.ThemeFontScheme.MajorFont.Item(1).Name = $HF
$th.ThemeFontScheme.MinorFont.Item(1).Name = $BF
# Koyu tema: metin (Koyu 1) açık, zemin (Açık 1) koyu — PowerPoint'te eklenen yeni metin de okunur olur.
$renk = @{ 1 = $TX; 2 = $BG; 3 = $TX2; 4 = $SURF; 5 = $AC; 6 = '82B06C'; 7 = 'D6A647'; 8 = 'D8604F'; 9 = '7A756B'; 10 = $LINE2; 11 = $AC2; 12 = $TX2 }
foreach ($k in $renk.Keys) { $th.ThemeColorScheme.Colors($k).RGB = (C $renk[$k]) }
$pres.SlideMaster.Background.Fill.Solid(); $pres.SlideMaster.Background.Fill.ForeColor.RGB = (C $BG)

$layout = $null
foreach ($cl in $pres.SlideMaster.CustomLayouts) { if ($cl.Name -match 'Title Only|Yalnızca Başlık|Yalnız Başlık|Yalnızca başlık') { $layout = $cl } }
if (-not $layout) { $layout = $pres.SlideMaster.CustomLayouts.Item(6) }

# ================================= 1. Kapak =================================
$script:no++
$s = $pres.Slides.AddSlide(1, $layout)
Add-Logo $s 48 150 34 6
$ti = $s.Shapes.Title
$ti.Left = 48; $ti.Top = 232; $ti.Width = 440; $ti.Height = 84
$tf = $ti.TextFrame; $tf.MarginLeft = 0; $tf.MarginRight = 0; $tf.MarginTop = 0; $tf.MarginBottom = 0; $tf.VerticalAnchor = 1
$tr = $tf.TextRange; $tr.Text = 'Yonga'; $tr.Font.Name = $HF; $tr.Font.Size = 66; $tr.Font.Color.RGB = (C $TX); $tr.ParagraphFormat.Alignment = 1
[void](Add-Rich $s 48 318 440 64 @(
    @{ t = 'Gömülü C/C++ ekipleri için'; size = 20; color = $TX2 },
    @{ t = 'çevrimdışı yapay zekâ asistanı'; size = 20; color = $TX2 }))
[void](Add-Label $s 'SOHBET · KODLAMA AJANI · DOKÜMAN ARAMA · ÇEVRİMDIŞI KURULUM' 48 400 440 $AC 10.5)
[void](Add-Text $s 'Tanıtım ve kurulum · v0.5.0 · Aralık 2026' 48 466 440 20 12 $TX3)
[void](Add-Pic $s 'ajan-baslangic.jpg' 520 70 392 400 'Ajan başlangıç ekranı: seçilen proje klasörü ve proje kartı' -center)
$s.NotesPage.Shapes.Placeholders.Item(2).TextFrame.TextRange.Text = 'Yonga: internete hiç bağlanmayan ortamlarda gömülü C/C++ ekiplerine sohbet, kodlama ajanı ve kurum dokümanlarında arama sunar. Sağdaki görüntü, ajanın bir proje klasörüyle açılış ekranı.'

# ================================= 2. Genel bakış =================================
$s = New-Slide 'GENEL BAKIŞ' 'İnternetsiz çalışan, ekibe ait bir yapay zekâ asistanı' 'Üç fikir: her şey teslim diskinden gelir; modeller sunucu bilgisayarda yerel çalışır; bir sunucu tüm ekibe hizmet verir. Diyagramdaki tüm bileşenler istenirse tek bilgisayarda da çalışır.'
$rows = @(
  @('Tamamen çevrimdışı', 'Model motoru, modeller, araçlar ve sistem bileşenleri imzalı paketlerle teslim diskinden kurulur. Hedefte internet gerekmez.'),
  @('Yerel modeller', 'llama.cpp ile tek GPU''lu bir bilgisayarda çalışır. Kurulum donanıma uygun model setini (katman) önerir.'),
  @('Ekip için', 'Bir sunucu ağdaki geliştirici bilgisayarlarına hizmet verir. Erişim IP izin listesiyle, işlemler denetim kaydıyla izlenir.')
)
for ($i = 0; $i -lt 3; $i++) {
  $y = 128 + $i * 118
  [void](Add-Box $s 48 ($y + 6) 10 10 $AC $null)
  [void](Add-Text $s $rows[$i][0] 70 $y 340 24 17 $TX $BF -bold)
  [void](Add-Text $s $rows[$i][1] 70 ($y + 28) 350 80 14 $TX2)
}
# Mimari diyagramı
[void](Add-Box $s 452 150 156 250 $SURF $LINE)
[void](Add-Label $s 'GELİŞTİRİCİ PC''LERİ' 464 162 140 $TX3 9)
$ic = @(@('Web tarayıcı', 'sohbet, yönetim'), @('yonga ui', 'ajan arayüzü'), @('yonga', 'terminalde ajan'))
for ($i = 0; $i -lt 3; $i++) {
  $y = 188 + $i * 68
  [void](Add-Box $s 464 $y 132 56 $SURF2 $LINE)
  [void](Add-Rich $s 474 ($y + 9) 116 40 @(@{ t = $ic[$i][0]; size = 12; bold = $true; after = 1 }, @{ t = $ic[$i][1]; size = 11; color = $TX2 }))
}
[void](Add-Box $s 636 124 276 300 $null $LINE2 0.75 -dash)
[void](Add-Label $s 'SUNUCU PC · EKRANSIZ OLABİLİR' 648 134 260 $TX3 9)
[void](Add-Box $s 652 158 244 124 $SURF $AC 1)
[void](Add-Rich $s 666 170 220 104 @(
    @{ t = 'Gateway :8780'; size = 13; bold = $true; after = 4 },
    @{ t = 'IP izin listesi, denetim kaydı'; size = 11.5; color = $TX2; after = 1 },
    @{ t = 'Profiller ve yedek zinciri'; size = 11.5; color = $TX2; after = 1 },
    @{ t = 'Kuyruk ve öncelik'; size = 11.5; color = $TX2; after = 1 },
    @{ t = 'Doküman koleksiyonları'; size = 11.5; color = $TX2 }))
[void](Add-Box $s 652 304 244 104 $SURF $LINE)
[void](Add-Rich $s 666 316 220 84 @(
    @{ t = 'Model motoru (llama.cpp)'; size = 13; bold = $true; after = 4 },
    @{ t = 'Sohbet ve ajan modelleri'; size = 11.5; color = $TX2; after = 1 },
    @{ t = 'Embedding ve yeniden sıralama'; size = 11.5; color = $TX2; after = 1 },
    @{ t = 'Denetleyici çökeni yeniden başlatır'; size = 11.5; color = $TX2 }))
[void](Add-Arrow $s 608 220 652 220)
[void](Add-Arrow $s 774 282 774 304)
[void](Add-Text $s 'Hepsi tek bilgisayarda da çalışabilir (Tek bilgisayar rolü).' 452 440 460 36 12 $TX3)

# ================================= 3. Özellikler =================================
$s = New-Slide 'ÖZELLİKLER' 'Altı temel yetenek' 'Sunumun geri kalanı bu altı başlığı sırayla gösterir; kurulum en sonda.'
$cards = @(
  @('Sohbet', 'Kod inceleme, mimari tartışma, hata ayıklama. Efor ve model seçimi, kalıcı geçmiş.'),
  @('Kaynaklı yanıt', 'Datasheet, kılavuz ve standartlarda arar; yanıtı [1], [2] alıntılarıyla verir.'),
  @('Kodlama ajanı', 'Seçilen klasörde dosya okur ve yazar, komut çalıştırır. Her değişiklik onaylı ve geri alınabilir.'),
  @('Gömülü araçlar', 'Derleme, test, cppcheck / clang-tidy / MISRA, bellek raporu, clangd, QEMU / Renode.'),
  @('Uzun işler', '12 saate kadar arka plan işleri, salt okunur kod inceleme, betikler için JSON çıktı.'),
  @('Yönetim', 'Erişim, model sunucuları, sunucu durumu, dokümanlar ve denetim kaydı tarayıcıdan.')
)
for ($i = 0; $i -lt 6; $i++) {
  $x = 48 + ($i % 3) * 294; $y = 122 + [Math]::Floor($i / 3) * 186
  [void](Add-Box $s $x $y 276 168 $SURF $LINE)
  [void](Add-Label $s ('{0:00}' -f ($i + 1)) ($x + 18) ($y + 16) 60 $AC 10)
  [void](Add-Text $s $cards[$i][0] ($x + 18) ($y + 36) 240 26 17 $TX $BF -bold)
  [void](Add-Text $s $cards[$i][1] ($x + 18) ($y + 68) 240 92 14 $TX2)
}

# ================================= 4. Sohbet =================================
$s = New-Slide 'SOHBET' 'Yanıtlar kurumun kendi dokümanlarına dayanır' 'Örnek: iki koleksiyon seçili (ARINC-429 kurum notu ve kodlama standardı). Yanıttaki her bilgi bir kaynağa bağlı; alttaki Kaynaklar listesinde parçalar görünür.'
[void](Add-Pic $s 'sohbet.jpg' 48 118 450 372 'Sohbet: iki koleksiyondan alıntılı yanıt ve kaynak listesi')
[void](Add-Rich $s 530 122 382 236 @(
    @{ t = 'Bulunan parçalar soruyla birlikte modele verilir; kaynakta olmayan register, adres ya da zamanlama değerini uydurmaması istenir.'; bullet = $true; after = 10; color = $TX2 },
    @{ t = 'Her bilgi `[n]` alıntısıyla gelir; alıntıya tıklayınca parçanın metni açılır.'; bullet = $true; after = 10; color = $TX2 },
    @{ t = 'Efor ve model seçimi sohbet kutusundadır. Koleksiyonlar **Kaynaklar** düğmesinden seçilir:'; bullet = $true; color = $TX2 }))
[void](Add-Pic $s 'kaynak-secici.jpg' 530 300 382 124 'Sohbet kutusunda Kaynaklar düğmesiyle koleksiyon seçimi')
[void](Add-Text $s 'Seçili koleksiyonlarda her soru için arama yapılır; bulunan parçalar yanıta alıntıyla eklenir.' 530 436 382 40 12 $TX3)

# ================================= 5. Efor =================================
$s = New-Slide 'EFOR' 'Efor, düşünme süresini ve modeli belirler' 'Hızlı: saniyeler içinde kısa yanıt. Derin: saatler sürebilecek işler için en güvenilir model. Aynı seçici web sohbetinde, yonga ui''da ve terminalde (--efor) var.'
$ef = @(
  @('Hızlı', 'Qwen3.5-9B', 'Yok', '40', 'Soru-cevap, küçük düzeltme'),
  @('Normal', 'Qwen3.6-35B-A3B', '~4K token', '80', 'Günlük iş'),
  @('Yüksek', 'Qwen4-35B-A3B', '~32K token', '150', 'Zor hata, tasarım'),
  @('Derin', 'Qwen3.6-27B', 'Sınırsız', '300', 'Saatler süren iş')
)
for ($i = 0; $i -lt 4; $i++) {
  $x = 48 + $i * 220
  [void](Add-Box $s $x 122 204 300 $SURF $LINE)
  for ($j = 0; $j -lt 4; $j++) {
    if ($j -le $i) { [void](Add-Box $s ($x + 18 + $j * 15) 140 10 10 $AC $null) } else { [void](Add-Box $s ($x + 18 + $j * 15) 140 10 10 $null $LINE2) }
  }
  [void](Add-Text $s $ef[$i][0] ($x + 18) 160 170 32 24 $TX $HF)
  $kv = @(@('MODEL (K1.5)', $ef[$i][1]), @('DÜŞÜNME', $ef[$i][2]), @('ADIM SINIRI', $ef[$i][3]), @('NE İÇİN', $ef[$i][4]))
  for ($j = 0; $j -lt 4; $j++) {
    $y = 206 + $j * 52
    [void](Add-Label $s $kv[$j][0] ($x + 18) $y 170 $TX3 9)
    [void](Add-Text $s $kv[$j][1] ($x + 18) ($y + 15) 172 40 14 $TX)
  }
}
[void](Add-Text $s 'Modeller K1.5 katmanı içindir (RTX 4000 Ada, 20 GB). Katmanda eforun kendi modeli yoksa ana model kullanılır. Düşünme bütçeleri Yönetim → Modeller''den değiştirilir.' 48 438 864 44 12 $TX3)

# ================================= 6. Ajan: başlangıç =================================
$s = New-Slide 'KODLAMA AJANI' 'Ajan yalnızca seçtiğiniz klasörde çalışır' 'yonga ui komutu yerel ajan arayüzünü açar. Klasör seçilince proje kartı çıkar: proje türü, YONGA.md''deki derleme ve test komutları, bulunan araçlar. Eksik araçlar turuncu yazılır.'
$st = @(
  @('Klasörü seçin', 'Windows penceresi, uygulama içi gezgin ya da yol. Proje türü, derleme/test komutları ve araçlar kendiliğinden bulunur.'),
  @('Modu ve eforu seçin', '**Sor:** her değişiklik ve komut onaylanır. **Otomatik:** sormadan uygular. **Plan:** yalnızca okur, plan çıkarır.'),
  @('Görevi yazın', 'Araç çağrıları, diff''ler ve komut çıktıları canlı görünür. Sekme kapansa da ajan çalışmayı sürdürür.')
)
for ($i = 0; $i -lt 3; $i++) {
  $y = 124 + $i * 118
  [void](Add-Num $s 48 $y 24 ($i + 1))
  [void](Add-Text $s $st[$i][0] 86 ($y + 1) 320 24 17 $TX $BF -bold)
  [void](Add-Rich $s 86 ($y + 30) 324 84 @(@{ t = $st[$i][1]; size = 14; color = $TX2 }))
}
[void](Add-Pic $s 'ajan-baslangic.jpg' 440 124 472 320 'Ajan başlangıç ekranı: seçilen klasör ve proje kartı')
[void](Add-Rich $s 440 454 472 36 @(@{ t = '`YONGA.md`: projenin derleme ve test komutları ve kuralları; ajan her oturumda okur.'; size = 12; color = $TX3 }))

# ================================= 7. Ajan: izin =================================
$s = New-Slide 'İZİN VE GÜVENLİK' 'Her değişiklik önce size gösterilir' 'Görüntü, ajanın ilk önerdiği dosya. Satır 31 ve 40''taki karşılaştırmalar metni değil işaretçiyi karşılaştırıyordu. Ret nedeni ajana iletildi, ajan strcmp ile yeniden yazdı. Sonraki adımlar için Tümüne onay verildi.'
[void](Add-Pic $s 'ajan-izin.jpg' 48 118 440 372 'Sor modunda dosya oluşturma için izin kartı ve diff')
[void](Add-Label $s 'KARTTAKİ SEÇENEKLER' 512 122 400 $TX3 9)
[void](Add-Rich $s 512 142 400 156 @(
    @{ t = '**Onayla:** yalnızca bu değişiklik'; size = 14; color = $TX2; after = 6 },
    @{ t = '**Oturum boyunca izin ver:** bu dosya ya da komut bir daha sorulmaz'; size = 14; color = $TX2; after = 6 },
    @{ t = '**Tümüne onay:** oturum Otomatik moda geçer'; size = 14; color = $TX2; after = 6 },
    @{ t = '**Reddet:** isteğe bağlı nedenle; ajan buna göre yön değiştirir'; size = 14; color = $TX2 }))
[void](Add-Box $s 512 310 400 92 $ACSOFT $AC 0.75)
[void](Add-Rich $s 526 320 372 74 @(@{ t = 'Bu denemede ajanın ilk testi metinleri `!=` ile, yani işaretçi olarak karşılaştırıyordu. "strcmp kullan" notuyla reddedildi; ajan dosyayı düzeltip yeniden sundu.'; size = 13; color = $TX }) 3)
[void](Add-Rich $s 512 416 400 76 @(@{ t = 'Yazma yalnızca seçilen klasörde. Silme, `git push`, ağ erişimi gibi tehlikeli komutlar her modda sorulur. Her tur **Geri al** ile geri alınır.'; size = 13; color = $TX2 }))

# ================================= 8. Gömülü araçlar =================================
$s = New-Slide 'GÖMÜLÜ ARAÇLAR' 'Derler, test eder, sonucu doğrular' 'Görüntüde ajan derledi (0 hata, 0 uyarı), testleri çalıştırdı ve 1 testin başarısız olduğunu gördü; ardından test programını doğrudan çalıştırıp hatayı inceledi. Araçlar klasörde C/C++ projesi algılanınca sunulur.'
[void](Add-Pic $s 'ajan-test.jpg' 48 124 440 290 'Ajan derleme ve test adımları: 1 geçti, 1 başarısız')
[void](Add-Text $s 'Yazılan her C/C++ dosyası anında derleyiciyle denetlenir. Kod değişip derlenmeden biten tur "derlenmedi" rozetiyle işaretlenir.' 48 424 440 64 13 $TX2)
$tools = @(
  @('build', 'Hatalar dosya:satır ile; flash/RAM kullanımı ve değişimi'),
  @('run_tests', 'CTest, Unity, GoogleTest, CppUTest sonuçlarının özeti'),
  @('analyze', 'cppcheck ve clang-tidy; MISRA kural metinleri ve sapmalar'),
  @('memory_report', 'ELF ve linker script''ten bellek bölgelerinin doluluğu'),
  @('code_nav', 'clangd ile tanım, başvurular, yapı alanı ofsetleri'),
  @('simulate', 'Firmware ve hedef testlerini QEMU ya da Renode''da çalıştırır')
)
for ($i = 0; $i -lt 6; $i++) {
  $y = 124 + $i * 61
  [void](Add-Text $s $tools[$i][0] 516 $y 396 18 13 $AC2 $MF)
  [void](Add-Text $s $tools[$i][1] 516 ($y + 20) 396 38 14 $TX2)
}

# ================================= 9. Terminal ve uzun işler =================================
$s = New-Slide 'TERMİNAL VE UZUN İŞLER' 'Aynı ajan terminalden ve arka planda da çalışır' 'Arka plan işi terminal kapansa da sürer; yonga is izle ile izlenir, sonunda rapor yazılır. yonga incele dosyalara dokunmaz, bulgu listesi verir. --json betiklerde ve otomasyonda kullanılır.'
[void](Add-Code $s 48 122 520 298 @(
    '# Bu klasörde etkileşimli oturum', 'yonga',
    '# Tek seferlik görev, bitince çıkar', 'yonga "uart.c taşmasını düzelt, derle"',
    '# Saatler sürecek iş: arka planda', 'yonga is baslat "görev" --efor derin --sure 12sa', 'yonga is izle',
    '# Salt okunur kod inceleme', 'yonga incele --diff',
    '# Betikler için: satır başına bir JSON olay', 'yonga "görev" --mod otomatik --json',
    '# 2. tur ve sonrasını geri al', 'yonga geri-al 2') 13)
[void](Add-Rich $s 48 432 520 56 @(@{ t = 'Oturum içinde: `/mod`, `/efor`, `/model`, `/geri-al`, `/baglam`. Türkçe klavyede `/` yerine `\` de olur.'; size = 12; color = $TX3 }))
[void](Add-Text $s '12 saat' 604 118 308 64 50 $AC $HF)
[void](Add-Text $s 'arka plan işinin en uzun süresi' 604 184 308 22 13 $TX2)
[void](Add-Rich $s 604 230 308 260 @(
    @{ t = 'Model sunucusu kısa süre koparsa ajan bekler ve kaldığı yerden sürer.'; bullet = $true; after = 12; color = $TX2 },
    @{ t = 'Bağlam dolarken eski araç çıktıları budanır, eski turlar özetlenir.'; bullet = $true; after = 12; color = $TX2 },
    @{ t = 'Oturumlar proje klasöründe `.yonga` altında saklanır; `--devam` ile sürdürülür.'; bullet = $true; color = $TX2 }))

# ================================= 10. Kaynak ekleme =================================
$s = New-Slide 'KAYNAK EKLEME' 'Doküman koleksiyonu dört adımda eklenir' 'Koleksiyon başına bir ürün ailesi önerilir (ör. stm32f4, kodlama-standardi). Aynı dosya iki kez yüklenemez; ayrıştırıcı güncellenince Yeniden işle yeterlidir, dosyayı yeniden yüklemek gerekmez.'
$st = @(
  @('Yönetim → Dokümanlar', 'Kimlik (ör. stm32f4), ad ve açıklama yazıp Oluştur.'),
  @('Dosyaları yükleyin', 'Sürükleyip bırakın ya da Dosya seç…; dosya başına en çok 512¦MB.'),
  @('İşlenmesini bekleyin', 'Okuma, parçalama, anahtar kelime dizini, vektör. İlerleme Durum sütununda.'),
  @('Arama testiyle deneyin', 'Bir register adı ve bir doğal dil sorusuyla sonuçlara bakın.')
)
for ($i = 0; $i -lt 4; $i++) {
  $y = 124 + $i * 88
  [void](Add-Num $s 48 $y 22 ($i + 1))
  [void](Add-Text $s $st[$i][0] 84 $y 340 22 16 $TX $BF -bold)
  [void](Add-Text $s $st[$i][1] 84 ($y + 26) 340 56 14 $TX2)
}
[void](Add-Pic $s 'dokumanlar.jpg' 452 124 460 292 'Yönetim, Dokümanlar sekmesi: koleksiyonlar ve yüklenen doküman')
$chips = @('PDF', 'DOCX', 'XLSX', 'MD / TXT / CSV', 'Kaynak kod', 'SVD'); $x = 452
foreach ($c in $chips) {
  $w = $c.Length * 6.4 + 18
  [void](Add-Box $s $x 428 $w 20 $SURF2 $LINE)
  [void](Add-Rich $s $x 428 $w 20 @(@{ t = $c; size = 10; font = $MF; color = $TX; align = 2; raw = $true }) 3)
  $x += $w + 6
}
[void](Add-Text $s 'Taranmış PDF''te metin yoktur (OCR sonraki fazda). Eski .doc ve .xls desteklenmez; yeni biçimde kaydedin.' 452 456 460 34 12 $TX3)

# ================================= 11. Arama =================================
$s = New-Slide 'ARAMA' 'Kullanıcılar ve ajan aynı aramayı kullanır' 'Anahtar kelime araması GPU gerektirmez ve her zaman çalışır; register adlarında en isabetlisidir. Vektör araması embedding sunucusu varsa devreye girer, Türkçe soru ile İngilizce dokümanı eşleştirir.'
[void](Add-Pic $s 'arama-testi.jpg' 48 124 470 304 'Arama testi: SSM sorusuna üç sonuç, kelime ve vektör eşleşmeleri')
[void](Add-Text $s 'Arama testi, kullanıcıların ve ajanın göreceği sonuçları aynen gösterir.' 48 440 470 40 12 $TX3)
[void](Add-Box $s 548 124 174 48 $SURF $LINE)
[void](Add-Text $s 'Anahtar kelime (BM25)' 548 124 174 48 13 $TX $BF -align 2 -anchor 3)
[void](Add-Box $s 738 124 174 48 $SURF $LINE)
[void](Add-Text $s 'Vektör (embedding)' 738 124 174 48 13 $TX $BF -align 2 -anchor 3)
[void](Add-Arrow $s 635 172 700 194); [void](Add-Arrow $s 825 172 760 194)
$fl = @('RRF ile birleştirme', 'Yeniden sıralama (rerank)', 'En iyi 6 parça modele gider')
for ($i = 0; $i -lt 3; $i++) {
  $y = 194 + $i * 62
  $ln = $(if ($i -eq 2) { $AC } else { $LINE })
  [void](Add-Box $s 548 $y 364 40 $SURF $ln)
  [void](Add-Text $s $fl[$i] 548 $y 364 40 13 $TX $BF -align 2 -anchor 3)
  if ($i -lt 2) { [void](Add-Arrow $s 730 ($y + 40) 730 ($y + 62)) }
}
[void](Add-Label $s 'SOHBETTE' 548 390 364 $TX3 9)
[void](Add-Rich $s 548 406 364 22 @(@{ t = '**Kaynaklar** düğmesiyle koleksiyon seçilir.'; size = 14; color = $TX2 }))
[void](Add-Label $s 'AJANDA' 548 438 364 $TX3 9)
[void](Add-Rich $s 548 454 364 22 @(@{ t = '`search_docs` aracı aynı koleksiyonlarda arar.'; size = 14; color = $TX2 }))

# ================================= 12. Yönetim =================================
$s = New-Slide 'YÖNETİM PANELİ' 'Sunucu tarayıcıdan yönetilir' 'Yönetim paneline yalnızca yönetici rolündeki adreslerden ve parolayla girilir. Her işlem denetim kaydına düşer. Sunucu sekmesi ekransız sunucuyu uzaktan izlemek için: GPU, motorlar, günlükler, yeniden başlatma.'
[void](Add-Pic $s 'modeller.jpg' 48 124 420 334 'Yönetim, Modeller sekmesi: model sunucuları ve profil zincirleri')
[void](Add-Text $s 'Her profilin birincil ve yedek sunucusu; biri yanıt vermezse sıradakine geçilir.' 48 464 420 30 12 $TX3)
[void](Add-Pic $s 'erisim.jpg' 492 124 420 182 'Yönetim, Erişim sekmesi: IP izin listesi')
$tabs = @(
  @('Erişim', 'IP ya da ağ bloğu; kullanıcı ya da yönetici'),
  @('Modeller', 'Model sunucuları, yedek zinciri, efor ayarları'),
  @('Sunucu', 'GPU, VRAM, motorlar, günlükler, yeniden başlatma'),
  @('Dokümanlar', 'Koleksiyonlar ve arama testi'),
  @('Denetim', 'Girişler, reddedilen erişimler, model kullanımı'),
  @('Sistem', 'Yedekler, sistem istemi, güncelleme, parola')
)
for ($i = 0; $i -lt 6; $i++) {
  $y = 324 + $i * 28
  [void](Add-Text $s $tabs[$i][0] 492 ($y + 1) 96 20 12 $AC2 $MF)
  [void](Add-Text $s $tabs[$i][1] 592 $y 320 22 14 $TX2)
}

# ================================= 13. Kurulum modları =================================
$s = New-Slide 'KURULUM MODLARI' 'Üç rol, tek kurulum paketi' 'Rol sihirbazın ilk sorusudur. Model dosyaları ister katman paketiyle gelir, ister bilgisayarda zaten duran GGUF dosyalarından alınır; ikisi birlikte de kullanılabilir.'
$roles = @(
  @('Tek bilgisayar', 'Gateway, model motoru, modeller ve ajan aynı bilgisayarda. Tek kişi ya da küçük ekip için.', 'YÖNETİCİ İZNİ GEREKİR'),
  @('Sunucu', 'Gateway, motor ve modeller. Ağdaki bilgisayarlar bağlanır; açılışta kendiliğinden başlar, ekransız çalışabilir.', 'YÖNETİCİ İZNİ GEREKİR'),
  @('Geliştirici', 'Ajan ve derleme/analiz araçları; sunucuya bağlanır. Kullanıcı klasörüne kurulur.', 'YÖNETİCİ İZNİ GEREKMEZ')
)
for ($i = 0; $i -lt 3; $i++) {
  $x = 48 + $i * 294
  [void](Add-Box $s $x 122 276 200 $SURF $LINE)
  [void](Add-Label $s ('ROL {0}' -f ($i + 1)) ($x + 18) 138 100 $AC 10)
  [void](Add-Text $s $roles[$i][0] ($x + 18) 156 240 30 21 $TX $HF)
  [void](Add-Text $s $roles[$i][1] ($x + 18) 192 240 96 14 $TX2)
  [void](Add-Label $s $roles[$i][2] ($x + 18) 298 240 $TX3 9)
}
[void](Add-Label $s 'MODELLER İKİ YOLDAN GELİR' 48 340 400 $TX3 9)
$md = @(
  @('Model paketi (katman)', '`yonga-modeller-K1.5-…`: katalog ve GGUF dosyaları, SHA-256 ile doğrulanır. Sihirbaz donanıma göre katman önerir: K0 (8 GB) … K1.5 (20 GB) … K4 (96 GB).'),
  @('Hazır GGUF dosyaları', 'Paket gerekmez: kurulumda `--model-yolu E:\modeller` ya da sonradan `yonga-kurulum modeller-ekle`. Katalog dışı bir GGUF da bir role verilebilir.')
)
for ($i = 0; $i -lt 2; $i++) {
  $x = 48 + $i * 441
  [void](Add-Box $s $x 360 423 132 $SURF $LINE)
  [void](Add-Text $s $md[$i][0] ($x + 18) 372 390 22 15 $TX $BF -bold)
  [void](Add-Rich $s ($x + 18) 398 390 88 @(@{ t = $md[$i][1]; size = 13; color = $TX2 }))
}

# ================================= 14. Kurulum: teslim diski ve sihirbaz =================================
$s = New-Slide 'KURULUM' 'Teslim diskinden sihirbazla kurulum' 'kur.cmd çift tıklanınca sihirbaz açılır; sunucu rollerinde kendini yönetici olarak yeniden başlatır (Windows onayını siz verirsiniz). Aynı sorular bayraklarla da verilebilir: sessiz kurulum.'
[void](Add-Code $s 48 122 452 134 @(
    'TESLIM\',
    '  yonga-0.5.0-win32-x64\          kur.cmd, uygulama',
    '  yonga-motor-b13007-cuda12.4\    llama.cpp + CUDA',
    '  yonga-modeller-K1.5-…\          model seti',
    '  yonga-araclar-…\                clang, cmake, cppcheck',
    '  yonga-bagimliliklar-…\          VC++, NVIDIA sürücüsü') 11)
[void](Add-Text $s 'Her pakette MANIFEST.json (SHA-256) ve Ed25519 imzası var; kopyalarken bozulan ya da değiştirilen dosya reddedilir.' 48 266 452 60 13 $TX2)
[void](Add-Label $s 'SESSİZ KURULUM (YÖNETİCİ KOMUT İSTEMİ)' 48 346 452 $TX3 9)
[void](Add-Code $s 48 366 452 86 @(
    '.\kur.cmd --rol sunucu --katman K1.5 `',
    '  --parola-dosyasi D:\parola.txt `',
    '  --ag 192.168.1.0/24 --evet') 11)
$wz = @(
  @('Rol', 'Tek bilgisayar, sunucu ya da geliştirici'),
  @('Donanım', 'GPU, VRAM ve RAM gösterilir; katman önerilir'),
  @('Paketler ve hazır modeller', 'Motor ve model paketi; varsa GGUF klasörü'),
  @('Ağ', 'Bağlanabilecek ağlar, ör. 192.168.1.0/24'),
  @('Bağımlılıklar', 'VC++ ve NVIDIA sürücüsü denetlenir'),
  @('Yönetici parolası', 'Gizli giriş, iki kez'),
  @('Özet ve kurulum', 'Dosyalar doğrulanır, hizmet kurulur, modeller tanımlanır')
)
$ln = $s.Shapes.AddLine(541, 140, 541, 440); $ln.Line.ForeColor.RGB = (C '6F6A61'); $ln.Line.Weight = 1
for ($i = 0; $i -lt 7; $i++) {
  $y = 122 + $i * 53
  [void](Add-Num $s 532 $y 18 ($i + 1))
  [void](Add-Text $s $wz[$i][0] 564 ($y - 1) 348 20 14 $TX $BF -bold)
  [void](Add-Text $s $wz[$i][1] 564 ($y + 19) 348 30 13 $TX2)
}

# ================================= 15. Kurulumdan sonra =================================
$s = New-Slide 'KURULUMDAN SONRA' 'Geliştirici bilgisayarları ve bakım' 'İstemci kurulumu için teslim diskini bir ağ paylaşımına koymak yeterli. Güncellemede son üç sürüm diskte kalır; sorun olursa yonga-kurulum geri-al ile saniyeler içinde dönülür.'
[void](Add-Label $s 'GELİŞTİRİCİ BİLGİSAYARI' 48 122 423 $TX3 9)
[void](Add-Code $s 48 142 423 156 @(
    '# Paylaşımdan çift tıklayın ya da:',
    '.\kur.cmd --rol istemci `',
    '  --sunucu http://10.0.0.5:8780',
    '# Yeni bir komut isteminde:',
    'yonga --surum',
    'yonga araclar',
    'yonga ui') 11)
[void](Add-Rich $s 48 310 423 96 @(
    @{ t = 'Yönetici izni gerekmez. Araç paketi varsa birlikte kurulur.'; bullet = $true; after = 6; color = $TX2; size = 13 },
    @{ t = 'PATH ve Başlat menüsüne "Yonga" kısayolu eklenir.'; bullet = $true; after = 6; color = $TX2; size = 13 },
    @{ t = 'Yeni sürümü Gateway''den alır: `yonga guncelle`.'; bullet = $true; color = $TX2; size = 13 }))
[void](Add-Label $s 'SUNUCU BAKIMI' 489 122 423 $TX3 9)
[void](Add-Code $s 489 142 423 156 @(
    'yonga-kurulum durum',
    'yonga-kurulum donanim',
    '# Hazır GGUF ekle (önce --dene ile bak)',
    'yonga-kurulum modeller-ekle E:\modeller',
    '# Başka katman ya da yeni motor',
    'yonga-kurulum modeller-kur <model paketi>',
    'yonga-kurulum motor-kur <motor paketi>') 11)
[void](Add-Rich $s 489 310 423 96 @(
    @{ t = 'Son üç uygulama sürümü diskte; geri dönüş saniyeler sürer.'; bullet = $true; after = 6; color = $TX2; size = 13 },
    @{ t = 'Başarısız güncelleme eski sürüme ve veritabanına kendiliğinden döner.'; bullet = $true; after = 6; color = $TX2; size = 13 },
    @{ t = 'Veritabanı her gün yedeklenir.'; bullet = $true; color = $TX2; size = 13 }))
[void](Add-Box $s 48 420 864 70 $SURF $LINE)
[void](Add-Label $s 'BELGELER' 66 432 200 $AC 9)
[void](Add-Rich $s 66 450 830 34 @(@{ t = '`README.md` · `docs/KURULUM.md` · `docs/YONGA.md` (ajan) · `docs/DOKUMANLAR.md` · `docs/MODELLER.md` · `docs/MODEL-AYARI.md`'; size = 12.5; color = $TX2 }))

# ------------------------------------------------------------------------------------------------
$pres.SectionProperties.AddBeforeSlide(1, 'Giriş') | Out-Null
$pres.SectionProperties.AddBeforeSlide(4, 'Sohbet') | Out-Null
$pres.SectionProperties.AddBeforeSlide(6, 'Kodlama ajanı') | Out-Null
$pres.SectionProperties.AddBeforeSlide(10, 'Kaynaklar') | Out-Null
$pres.SectionProperties.AddBeforeSlide(12, 'Yönetim') | Out-Null
$pres.SectionProperties.AddBeforeSlide(13, 'Kurulum') | Out-Null

function Set-DocProp($name, $value) {
  $bf = [System.Reflection.BindingFlags]
  $item = [System.__ComObject].InvokeMember('Item', $bf::GetProperty, $null, $pres.BuiltInDocumentProperties, @($name))
  [void][System.__ComObject].InvokeMember('Value', $bf::SetProperty, $null, $item, @($value))
}
Set-DocProp 'Title' 'Yonga — tanıtım ve kurulum'
Set-DocProp 'Author' 'Yonga'

if ($pres.Slides.Count -ne $TOPLAM) { throw "Slayt sayısı $($pres.Slides.Count), beklenen $TOPLAM" }
if (Test-Path $CIKTI) { Remove-Item $CIKTI }
$pres.SaveAs($CIKTI, 24)  # ppSaveAsOpenXMLPresentation
if ($Resimler) {
  New-Item -ItemType Directory -Force $Resimler | Out-Null
  foreach ($sl in $pres.Slides) { $sl.Export((Join-Path $Resimler ('slayt-{0:00}.png' -f $sl.SlideIndex)), 'PNG', 1920, 1080) }
}
$pres.Close()
if (-not $calisiyordu) { $app.Quit() }
[System.Runtime.InteropServices.Marshal]::ReleaseComObject($app) | Out-Null
Write-Output "Yazıldı: $CIKTI"
