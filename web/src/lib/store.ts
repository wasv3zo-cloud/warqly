/** Small lists kept between starts. The desktop app writes them to its own folder: a page's storage is lost there, as its port changes. */
export type Store = "workflows" | "pins" | "seen";

export async function loadList(name: Store): Promise<unknown[]> {
  try {
    const text = window.warqly?.load ? await window.warqly.load(name) : localStorage.getItem(`warqly-${name}`);
    const list: unknown = JSON.parse(text || "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export async function saveList(name: Store, list: unknown[]): Promise<void> {
  const text = JSON.stringify(list);
  if (window.warqly?.save) await window.warqly.save(name, text);
  else localStorage.setItem(`warqly-${name}`, text);
}
