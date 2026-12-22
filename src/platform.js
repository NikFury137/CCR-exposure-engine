// The only calls that leave the page. Kept apart so another host can supply its own.

/** Run the engine. `body` is JSON text; rejects with a message that can be shown to the user. */
export async function callEngine(body, signal) {
  let res;
  try {
    res = await fetch("/api/run", { method: "POST", headers: { "Content-Type": "application/json" }, body, signal });
  } catch (e) {
    if (e.name === "AbortError") throw e;
    throw new Error("The engine could not be reached. Check your connection.");
  }
  let data = null;
  try { data = await res.json(); } catch (e) { if (e.name === "AbortError") throw e; }
  if (!res.ok || !data) throw new Error(`The engine said: ${data?.error || `error ${res.status}`}.`);
  return data;
}

export function saveFile(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv" }));
  Object.assign(document.createElement("a"), { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const canShare = true;
