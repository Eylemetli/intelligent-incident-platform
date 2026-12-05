$services = @{
    3001 = "auth-service"
    3002 = "order-service"
    3003 = "payment-service"
    3004 = "incident-service"
}

$paths = @(
    "health/live",
    "health/ready",
    "health",
    "metrics"
)

foreach ($port in 3001..3004) {

    Write-Host "`n--- $($services[$port]) ---" `
        -ForegroundColor Cyan

    foreach ($path in $paths) {

        $url = "http://localhost:$port/$path"

        try {
            $response = Invoke-WebRequest `
                -Uri $url `
                -UseBasicParsing `
                -TimeoutSec 5 `
                -ErrorAction Stop

            Write-Host "$path -> $($response.StatusCode)" `
                -ForegroundColor Green
        }
        catch {
            # HTTP hata kodunu baglanti hatasindan ayir.
            if ($null -ne $_.Exception.Response) {
                $statusCode = [int]$_.Exception.Response.StatusCode

                Write-Host "$path -> $statusCode" `
                    -ForegroundColor Red
            }
            else {
                Write-Host "$path -> UNREACHABLE" `
                    -ForegroundColor Red
            }
        }
    }
}