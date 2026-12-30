// Which of Herdr's built-in syntaxes colors a file. It knows the usual
// extensions itself; these are the ones it doesn't, with the closest it has.
const SAME = {
  json: "jsonc json5 jsonl ndjson geojson webmanifest ipynb code-workspace jsonld har map avsc",
  js: "ts tsx mts cts jsx mjs cjs",
  python: "toml",
  properties: "ini cfg conf env editorconfig npmrc gitconfig gitmodules service desktop reg",
  xml: "csproj vcxproj fsproj props targets xaml plist resx nuspec config manifest",
  html: "vue svelte astro",
  css: "scss less",
  bash: "zsh ps1 psm1 psd1 dockerfile containerfile gitignore gitattributes dockerignore",
  java: "kt kts",
};
const LANGUAGE = Object.fromEntries(Object.entries(SAME).flatMap(([to, from]) => from.split(" ").map((ext) => [ext, to])));
const NAMES = { "cargo.lock": "python", "poetry.lock": "python", "uv.lock": "python", ".prettierrc": "json", ".babelrc": "json", ".eslintrc": "json" };

export const isMarkdown = (file) => /\.(md|markdown|mdx)$/i.test(file);

export function languageOf(file) {
  const name = file.split(/[\\/]/).pop().toLowerCase();
  if (NAMES[name]) return NAMES[name];
  if (/^\.env(\.|$)/.test(name)) return "properties";
  if (/^(docker|container)file(\.|$)/.test(name)) return "bash";
  const ext = name.split(".").pop(); // a name without a dot stays whole: "makefile"
  return LANGUAGE[ext] ?? ext;
}
