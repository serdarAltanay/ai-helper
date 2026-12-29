@echo off
rem Uretildi: scripts\vendor-hazirla.ts. Buyuk dosyalari vendor\parcalar\ altindaki parcalardan birlestirir.
rem Boyutu dogru olan dosya atlanir. Butunluk denetimini (SHA-256) sonra kur.ts yapar.
setlocal
set "V=%~dp0.."
for %%A in ("%V%\araclar\llvm\bin\clang++.exe") do if not "%%~zA"=="101889600" copy /b /y "%V%\parcalar\araclar\llvm\bin\clang++.exe.001"+"%V%\parcalar\araclar\llvm\bin\clang++.exe.002"+"%V%\parcalar\araclar\llvm\bin\clang++.exe.003" "%V%\araclar\llvm\bin\clang++.exe" >nul
for %%A in ("%V%\araclar\llvm\bin\clang++.exe") do if not "%%~zA"=="101889600" echo HATA: araclar\llvm\bin\clang++.exe birlestirilemedi.& exit /b 1
for %%A in ("%V%\araclar\llvm\bin\clang-tidy.exe") do if not "%%~zA"=="55645240" copy /b /y "%V%\parcalar\araclar\llvm\bin\clang-tidy.exe.001"+"%V%\parcalar\araclar\llvm\bin\clang-tidy.exe.002" "%V%\araclar\llvm\bin\clang-tidy.exe" >nul
for %%A in ("%V%\araclar\llvm\bin\clang-tidy.exe") do if not "%%~zA"=="55645240" echo HATA: araclar\llvm\bin\clang-tidy.exe birlestirilemedi.& exit /b 1
for %%A in ("%V%\araclar\llvm\bin\clang.exe") do if not "%%~zA"=="101889600" copy /b /y "%V%\parcalar\araclar\llvm\bin\clang.exe.001"+"%V%\parcalar\araclar\llvm\bin\clang.exe.002"+"%V%\parcalar\araclar\llvm\bin\clang.exe.003" "%V%\araclar\llvm\bin\clang.exe" >nul
for %%A in ("%V%\araclar\llvm\bin\clang.exe") do if not "%%~zA"=="101889600" echo HATA: araclar\llvm\bin\clang.exe birlestirilemedi.& exit /b 1
for %%A in ("%V%\araclar\llvm\bin\clangd.exe") do if not "%%~zA"=="92876384" copy /b /y "%V%\parcalar\araclar\llvm\bin\clangd.exe.001"+"%V%\parcalar\araclar\llvm\bin\clangd.exe.002" "%V%\araclar\llvm\bin\clangd.exe" >nul
for %%A in ("%V%\araclar\llvm\bin\clangd.exe") do if not "%%~zA"=="92876384" echo HATA: araclar\llvm\bin\clangd.exe birlestirilemedi.& exit /b 1
for %%A in ("%V%\araclar\llvm\bin\ld.lld.exe") do if not "%%~zA"=="67520056" copy /b /y "%V%\parcalar\araclar\llvm\bin\ld.lld.exe.001"+"%V%\parcalar\araclar\llvm\bin\ld.lld.exe.002" "%V%\araclar\llvm\bin\ld.lld.exe" >nul
for %%A in ("%V%\araclar\llvm\bin\ld.lld.exe") do if not "%%~zA"=="67520056" echo HATA: araclar\llvm\bin\ld.lld.exe birlestirilemedi.& exit /b 1
for %%A in ("%V%\araclar\llvm\bin\lld-link.exe") do if not "%%~zA"=="67520056" copy /b /y "%V%\parcalar\araclar\llvm\bin\lld-link.exe.001"+"%V%\parcalar\araclar\llvm\bin\lld-link.exe.002" "%V%\araclar\llvm\bin\lld-link.exe" >nul
for %%A in ("%V%\araclar\llvm\bin\lld-link.exe") do if not "%%~zA"=="67520056" echo HATA: araclar\llvm\bin\lld-link.exe birlestirilemedi.& exit /b 1
for %%A in ("%V%\araclar\llvm\bin\lld.exe") do if not "%%~zA"=="67520056" copy /b /y "%V%\parcalar\araclar\llvm\bin\lld.exe.001"+"%V%\parcalar\araclar\llvm\bin\lld.exe.002" "%V%\araclar\llvm\bin\lld.exe" >nul
for %%A in ("%V%\araclar\llvm\bin\lld.exe") do if not "%%~zA"=="67520056" echo HATA: araclar\llvm\bin\lld.exe birlestirilemedi.& exit /b 1
for %%A in ("%V%\node\node.exe") do if not "%%~zA"=="89894400" copy /b /y "%V%\parcalar\node\node.exe.001"+"%V%\parcalar\node\node.exe.002" "%V%\node\node.exe" >nul
for %%A in ("%V%\node\node.exe") do if not "%%~zA"=="89894400" echo HATA: node\node.exe birlestirilemedi.& exit /b 1
for %%A in ("%V%\npm.tar") do if not "%%~zA"=="61691392" copy /b /y "%V%\parcalar\npm.tar.001"+"%V%\parcalar\npm.tar.002" "%V%\npm.tar" >nul
for %%A in ("%V%\npm.tar") do if not "%%~zA"=="61691392" echo HATA: npm.tar birlestirilemedi.& exit /b 1
exit /b 0
