import { appHome, readTextFile, writeTextFile, watchFolder, shared, setShared } from "herdr";

export const CHARACTERS = [
  { key: "claude", name: "Claude", enumName: "Claude", dedicated: true },
  { key: "codex", name: "Codex", enumName: "Codex", dedicated: true },
  { key: "pi", name: "Pi", enumName: "Pi", dedicated: true },
  { key: "agy", name: "Antigravity", enumName: "Agy", dedicated: true },
  { key: "mochi", name: "Mochi", enumName: "Mochi", dedicated: false },
  { key: "duck", name: "Duck", enumName: "Duck", dedicated: false },
  { key: "jelly", name: "Jelly", enumName: "Jelly", dedicated: false },
  { key: "bot", name: "Bot", enumName: "Bot", dedicated: false },
  { key: "puppy", name: "Puppy", enumName: "Puppy", dedicated: false },
];

export const DEDICATED_CHARACTERS = CHARACTERS.filter(c => c.dedicated);
export const GENERIC_CHARACTERS = CHARACTERS.filter(c => !c.dedicated);
const DEDICATED_KEYS = new Set(DEDICATED_CHARACTERS.map(c => c.key));

export function isAllowedForAgentKind(charKey, normalizedKind) {
  if (!DEDICATED_KEYS.has(charKey)) return true;
  return charKey === normalizedKind;
}

export function allowedCharactersForAgent(app, programKey, title) {
  const kind = normalizeAgentKind(app, programKey, title);
  return CHARACTERS.filter(c => isAllowedForAgentKind(c.key, kind));
}

export const DEFAULT_PET_SETTINGS = {
  PetSizePx: 56,
  Character: "Auto",
  Motion: "TaskbarWalk",
  Monitor: "Primary",
  Labels: "OnHover",
  ChaseCursorWhenBlocked: true,
  ShowIdleAgents: true,
  ShowAllTerminals: false,
  ClickToFocus: true,
  DemoMode: false,
  Enabled: true,
  StartWithWindows: false,
  PerAgentCharacter: {},
};

export const SHARED_KEY = "herdr-pets.settings";

export function settingsFilePath() {
  return `${appHome()}/mods/herdr-pets/settings.json`;
}

export function settingsDirPath() {
  return `${appHome()}/mods/herdr-pets`;
}

export function petIconPath(key) {
  return `mods/herdr-pets/icons/${(key || "claude").toLowerCase()}.png`;
}

function fnv1a(str) {
  let hash = 2166136261;
  const s = str || "";
  for (let i = 0; i < s.length; i++) {
    hash ^= s.charCodeAt(i) & 0xff;
    hash = Math.imul(hash, 16777619) >>> 0;
  }
  return hash;
}

export function normalizeAgentKind(app, programKey, title) {
  for (const raw0 of [app, programKey, title]) {
    const raw = (raw0 ?? "").trim().toLowerCase();
    if (!raw) continue;
    if (raw === "claude-code" || raw === "claude" || raw.includes("claude")) return "claude";
    if (raw === "codex" || raw.includes("codex")) return "codex";
    if (raw === "antigravity" || raw === "agy" || raw.includes("antigravity")) return "agy";
    if (raw === "pi" || raw === "pi-agent" || raw.startsWith("pi ") || raw.includes("π")) return "pi";
    if (raw0 === app) return raw;
  }
  return "";
}

function enumToKey(val) {
  if (!val) return null;
  const lower = String(val).toLowerCase();
  const hit = CHARACTERS.find(c => c.key === lower || c.enumName.toLowerCase() === lower);
  return hit ? hit.key : null;
}

export function getSharedPetSettings() {
  const s = shared(SHARED_KEY);
  return s && typeof s === "object" ? { ...DEFAULT_PET_SETTINGS, ...s } : DEFAULT_PET_SETTINGS;
}

export function resolvePetKey(address, app, programKey, title, cfg) {
  const settings = cfg ?? getSharedPetSettings();
  const kind = normalizeAgentKind(app, programKey, title);
  const overrides = settings.PerAgentCharacter;
  if (overrides && typeof overrides === "object" && address) {
    for (const [k, v] of Object.entries(overrides)) {
      if (k.toLowerCase() === address.toLowerCase()) {
        const mapped = enumToKey(v);
        if (mapped && isAllowedForAgentKind(mapped, kind)) return mapped;
      }
    }
  }

  const globalMode = (settings.Character ?? "Auto").toLowerCase();
  if (globalMode !== "auto" && globalMode !== "allrandom") {
    const mapped = enumToKey(globalMode);
    if (mapped && isAllowedForAgentKind(mapped, kind)) return mapped;
  }

  if (globalMode === "allrandom") {
    return GENERIC_CHARACTERS[fnv1a(address || "") % GENERIC_CHARACTERS.length].key;
  }

  if (kind === "claude") return "claude";
  if (kind === "codex") return "codex";
  if (kind === "pi") return "pi";
  if (kind === "agy") return "agy";

  const hashKey = kind || address || "agent";
  return GENERIC_CHARACTERS[fnv1a(hashKey) % GENERIC_CHARACTERS.length].key;
}

export async function loadPetSettings() {
  try {
    const raw = await readTextFile(settingsFilePath());
    if (!raw) {
      setShared(SHARED_KEY, { ...DEFAULT_PET_SETTINGS });
      return { settings: { ...DEFAULT_PET_SETTINGS }, raw: null };
    }
    const parsed = JSON.parse(raw);
    const merged = {
      ...DEFAULT_PET_SETTINGS,
      ...(parsed && typeof parsed === "object" ? parsed : {}),
      PerAgentCharacter: parsed?.PerAgentCharacter && typeof parsed.PerAgentCharacter === "object"
        ? { ...parsed.PerAgentCharacter }
        : {},
    };
    setShared(SHARED_KEY, merged);
    return { settings: merged, raw };
  } catch {
    return { settings: getSharedPetSettings(), raw: null };
  }
}

export async function savePetSettings(next) {
  const merged = {
    ...DEFAULT_PET_SETTINGS,
    ...next,
    PerAgentCharacter: next?.PerAgentCharacter ? { ...next.PerAgentCharacter } : {},
  };
  setShared(SHARED_KEY, merged);
  const text = JSON.stringify(merged, null, 2);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const currentRaw = await readTextFile(settingsFilePath());
      await writeTextFile(settingsFilePath(), text, currentRaw);
      return true;
    } catch {
      // Retry once if file changed concurrently
    }
  }
  return false;
}

export function startPetSettingsWatch(cx, onReload) {
  let active = true;
  let watch = null;
  cx.spawn(async (cx) => {
    await loadPetSettings();
    if (onReload) onReload(cx);
    while (active) {
      try {
        watch = watchFolder(settingsDirPath());
        const changed = await watch;
        if (!active) break;
        if (!changed || changed.length === 0) break;
        await loadPetSettings();
        if (onReload) onReload(cx);
      } catch {
        break;
      }
    }
  });
  return () => {
    active = false;
    try { watch?.cancel?.(); } catch {}
  };
}
