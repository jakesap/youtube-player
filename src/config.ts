import { File, Paths } from "expo-file-system";
import defaults from "../rules.json";
import script from "./script";
import { networkList, valid } from "./rules";

const cache = new File(Paths.document, "rules.json");
const endpoint = new File(Paths.document, "endpoint.txt");
export function getURL() {
  try {
    return endpoint.exists ? endpoint.textSync() : "";
  } catch {
    return "";
  }
}
function load() {
  try {
    if (cache.exists && getURL()) {
      const data = JSON.parse(cache.textSync());
      if (valid(data) && data.version >= defaults.version) return data;
    }
  } catch {}
  return defaults;
}
export const rules = load();
const list = networkList(rules);
// Avoid reusing a compiled list after switching to another rules source.
const fingerprint = Array.from(JSON.stringify(list)).reduce(
  (hash, char) => Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0,
  2166136261,
);
const header = JSON.stringify({
  id: "reel-" + rules.version + "-" + fingerprint,
  list: JSON.stringify(list),
});
export const injection =
  "//reel " +
  header +
  "\ntry{" +
  script +
  "\nReelFilter.install(" +
  JSON.stringify({
    ...rules,
    hide: [
      ...rules.hide,
      ".ytp-mute-button",
      ".ytp-unmute",
      "[aria-label='Tap to unmute' i]",
      ".ytp-volume-panel",
      "ytm-mute-button-renderer",
      "button[aria-label='Mute' i]",
      "button[aria-label='Unmute' i]",
    ],
  }) +
  "," +
  JSON.stringify(list.map((rule) => rule.trigger["url-filter"])) +
  ")}catch{};true;";

export async function update(url = getURL()) {
  if (!url) {
    if (endpoint.exists) endpoint.delete();
    if (cache.exists) cache.delete();
    return "Bundled rules on next launch";
  }
  if (new URL(url).protocol !== "https:") throw Error("Use HTTPS");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const result = await fetch(url, {
      signal: controller.signal,
      cache: "no-store",
    });
    if (!result.ok) throw Error("Download failed");
    const body = await result.text();
    if (body.length > 64000) throw Error("File too large");
    const next = JSON.parse(body);
    if (!valid(next)) throw Error("Invalid rules");
    if (next.version < load().version) throw Error("Older version");
    if (
      next.version === load().version &&
      JSON.stringify(next) !== JSON.stringify(load())
    )
      throw Error("Increment the rules version");
    cache.write(body);
    endpoint.write(url);
    return "Rules v" + next.version + " ready for next launch";
  } finally {
    clearTimeout(timer);
  }
}
