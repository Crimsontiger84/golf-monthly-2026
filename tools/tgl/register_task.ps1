# TGL·WTGL 일일 갱신을 이 PC 작업 스케줄러에 등록 (시즌 중 매일 07:00 / 비시즌 일요일 22:00, 현재 사용자, 놓치면 즉시 실행)
$Root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Py = Join-Path (Split-Path -Parent (Split-Path -Parent $Root)) ".venv\Scripts\python.exe"
$Action = New-ScheduledTaskAction -Execute $Py -Argument "tools\tgl\daily.py" -WorkingDirectory $Root
$Trigger = @((New-ScheduledTaskTrigger -Daily -At 7:00am), (New-ScheduledTaskTrigger -Weekly -DaysOfWeek Sunday -At 10:00pm))
$Settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -ExecutionTimeLimit (New-TimeSpan -Hours 2) -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName "Fairway2026_TGL_Daily" -Action $Action -Trigger $Trigger -Settings $Settings -Description "Fairway 2026 TGL/WTGL daily update (tools/tgl/daily.py)" -Force | Select-Object TaskName, State
