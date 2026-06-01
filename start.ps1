$ErrorActionPreference = "Stop"

$bundledNode = "C:\Users\10257\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
if (Test-Path $bundledNode) {
  $node = $bundledNode
} else {
  $node = "node"
}

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$backend = Join-Path $root "backend\server.mjs"
$frontend = Join-Path $root "frontend\server.mjs"

Write-Host "Starting backend on http://localhost:4000"
Start-Process -FilePath $node -ArgumentList "`"$backend`"" -WorkingDirectory $root -WindowStyle Hidden

Start-Sleep -Milliseconds 500

Write-Host "Starting frontend on http://localhost:5173"
Start-Process -FilePath $node -ArgumentList "`"$frontend`"" -WorkingDirectory $root -WindowStyle Hidden

Write-Host ""
Write-Host "Asset dashboard is ready:"
Write-Host "  Frontend: http://localhost:5173"
Write-Host "  Backend:  http://localhost:4000/api/health"
