# Finds the agents' own session records on this PC. Prints one record per line, tab-separated:
#   F agent mtime size path   a session file (every one, newest first)
#   H text                    a line of the file above that names it (only for files changed after -Since)
#   I line                    Codex's title index
#   O json                    OpenCode's sessions
# With -Read or -OpenCode: the lines of one conversation instead (M line / O json).
# Records can be large and are often being written: read with sharing, and only what is needed.
param([long]$Since = 0, [string]$Agent, [string]$Read, [string]$OpenCode)
$ErrorActionPreference = "Stop"
[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false)
$out = [IO.StreamWriter]::new([Console]::OpenStandardOutput(), [Text.UTF8Encoding]::new($false), 65536)
$out.NewLine = "`n"
$MAX_FILES = 1000

function Open-Shared([string]$path) {
    [IO.FileStream]::new($path, "Open", "Read", [IO.FileShare]"ReadWrite, Delete", 65536)
}
# The start holds the text, the end holds folder and origin: enough of a long line.
function Short([string]$line) {
    if ($line.Length -le 6000) { $line } else { $line.Substring(0, 4000) + " ... " + $line.Substring($line.Length - 2000) }
}
function Tail([string]$path, [string]$pattern) {
    $file = Open-Shared $path
    try {
        if ($file.Length -gt 65536) { [void]$file.Seek(-65536, "End") }
        $found = $null
        foreach ($line in [IO.StreamReader]::new($file).ReadToEnd().Split("`n")) { if ($line -cmatch $pattern) { $found = $line } }
        $found
    } finally { $file.Dispose() }
}
function Test-Prompt([string]$agent, [string]$line) {
    if ($agent -eq "claude") {
        return $line.Contains('"type":"user"') -and -not $line.Contains('"isMeta":true') -and -not $line.Contains('"type":"tool_result"') -and
            $line -cnotmatch '"(content|text)":"(\\n|\s)*<[a-zA-Z]'
    }
    if (-not $line.Contains('"role":"user"') -or -not $line.Contains('"type":"message"')) { return $false }
    $agent -eq "pi" -or $line -cnotmatch '"text":"(\\n|\s)*(<[a-zA-Z]|# AGENTS\.md)'
}
function Find-OpenCode { Get-Command opencode -ErrorAction SilentlyContinue | Select-Object -First 1 }
function Query([string]$sql) {
    $json = (& (Find-OpenCode).Source db $sql --format json 2>$null) -join ""
    if ($LASTEXITCODE -eq 0 -and $json.StartsWith("[")) { $out.WriteLine("O`t" + $json) } else { $out.WriteLine("E`topencode") }
}

try {
    if ($OpenCode) {
        if ($OpenCode -cnotmatch '^[\w-]+$') { throw "Not a session id: $OpenCode" }
        Query ("SELECT * FROM (SELECT json_extract(m.data,'`$.role') AS role, substr(json_extract(p.data,'`$.text'),1,20000) AS text, p.time_created AS time, p.id AS id " +
            "FROM part p JOIN message m ON m.id = p.message_id WHERE p.session_id = '$OpenCode' AND json_extract(p.data,'`$.type') = 'text' " +
            "ORDER BY p.time_created DESC, p.id DESC LIMIT 200) ORDER BY time, id")
        return
    }
    if ($Read) {
        # The last messages that carry text, within what a mod may receive.
        $keep = [Collections.Generic.Queue[string]]::new(); $size = 0; $dropped = 0
        $reader = [IO.StreamReader]::new((Open-Shared $Read))
        try {
            while ($null -ne ($line = $reader.ReadLine())) {
                $message = if ($Agent -eq "claude") {
                    ($line.Contains('"type":"assistant"') -and $line.Contains('"type":"text"')) -or
                    ($line.Contains('"type":"user"') -and -not $line.Contains('"type":"tool_result"') -and -not $line.Contains('"isMeta":true'))
                } else {
                    $line.Contains('"type":"message"') -and ($line.Contains('"role":"user"') -or $line.Contains('"role":"assistant"'))
                }
                if (-not $message) { continue }
                if ($line.Length -gt 400000) { $dropped++; continue }  # pasted images
                $keep.Enqueue($line); $size += $line.Length
                while ($size -gt 1500000 -or $keep.Count -gt 400) { $size -= $keep.Dequeue().Length; $dropped++ }
            }
        } finally { $reader.Dispose() }
        foreach ($line in $keep) { $out.WriteLine("M`t" + $line) }
        $out.WriteLine("D`t$dropped")
        return
    }

    $claude = if ($env:CLAUDE_CONFIG_DIR) { $env:CLAUDE_CONFIG_DIR } else { Join-Path $HOME ".claude" }
    $codex = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME ".codex" }
    $piHome = if ($env:PI_CODING_AGENT_DIR) { $env:PI_CODING_AGENT_DIR } else { Join-Path $HOME ".pi\agent" }
    $pi = if ($env:PI_CODING_AGENT_SESSION_DIR) { $env:PI_CODING_AGENT_SESSION_DIR } else { Join-Path $piHome "sessions" }
    $files = @(
        # Deeper files are a session's sub-agents.
        Get-ChildItem -Path (Join-Path $claude "projects\*\*.jsonl") -File -ErrorAction SilentlyContinue | Add-Member -PassThru NoteProperty Agent claude
        Get-ChildItem -LiteralPath (Join-Path $codex "sessions") -Recurse -Filter *.jsonl -File -ErrorAction SilentlyContinue | Add-Member -PassThru NoteProperty Agent codex
        Get-ChildItem -LiteralPath $pi -Recurse -Filter *.jsonl -File -ErrorAction SilentlyContinue | Add-Member -PassThru NoteProperty Agent pi
    ) | Sort-Object LastWriteTimeUtc -Descending | Select-Object -First $MAX_FILES
    foreach ($f in $files) {
        $time = [DateTimeOffset]::new($f.LastWriteTimeUtc).ToUnixTimeMilliseconds()
        $out.WriteLine(("F", $f.Agent, $time, $f.Length, $f.FullName) -join "`t")
        if ($time -lt $Since) { continue }
        try {
            $reader = [IO.StreamReader]::new((Open-Shared $f.FullName)); $read = 0; $first = $true; $folder = $f.Agent -ne "claude"
            try {
                while ($read -lt 1000000 -and $null -ne ($line = $reader.ReadLine())) {
                    $read += $line.Length
                    $prompt = Test-Prompt $f.Agent $line
                    $names = -not $folder -and $line.Contains('"cwd":"')  # the prompt may come too late
                    if ($names) { $folder = $true }
                    if ($first -or $prompt -or $names) { $out.WriteLine("H`t" + (Short $line)) }
                    $first = $false
                    if ($prompt) { break }
                }
            } finally { $reader.Dispose() }
            $title = switch ($f.Agent) { claude { '^\{"type":"(ai|custom)-title"' } pi { '"type":"session_info"' } }
            if ($title) { $line = Tail $f.FullName $title; if ($line) { $out.WriteLine("H`t" + (Short $line)) } }
        } catch { }  # gone or locked: listed again next time
    }
    $index = Join-Path $codex "session_index.jsonl"
    if (Test-Path -LiteralPath $index) {
        $reader = [IO.StreamReader]::new((Open-Shared $index))
        try { while ($null -ne ($line = $reader.ReadLine())) { $out.WriteLine("I`t" + (Short $line)) } } finally { $reader.Dispose() }
    }
    if (Find-OpenCode) {
        Query "SELECT id, title, directory, time_updated AS time FROM session WHERE parent_id IS NULL AND time_archived IS NULL ORDER BY time_updated DESC LIMIT 500"
    }
} finally { $out.Flush() }
