@echo off
rem Yonga modellerini internetten indirir. Internet yalnizca bu adimda gerekir; kur.bat internetsiz kurar.
rem Secilen donanim katmaninin model dosyalari katalogdaki sabit Hugging Face surumlerinden indirilir,
rem boyut ve SHA-256 ile dogrulanir. Yarim kalan indirme, yeniden calistirinca kaldigi yerden surer.
rem Kucuk modeller (embedding, rerank) depoyla gelir: modeller\parcalar\ icinden birlestirilir, indirilmez.
rem
rem Kullanim (cift tiklayin ya da komut isteminde):
rem   modelleri-indir.bat                          katmani sorar, deponun modeller\ klasorune indirir
rem   modelleri-indir.bat --katman K1.5            hedef bilgisayarin katmani (K0, K1, K1.5, K2, K3, K4)
rem   modelleri-indir.bat --hedef E:\modeller      baska bir klasore (ornegin tasinabilir disk)
rem   modelleri-indir.bat --gorsel-yok             metinden gorsel uretimi modelini (6.7 GB) alma
rem   modelleri-indir.bat --atla qwen3.6-35b-a3b-q4km   bu modeli indirme (kimlik: model klasorunun adi;
rem                                                birden cok ise virgulle ayirin)
rem   modelleri-indir.bat --dene                   yalnizca listele, indirme
rem   modelleri-indir.bat --dogrula                yerinde duran dosyalarin SHA-256 ozetini de denetle
rem   modelleri-indir.bat --evet                   soru sorma
rem Vekil sunucu (proxy) gerekiyorsa once: set HTTPS_PROXY=http://vekil-adresi:port
rem Sonra: kur.bat (deponun modeller\ klasorundeki modelleri kendiliginden kullanir).
rem Ayrinti: docs\kilavuz\KURULUM-KILAVUZU.md bolum 4.
setlocal
chcp 65001 >nul
set "V=%~dp0vendor"
set "CIFT_TIK="
echo %cmdcmdline% | "%SystemRoot%\System32\find.exe" /i "%~f0" >nul && set "CIFT_TIK=1"

if not exist "%V%\parcalar\birlestir.cmd" (
  echo HATA: vendor klasoru eksik. Depoyu yeniden klonlayin.
  set "KOD=1"
  goto son
)
echo Buyuk dosyalar parcalardan birlestiriliyor (ilk calistirmada bir-iki dakika surer)...
call "%V%\parcalar\birlestir.cmd"
if errorlevel 1 (
  echo HATA: parcalar birlestirilemedi. Diskte yer oldugundan emin olun, sonra yeniden deneyin.
  set "KOD=1"
  goto son
)
"%V%\node\node.exe" --use-env-proxy "%~dp0scripts\modelleri-indir.ts" %*
set "KOD=%ERRORLEVEL%"

:son
if defined CIFT_TIK (
  echo.
  pause
)
exit /b %KOD%
