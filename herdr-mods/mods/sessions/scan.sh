#!/bin/sh
# scan.ps1 for Linux; the same arguments by position and the same output.
#   scan.sh list <since-ms> | read <agent> <file> | opencode <id>
LC_ALL=C; export LC_ALL
tab=$(printf '\t')
query() {
  json=$(opencode db "$1" --format json 2>/dev/null | tr -d '\n')
  case $json in "["*) printf 'O\t%s\n' "$json" ;; *) printf 'E\topencode\n' ;; esac
}
short='{ sub(/\r$/, ""); if (length($0) > 6000) $0 = substr($0, 1, 4000) " ... " substr($0, length($0) - 1999); print "H\t" $0 }'

case $1 in
opencode)
  case $2 in ''|*[!A-Za-z0-9_-]*) echo "Not a session id" >&2; exit 1 ;; esac
  query "SELECT * FROM (SELECT json_extract(m.data,'\$.role') AS role, substr(json_extract(p.data,'\$.text'),1,20000) AS text, p.time_created AS time, p.id AS id FROM part p JOIN message m ON m.id = p.message_id WHERE p.session_id = '$2' AND json_extract(p.data,'\$.type') = 'text' ORDER BY p.time_created DESC, p.id DESC LIMIT 200) ORDER BY time, id"
  ;;
read)
  awk -v agent="$2" '
    function has(s) { return index($0, s) > 0 }
    agent == "claude" && !((has("\"type\":\"assistant\"") && has("\"type\":\"text\"")) || (has("\"type\":\"user\"") && !has("\"type\":\"tool_result\"") && !has("\"isMeta\":true"))) { next }
    agent != "claude" && !(has("\"type\":\"message\"") && (has("\"role\":\"user\"") || has("\"role\":\"assistant\""))) { next }
    length($0) > 400000 { dropped++; next }
    { keep[++last] = $0; size += length($0)
      while (size > 1500000 || last - first > 400) { size -= length(keep[++first]); delete keep[first]; dropped++ } }
    END { for (i = first + 1; i <= last; i++) print "M\t" keep[i]; print "D\t" dropped + 0 }' "$3"
  ;;
list)
  claude=${CLAUDE_CONFIG_DIR:-$HOME/.claude}/projects
  codex=${CODEX_HOME:-$HOME/.codex}
  pi=${PI_CODING_AGENT_SESSION_DIR:-${PI_CODING_AGENT_DIR:-$HOME/.pi/agent}/sessions}
  {
    find "$claude" -mindepth 2 -maxdepth 2 -name '*.jsonl' -type f -printf 'claude\t%T@\t%s\t%p\n' 2>/dev/null
    find "$codex/sessions" -name '*.jsonl' -type f -printf 'codex\t%T@\t%s\t%p\n' 2>/dev/null
    find "$pi" -name '*.jsonl' -type f -printf 'pi\t%T@\t%s\t%p\n' 2>/dev/null
  } | sort -t "$tab" -k2,2nr | head -n 1000 | while IFS=$tab read -r agent time size path; do
    time=$(printf '%s' "$time" | awk -F. '{ printf "%s%s", $1, substr($2 "000", 1, 3) }')
    printf 'F\t%s\t%s\t%s\t%s\n' "$agent" "$time" "$size" "$path"
    [ "$time" -lt "${2:-0}" ] && continue
    head -c 1000000 "$path" 2>/dev/null | awk -v agent="$agent" '
      function has(s) { return index($0, s) > 0 }
      function prompt() {
        if (agent == "claude") return has("\"type\":\"user\"") && !has("\"isMeta\":true") && !has("\"type\":\"tool_result\"") && $0 !~ /"(content|text)":"(\\n|[ \t])*<[a-zA-Z]/
        if (!has("\"role\":\"user\"") || !has("\"type\":\"message\"")) return 0
        return agent == "pi" || $0 !~ /"text":"(\\n|[ \t])*(<[a-zA-Z]|# AGENTS\.md)/
      }
      { found = prompt(); names = agent == "claude" && !folder && has("\"cwd\":\""); if (names) folder = 1 } NR == 1 || found || names '"$short"' found { exit }'
    case $agent in claude) title='^{"type":"\(ai\|custom\)-title"' ;; pi) title='"type":"session_info"' ;; *) continue ;; esac
    tail -c 65536 "$path" 2>/dev/null | grep "$title" | tail -n 1 | awk "$short"
  done
  [ -f "$codex/session_index.jsonl" ] && awk '{ print "I\t" $0 }' "$codex/session_index.jsonl"
  if command -v opencode >/dev/null 2>&1; then
    query "SELECT id, title, directory, time_updated AS time FROM session WHERE parent_id IS NULL AND time_archived IS NULL ORDER BY time_updated DESC LIMIT 500"
  fi
  ;;
esac
exit 0
