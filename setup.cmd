@echo off
setlocal

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo Node.js bulunamadi, otomatik kurulum deneniyor...
  where winget >nul 2>nul
  if %errorlevel% neq 0 (
    echo winget bulunamadi. Node.js'i https://nodejs.org adresinden manuel kurup bu scripti tekrar calistir.
    exit /b 1
  )
  winget install --id OpenJS.NodeJS.LTS -e --accept-source-agreements --accept-package-agreements
  if %errorlevel% neq 0 (
    echo Node.js kurulumu basarisiz oldu. Manuel kurulum: https://nodejs.org
    exit /b 1
  )
  echo Node.js kuruldu. Bu pencereyi kapatip yeni bir terminal ac ve setup.cmd'yi tekrar calistir.
  exit /b 0
)

echo Node.js bulundu: 
node -v

call npm install
if %errorlevel% neq 0 (
  echo npm install basarisiz oldu.
  exit /b 1
)

echo.
echo Kurulum tamamlandi. Eklentiyi Extension Development Host'ta baslatmak icin:
echo   npm run start
endlocal
