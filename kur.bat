@echo off
rem Yonga sunucu kurulumu ("server" dali): yalnizca sunucuyu kurar, internetsiz.
rem Butun bagimliliklar vendor\ klasorunde (Node, npm paketleri, VC++, llama.cpp motoru + CUDA, gorsel uretimi).
rem Bilgisayarda Node, npm, Visual Studio ya da internet gerekmez. Kucuk modeller (embedding, rerank) depoyla
rem gelir; buyuk model dosyalari (GGUF) depoda yoktur: internetli bir bilgisayarda modelleri-indir.bat ile
rem indirilir. Gelistirici bilgisayarlari "client" dalindan kurulur. Sunucu ve ajan ayni bilgisayardaysa
rem "main" ya da "modeller-elle" dalini kullanin.
rem
rem Kullanim (cift tiklayin ya da komut isteminde):
rem   kur.bat                                     sihirbaz sorar (klasor, modeller, ag, parola ...)
rem   kur.bat --model-yolu D:\modeller            GGUF dosyalarinin klasoru (depo\modeller\ her zaman eklenir)
rem   kur.bat --hizmet-yok                        yonetici izni olmadan, hizmetsiz (yonga-sunucu.cmd ile acilir)
rem   kur.bat --yalniz-paket                      yalnizca teslim paketlerini uret (dist\teslim\), kurma
rem   kur.bat --kontrol                           paketten once tip denetimi ve testleri de calistir
rem Diger secenekler kurulum sihirbazina gider: docs\KURULUM.md bolum 3.
rem Adim adim: docs\kilavuz\SUNUCU-ISTEMCI-DALLARI.md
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
set "PATH=%V%\node;%PATH%"
"%V%\node\node.exe" "%~dp0scripts\kur.ts" %*
set "KOD=%ERRORLEVEL%"

:son
if defined CIFT_TIK (
  echo.
  pause
)
exit /b %KOD%
