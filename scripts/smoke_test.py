"""Real-API smoke test for a locally running Nazar server.

Run from nazar/:
    python scripts/smoke_test.py
"""
import argparse
import base64
import json
import os
import sys
import time
from pathlib import Path

import httpx

BASE_URL = os.environ.get("NAZAR_URL", "http://127.0.0.1:8080").rstrip("/")
SAMPLES_DIR = Path(__file__).resolve().parent.parent / "samples"


def _row(endpoint: str, language: str, status: int | str, result: str, elapsed: float) -> None:
    print(f"{endpoint:<38} | {language:<8} | {str(status):<6} | {result:<24} | {elapsed:5.2f}s", flush=True)


def _parse_sse(resp: httpx.Response) -> tuple[str, str | None]:
    chunks: list[str] = []
    error_msg: str | None = None
    for line in resp.iter_lines():
        if not line.startswith("data: "):
            continue
        payload = json.loads(line[6:])
        kind = payload.get("type")
        if kind == "chunk":
            chunks.append(payload.get("text", ""))
        elif kind == "error":
            error_msg = payload.get("message", "unknown SSE error")
    return "".join(chunks).strip(), error_msg


def main() -> int:
    parser = argparse.ArgumentParser(description="Real-API smoke test for Nazar.")
    parser.add_argument("--delay", type=float, default=0.0, help="Seconds to wait between Gemini calls (default: 0)")
    args = parser.parse_args()

    def pause() -> None:
        if args.delay > 0:
            time.sleep(args.delay)

    print(f"Testing Nazar at {BASE_URL} (delay={args.delay}s)\n", flush=True)
    print(f"{'Endpoint':<38} | {'Lang':<8} | {'Status':<6} | {'Result':<24} | {'Time':>6}", flush=True)
    print("-" * 94, flush=True)

    failed = False
    try:
        local = BASE_URL.startswith(("http://127.0.0.1", "http://localhost"))
        with httpx.Client(base_url=BASE_URL, timeout=120.0, trust_env=not local) as client:
            # 1. /api/health
            t0 = time.perf_counter()
            r = client.get("/api/health")
            dt = time.perf_counter() - t0
            data = r.json() if r.headers.get("content-type", "").startswith("application/json") else {}
            ok = r.status_code == 200 and data.get("api_key_configured") is True
            _row("GET /api/health", "-", r.status_code, f"key={data.get('api_key_configured')} model={data.get('model')}", dt)
            if not ok:
                print("\nError: /api/health did not report api_key_configured=true.")
                return 1

            # 2. /api/check on every sample image in English
            for i, img_path in enumerate(sorted(SAMPLES_DIR.glob("*.png"))):
                if i > 0:
                    pause()
                b64 = base64.b64encode(img_path.read_bytes()).decode("ascii")
                t0 = time.perf_counter()
                r = client.post(
                    "/api/check",
                    json={"image": {"mime_type": "image/png", "data_base64": b64}, "language": "English"},
                )
                dt = time.perf_counter() - t0
                if r.status_code == 200:
                    risk = r.json().get("risk", "?")
                else:
                    risk = f"ERR: {r.text[:18]}"
                    failed = True
                _row(f"POST /api/check ({img_path.name[:19]})", "English", r.status_code, f"risk={risk}", dt)

            # 3. KYC sample in Hindi and Telugu
            kyc_b64 = base64.b64encode((SAMPLES_DIR / "scam_kyc_sms.png").read_bytes()).decode("ascii")
            for lang in ("Hindi", "Telugu"):
                pause()
                t0 = time.perf_counter()
                r = client.post(
                    "/api/check",
                    json={"image": {"mime_type": "image/png", "data_base64": kyc_b64}, "language": lang},
                )
                dt = time.perf_counter() - t0
                if r.status_code == 200:
                    risk = r.json().get("risk", "?")
                else:
                    risk = f"ERR: {r.text[:18]}"
                    failed = True
                _row("POST /api/check (scam_kyc_sms.png)", lang, r.status_code, f"risk={risk}", dt)

            # 4. Pasted text scam message
            pause()
            t0 = time.perf_counter()
            r = client.post(
                "/api/check",
                json={
                    "text": "URGENT: Your bank account will be blocked today! Update PAN & KYC immediately at http://example.com/kyc or call 9800000001.",
                    "language": "English",
                },
            )
            dt = time.perf_counter() - t0
            if r.status_code == 200:
                risk = r.json().get("risk", "?")
            else:
                risk = f"ERR: {r.text[:18]}"
                failed = True
            _row("POST /api/check (text scam)", "English", r.status_code, f"risk={risk}", dt)

            # 5. Practice stream: opening message
            pause()
            t0 = time.perf_counter()
            with client.stream(
                "POST",
                "/api/train/stream",
                json={"scenario_id": "kyc_update", "history": [], "language": "English"},
            ) as resp:
                opening, err = _parse_sse(resp)
            dt = time.perf_counter() - t0
            if resp.status_code != 200 or err or not opening:
                failed = True
                _row("POST /api/train/stream (open)", "English", resp.status_code, f"ERR: {err or 'empty'}", dt)
            else:
                _row("POST /api/train/stream (open)", "English", resp.status_code, f"len={len(opening)}", dt)

            # 6. Practice stream: one user reply
            pause()
            history = [
                {"role": "model", "text": opening or "Hello, your KYC is expired."},
            ]
            user_reply = "I don't click links in SMS. I will visit my bank branch directly."
            t0 = time.perf_counter()
            with client.stream(
                "POST",
                "/api/train/stream",
                json={
                    "scenario_id": "kyc_update",
                    "history": history,
                    "message": user_reply,
                    "language": "English",
                },
            ) as resp:
                reply2, err2 = _parse_sse(resp)
            dt = time.perf_counter() - t0
            if resp.status_code != 200 or err2 or not reply2:
                failed = True
                _row("POST /api/train/stream (reply)", "English", resp.status_code, f"ERR: {err2 or 'empty'}", dt)
            else:
                _row("POST /api/train/stream (reply)", "English", resp.status_code, f"len={len(reply2)}", dt)

            # 7. Practice score
            pause()
            score_history = history + [
                {"role": "user", "text": user_reply},
                {"role": "model", "text": reply2 or "Please share OTP."},
            ]
            t0 = time.perf_counter()
            r = client.post(
                "/api/train/score",
                json={"scenario_id": "kyc_update", "history": score_history, "language": "English"},
            )
            dt = time.perf_counter() - t0
            if r.status_code == 200:
                body = r.json()
                res = f"score={body.get('score')} ({body.get('outcome')})"
            else:
                res = f"ERR: {r.text[:18]}"
                failed = True
            _row("POST /api/train/score", "English", r.status_code, res, dt)

    except httpx.ConnectError:
        print(f"\nError: Could not connect to Nazar at {BASE_URL}.")
        print("Start the server first: uvicorn app.main:app --port 8080 --env-file .env")
        return 1

    print("\nSmoke test completed:", "FAIL" if failed else "PASS")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
