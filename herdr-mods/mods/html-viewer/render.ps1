# Draws an HTML file with the installed Edge or Chrome, headless, and saves the
# whole page as PNG strips. Prints { title, width, height, cut, strips: [{ name, height }] }.
# Runs on Windows PowerShell 5.1. Keep this file ASCII: 5.1 reads it in the ANSI code page.
param(
    [Parameter(Mandatory)][string]$Page,
    [Parameter(Mandatory)][string]$OutDir,
    [Parameter(Mandatory)][string]$Stamp,
    [int]$Width = 900,
    [double]$Scale = 1.5
)
$ErrorActionPreference = "Stop"
$ProgressPreference = "SilentlyContinue"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$MaxHeight = 16000
$StripHeight = 1000
$deadline = [DateTime]::UtcNow.AddSeconds(45)

function Get-Remaining {
    $ms = [int]($deadline - [DateTime]::UtcNow).TotalMilliseconds
    if ($ms -le 0) { throw "The page took too long to draw." }
    $ms
}

$browser = @(
    "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
    "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe"
    "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
    "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
    "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe"
) | Where-Object { Test-Path -LiteralPath $_ } | Select-Object -First 1
if (-not $browser) { throw "Microsoft Edge or Google Chrome is needed to draw pages." }
$uri = ([Uri](Get-Item -LiteralPath $Page).FullName).AbsoluteUri

[void][IO.Directory]::CreateDirectory($OutDir)
Get-ChildItem -LiteralPath $OutDir -File | Where-Object LastWriteTimeUtc -lt ([DateTime]::UtcNow.AddDays(-1)) | Remove-Item -ErrorAction SilentlyContinue

# A profile of its own, so nothing of the person's browser is read or changed.
$userData = Join-Path ([IO.Path]::GetTempPath()) "herdr-html-$([Guid]::NewGuid().ToString('N'))"
$options = @(
    "--headless=new", "--remote-debugging-port=0", "--user-data-dir=`"$userData`"", "--no-first-run", "--no-default-browser-check",
    "--disable-extensions", "--disable-sync", "--disable-background-networking", "--disable-component-update", "--hide-scrollbars", "--mute-audio"
)
# Nothing resolves, so the page can't reach the network.
$options += '--host-resolver-rules="MAP * ~NOTFOUND"'
$options += "about:blank"
$process = $null
$socket = $null
$script:sequence = 0

function Receive-Message {
    $buffer = [ArraySegment[byte]]::new([byte[]]::new(262144))
    $stream = [IO.MemoryStream]::new()
    do {
        $task = $socket.ReceiveAsync($buffer, [Threading.CancellationToken]::None)
        if (-not $task.Wait((Get-Remaining))) { throw "The page took too long to draw." }
        $stream.Write($buffer.Array, 0, $task.Result.Count)
        if ($task.Result.MessageType -eq "Close") { throw "The browser closed." }
    } until ($task.Result.EndOfMessage)
    [Text.Encoding]::UTF8.GetString($stream.ToArray())
}

$script:loaded = $false
$script:settled = $false
function Invoke-Browser($method, $params = @{}) {
    $script:sequence++
    $id = $script:sequence
    $bytes = [Text.Encoding]::UTF8.GetBytes((ConvertTo-Json -Compress -Depth 8 @{ id = $id; method = $method; params = $params }))
    [void]$socket.SendAsync([ArraySegment[byte]]::new($bytes), "Text", $true, [Threading.CancellationToken]::None).Wait((Get-Remaining))
    while ($true) {
        $text = Receive-Message
        if ($text.Contains('"Page.loadEventFired"')) { $script:loaded = $true }
        if ($text.Contains('"Emulation.virtualTimeBudgetExpired"')) { $script:settled = $true }
        if ($text -notmatch "^\{`"id`":$id\b") { continue }
        if ($text -match '^\{"id":\d+,"error"') { throw "${method}: $text" }
        return $text
    }
}

try {
    $process = Start-Process -FilePath $browser -ArgumentList $options -PassThru -WindowStyle Hidden
    $portFile = Join-Path $userData "DevToolsActivePort"
    $port = $null
    while (-not $port) {
        [void](Get-Remaining)
        Start-Sleep -Milliseconds 10
        try { $port = [IO.File]::ReadAllLines($portFile)[0] } catch { }
    }
    [Net.WebRequest]::DefaultWebProxy = $null
    $web = [Net.WebClient]::new()
    $web.Encoding = [Text.Encoding]::UTF8
    $target = $null
    while (-not $target) {
        [void](Get-Remaining)
        $target = $web.DownloadString("http://127.0.0.1:$port/json/list") | ConvertFrom-Json | ForEach-Object { $_ } | Where-Object type -eq "page" | Select-Object -First 1
        if (-not $target) { Start-Sleep -Milliseconds 10 }
    }
    $socket = [Net.WebSockets.ClientWebSocket]::new()
    [void]$socket.ConnectAsync([Uri]$target.webSocketDebuggerUrl, [Threading.CancellationToken]::None).Wait((Get-Remaining))

    [void](Invoke-Browser "Page.enable")
    [void](Invoke-Browser "Emulation.setDeviceMetricsOverride" @{ width = $Width; height = 900; deviceScaleFactor = $Scale; mobile = $false })
    $script:loaded = $false
    [void](Invoke-Browser "Page.navigate" @{ url = $uri })
    # A page that never finishes loading is drawn as far as it got.
    $patience = [DateTime]::UtcNow.AddSeconds(15)
    while (-not $script:loaded -and [DateTime]::UtcNow -lt $patience) {
        [void](Invoke-Browser "Runtime.evaluate" @{ expression = "1" })
        Start-Sleep -Milliseconds 10
    }
    # Charts and the like draw after the load event, often animated. The page's
    # clock is run ahead, so that is over in a moment.
    [void](Invoke-Browser "Emulation.setVirtualTimePolicy" @{ policy = "pauseIfNetworkFetchesPending"; budget = 2000 })
    $patience = [DateTime]::UtcNow.AddSeconds(3)
    while (-not $script:settled -and [DateTime]::UtcNow -lt $patience) {
        [void](Invoke-Browser "Runtime.evaluate" @{ expression = "1" })
        Start-Sleep -Milliseconds 10
    }

    $size = ((Invoke-Browser "Page.getLayoutMetrics") | ConvertFrom-Json).result.cssContentSize
    $title = ((Invoke-Browser "Runtime.evaluate" @{ expression = "document.title" }) | ConvertFrom-Json).result.result.value
    $full = [int][Math]::Ceiling($size.height)
    $height = [Math]::Max(1, [Math]::Min($full, $MaxHeight))
    $strips = @()
    for ($y = 0; $y -lt $height; $y += $StripHeight) {
        $h = [Math]::Min($StripHeight, $height - $y)
        $shot = Invoke-Browser "Page.captureScreenshot" @{
            format = "png"; captureBeyondViewport = $true
            clip = @{ x = 0; y = $y; width = $Width; height = $h; scale = 1 }
        }
        $from = $shot.IndexOf('"data":"') + 8
        $name = "$Stamp-$($strips.Count).png"
        [IO.File]::WriteAllBytes((Join-Path $OutDir $name), [Convert]::FromBase64String($shot.Substring($from, $shot.IndexOf('"', $from) - $from)))
        $strips += @{ name = $name; height = $h }
    }
    ConvertTo-Json -Compress -Depth 4 @{ title = "$title"; width = $Width; height = $height; cut = ($full -gt $height); strips = @($strips) }
} catch {
    [Console]::Error.WriteLine($_.Exception.Message)
    exit 1
} finally {
    if ($socket) { $socket.Dispose() }
    # Nothing in the throwaway profile is worth a clean shutdown; its helper
    # processes end with it.
    if ($process) { try { $process.Kill() } catch { }; [void]$process.WaitForExit(3000) }
    for ($i = 0; $i -lt 40 -and (Test-Path -LiteralPath $userData); $i++) {
        Remove-Item -LiteralPath $userData -Recurse -Force -ErrorAction SilentlyContinue
        if (Test-Path -LiteralPath $userData) { Start-Sleep -Milliseconds 25 }
    }
}
