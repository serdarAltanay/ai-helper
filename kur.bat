@echo off
rem Yonga istemci kurulumu ("client" dali): yalnizca gelistirici bilgisayarini kurar, internetsiz.
rem Butun bagimliliklar vendor\ klasorunde (Node, npm paketleri, VC++, clang/cmake/ninja/cppcheck/python/qemu).
rem Bilgisayarda Node, npm, Visual Studio, internet ya da yonetici hakki gerekmez. Motor ve modeller bu dalda
rem yoktur: sunucuda calisirlar ("server" dali). Sunucu ve ajan ayni bilgisayardaysa "main" dalini kullanin.
rem
rem Kullanim (cift tiklayin ya da komut isteminde):
rem   kur.bat                                     sihirbaz sunucu adresini sorar
rem   kur.bat --sunucu http://10.0.0.5:8780       sunucu adresiyle
rem   kur.bat --yalniz-paket                      kurma; paketleri uret (dist\teslim\), baska bilgisayarlara gotur
rem   kur.bat --kontrol                           paketten once tip denetimi ve testleri de calistir
rem Diger secenekler (--hedef, --path-yok, --kisayol-yok, --acilis-yok, --evet): docs\KURULUM.md bolum 4.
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
