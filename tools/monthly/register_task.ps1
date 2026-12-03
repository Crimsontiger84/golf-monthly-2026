# 월호 주간 제작을 작업 스케줄러에 등록 (매주 일요일 23:00, 놓치면 켜질 때 실행, 최대 10시간)
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Py = Join-Path (Split-Path -Parent (Split-Path -Parent $Root)) ".venv\Scripts\python.exe"
$Action = New-ScheduledTaskAction -Execute $Py -Argument "tools\monthly\weekly.py" -WorkingDirectory $Root
$Trigger = New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 11:00pm
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 10) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "Fairway2026_Monthly_Weekly" -Action $Action -Trigger $Trigger -Settings $Settings -Description "Fairway 2026 weekly monthly-issue build (tools/monthly/weekly.py)" -Force | Select-Object TaskName, State
