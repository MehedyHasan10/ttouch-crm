# Start, stop or check the project's local PostgreSQL database (.local-db, port 5434).
# Usage (from the project root):  .\scripts\local-db.ps1 start | stop | status
param([ValidateSet('start', 'stop', 'status')][string]$Action = 'start')

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$data = Join-Path $root '.local-db\data'
$log = Join-Path $root '.local-db\postgres.log'
$port = 5434

$pgCtl = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\pg_ctl.exe' -ErrorAction SilentlyContinue |
  Sort-Object { [int]$_.Directory.Parent.Name } -Descending | Select-Object -First 1
if (-not $pgCtl) { throw 'pg_ctl.exe not found. Install PostgreSQL or add its bin folder to PATH.' }
if (-not (Test-Path $data)) { throw "No database found at $data" }

switch ($Action) {
  'start' {
    & $pgCtl.FullName status -D $data *> $null
    if ($LASTEXITCODE -eq 0) { Write-Host "Local CRM database is already running on port $port."; break }
    # Start detached (own hidden window) so this script returns instead of staying attached to PostgreSQL.
    Start-Process -FilePath $pgCtl.FullName -WindowStyle Hidden -ArgumentList @(
      'start', '-D', "`"$data`"", '-l', "`"$log`"", '-o', "`"-p $port -c listen_addresses=127.0.0.1`""
    )
    for ($i = 0; $i -lt 30; $i++) {
      Start-Sleep -Seconds 1
      & $pgCtl.FullName status -D $data *> $null
      if ($LASTEXITCODE -eq 0) { Write-Host "Local CRM database started on port $port."; break }
    }
    if ($LASTEXITCODE -ne 0) { throw "The database did not start. See $log" }
  }
  'stop' { & $pgCtl.FullName stop -D $data -m fast }
  'status' { & $pgCtl.FullName status -D $data }
}
