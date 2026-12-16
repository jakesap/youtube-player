import type defaults from "../rules.json";
export type Rules = typeof defaults;

export function valid(value: unknown): value is Rules {
  if (!value || typeof value !== "object") return false;
  const rules = value as Rules;
  if (!Number.isSafeInteger(rules.version) || rules.version < 1) return false;
  const list = (items: string[], pattern: RegExp) =>
    Array.isArray(items) &&
    items.length <= 100 &&
    items.every(
      (item) =>
        typeof item === "string" && item.length <= 160 && pattern.test(item),
    );
  const selector = /^[a-zA-Z0-9.#_(): -]+$/;
  return (
    list(rules.paths, /^(playerResponse\.)?[a-zA-Z]\w*$/) &&
    list(rules.cards, /^[a-zA-Z]\w*Renderer$/) &&
    list(rules.hide, selector) &&
    list(rules.state, /^\.[\w-]+$/) &&
    list(rules.skip, selector) &&
    list(rules.network, /^([a-z0-9-]+\.)+[a-z]+(\/[a-zA-Z0-9_./-]*)?$/)
  );
}

export function networkList(rules: Rules) {
  return rules.network.map((entry) => {
    const [domain, ...path] = entry.split("/");
    const filter =
      "^https?://([a-z0-9-]+\\.)*" +
      domain.replaceAll(".", "\\.") +
      "/" +
      path.join("/");
    return { trigger: { "url-filter": filter }, action: { type: "block" } };
  });
}
