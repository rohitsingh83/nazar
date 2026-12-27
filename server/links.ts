/** Link extraction and Google Safe Browsing (v4 Lookup API) checks. Safe Browsing is not an AI service. */
const SAFE_BROWSING_URL = "https://safebrowsing.googleapis.com/v4/threatMatches:find";
export const MAX_LINKS = 10;

const TLDS = "com|in|net|org|info|xyz|top|online|site|club|live|app|link|io|co|me|shop|store|vip|cc|tk|ml|ga|cf|gq";
const URL_RE = new RegExp(
  String.raw`(?<![@\p{L}\p{N}_.\-])(https?:\/\/[^\s<>"'()]+|www\.[^\s<>"'()]+|(?:[a-z0-9](?:[a-z0-9\-]{0,61}[a-z0-9])?\.)+(?:${TLDS})(?:\/[^\s<>"'()]*)?)`,
  "giu",
);

export function extractUrls(text: string | null): string[] {
  const found: string[] = [];
  for (const match of (text ?? "").matchAll(URL_RE)) {
    const url = match[1].replace(/[.,;:!?)\]}'"]+$/, "");
    if (!url.includes("@") && !found.includes(url)) found.push(url);
  }
  return found.slice(0, MAX_LINKS);
}

export interface LinkCheck { url: string; status: "dangerous" | "not_listed"; threat: string | null }

/** One result per URL, or null if the lookup failed. A failed lookup never breaks the main check. */
export async function safeBrowsingCheck(apiKey: string, urls: string[]): Promise<LinkCheck[] | null> {
  const normal = urls.map((u) => (/^https?:\/\//i.test(u.trim()) ? u.trim() : `http://${u.trim()}`));
  try {
    const res = await fetch(`${SAFE_BROWSING_URL}?key=${encodeURIComponent(apiKey)}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      signal: AbortSignal.timeout(4000),
      body: JSON.stringify({
        client: { clientId: "nazar", clientVersion: "1.0" },
        threatInfo: {
          threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
          platformTypes: ["ANY_PLATFORM"],
          threatEntryTypes: ["URL"],
          threatEntries: normal.map((url) => ({ url })),
        },
      }),
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { matches = [] } = (await res.json()) as { matches?: { threat?: { url: string }; threatType?: string }[] };
    const threats = new Map(matches.filter((m) => m.threat).map((m) => [m.threat!.url, m.threatType ?? null]));
    return urls.map((url, i) => ({
      url,
      status: threats.has(normal[i]) ? "dangerous" : "not_listed",
      threat: threats.get(normal[i]) ?? null,
    }));
  } catch (err) {
    console.warn("Safe Browsing lookup failed:", (err as Error).message);
    return null;
  }
}
