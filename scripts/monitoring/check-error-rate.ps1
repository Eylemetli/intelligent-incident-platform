param(
    [int]$Port = 3003,
    [double]$Threshold = 5,
    [int]$MinimumRequests = 20
)

$metrics = (Invoke-WebRequest `
    -Uri "http://localhost:$Port/metrics" `
    -UseBasicParsing `
    -TimeoutSec 5 `
    -ErrorAction Stop).Content

$totalRequests = 0
$serverErrors = 0
$clientErrors = 0

# HTTP Counter metriklerini al.
$metricMatches = [regex]::Matches(
    $metrics,
    '(?m)^http_requests_total\{([^}]*)\}\s+([0-9.eE+-]+)'
)

foreach ($match in $metricMatches) {

    $labels = $match.Groups[1].Value

    $count = [double]::Parse(
        $match.Groups[2].Value,
        [System.Globalization.CultureInfo]::InvariantCulture
    )

    $totalRequests += $count

    if ($labels -match 'status_code="5\d{2}"') {
        $serverErrors += $count
    }
    elseif ($labels -match 'status_code="4\d{2}"') {
        $clientErrors += $count
    }
}

# Yetersiz trafik durumunda alarm uretme.
if ($totalRequests -lt $MinimumRequests) {
    Write-Host "INSUFFICIENT REQUEST DATA" -ForegroundColor Yellow
    Write-Host "Total Requests: $totalRequests"
    return
}

$errorRate = ($serverErrors / $totalRequests) * 100

Write-Host "`n--- HTTP ERROR RATE ---"
Write-Host "Total Requests: $totalRequests"
Write-Host "Client Errors (4xx): $clientErrors"
Write-Host "Server Errors (5xx): $serverErrors"
Write-Host "Error Rate: $([math]::Round($errorRate, 2))%"
Write-Host "Threshold: $Threshold%"

if ($errorRate -gt $Threshold) {
    Write-Host "HIGH ERROR RATE" -ForegroundColor Red
    Write-Host "Severity: HIGH" -ForegroundColor Red
}
else {
    Write-Host "NORMAL ERROR RATE" -ForegroundColor Green
}