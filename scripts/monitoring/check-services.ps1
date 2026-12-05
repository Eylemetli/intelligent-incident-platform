$services = @(
    @{ Name = "auth-service"; Port = 3001 },
    @{ Name = "order-service"; Port = 3002 },
    @{ Name = "payment-service"; Port = 3003 },
    @{ Name = "incident-service"; Port = 3004 }
)

foreach ($service in $services) {

    $url = "http://localhost:$($service.Port)/metrics"

    try {
        # Metrik endpoint'inin erisilebilirligini kontrol et.
        $response = Invoke-WebRequest `
            -Uri $url `
            -UseBasicParsing `
            -TimeoutSec 5 `
            -ErrorAction Stop

        Write-Host "$($service.Name) -> UP (200)" `
            -ForegroundColor Green
    }
    catch {
        # Metrik endpoint'ine erisilemediginde hata bildir.
        Write-Host "$($service.Name) -> DOWN" `
            -ForegroundColor Red

        Write-Host "Severity: CRITICAL" `
            -ForegroundColor Red
    }
}