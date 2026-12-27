"""Link extraction and Google Safe Browsing (v4 Lookup API) checks.

Safe Browsing is a non-AI Google service. Gemini judges the message;
Safe Browsing tells us whether a link is already on Google's list of
known dangerous sites. The Safe Browsing API is for non-commercial use;
a commercial version of Nazar should switch to Google's Web Risk API.
"""
import logging
import re
from dataclasses import dataclass

import httpx

log = logging.getLogger("nazar.links")

SAFE_BROWSING_URL = "https://safebrowsing.googleapis.com/v4/threatMatches:find"
MAX_LINKS = 10

# http(s) links, www. links, and bare domains with a path or a common TLD
_URL = re.compile(
    r"""(?ix)
    (?<![@\w.-])(
      https?://[^\s<>"'()]+
      | www\.[^\s<>"'()]+
      | (?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+
        (?:com|in|net|org|info|xyz|top|online|site|club|live|app|link|io|co|me|shop|store|vip|cc|tk|ml|ga|cf|gq)
        (?:/[^\s<>"'()]*)?
    )
    """
)


def extract_urls(text: str | None) -> list[str]:
    if not text:
        return []
    found = []
    for match in _URL.finditer(text):
        url = match.group(1).rstrip(".,;:!?)]}'\"")
        if "@" in url:  # skip email addresses
            continue
        if url not in found:
            found.append(url)
    return found[:MAX_LINKS]


def normalize(url: str) -> str:
    url = url.strip()
    return url if re.match(r"(?i)^https?://", url) else "http://" + url


@dataclass
class LinkResult:
    url: str
    status: str  # "dangerous" or "not_listed"
    threat: str | None = None


class SafeBrowsing:
    def __init__(self, api_key: str, timeout: float = 4.0):
        self.api_key = api_key
        self.timeout = timeout

    def check(self, urls: list[str]) -> list[LinkResult] | None:
        """Returns one result per URL, or None if the lookup failed."""
        if not urls:
            return []
        normalized = {u: normalize(u) for u in urls}
        body = {
            "client": {"clientId": "nazar", "clientVersion": "1.0"},
            "threatInfo": {
                "threatTypes": ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
                "platformTypes": ["ANY_PLATFORM"],
                "threatEntryTypes": ["URL"],
                "threatEntries": [{"url": n} for n in normalized.values()],
            },
        }
        try:
            res = httpx.post(SAFE_BROWSING_URL, params={"key": self.api_key}, json=body, timeout=self.timeout)
            res.raise_for_status()
            matches = res.json().get("matches", [])
        except Exception as exc:  # network, quota, bad key: never break the main check
            log.warning("Safe Browsing lookup failed: %s", exc)
            return None
        threats = {m["threat"]["url"]: m.get("threatType") for m in matches if "threat" in m}
        return [
            LinkResult(url=u, status="dangerous" if n in threats else "not_listed", threat=threats.get(n))
            for u, n in normalized.items()
        ]
