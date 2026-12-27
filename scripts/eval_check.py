"""Evaluate /api/check against tests/eval/cases.json.

Run from nazar/ while the server is running:
    python scripts/eval_check.py
"""
import argparse
import json
import os
import sys
import time
from pathlib import Path

import httpx

BASE_URL = os.environ.get("NAZAR_URL", "http://127.0.0.1:8080").rstrip("/")
CASES_PATH = Path(__file__).resolve().parent.parent / "tests" / "eval" / "cases.json"


def main() -> int:
    parser = argparse.ArgumentParser(description="Evaluate Nazar /api/check on eval cases.")
    parser.add_argument("--delay", type=float, default=1.0, help="Seconds to wait between API calls (default: 1.0)")
    parser.add_argument("--limit", type=int, default=0, help="Max cases to run (0 = all); samples evenly across risk levels")
    args = parser.parse_args()

    cases = json.loads(CASES_PATH.read_text(encoding="utf-8"))
    if args.limit and args.limit < len(cases):
        by_risk = {r: [c for c in cases if c["expected_risk"] == r] for r in ("scam", "suspicious", "safe")}
        picked = []
        while len(picked) < args.limit and any(by_risk.values()):
            for r in ("scam", "scam", "suspicious", "safe"):
                if by_risk[r] and len(picked) < args.limit:
                    picked.append(by_risk[r].pop(0))
        cases = picked
    local = BASE_URL.startswith(("http://127.0.0.1", "http://localhost"))

    print(f"Evaluating {len(cases)} cases against {BASE_URL} (delay={args.delay}s)\n")
    print(f"{'ID':<32} | {'Expected':<10} | {'Got':<10} | {'Pass':<4} | Scam Type")
    print("-" * 92)

    passed = 0
    missed_scams: list[dict] = []
    false_scams: list[dict] = []
    errors: list[dict] = []

    try:
        with httpx.Client(base_url=BASE_URL, timeout=120.0, trust_env=not local) as client:
            for idx, case in enumerate(cases):
                if idx > 0 and args.delay > 0:
                    time.sleep(args.delay)

                r = client.post(
                    "/api/check",
                    json={"text": case["text"], "language": case["language"]},
                )
                if r.status_code != 200:
                    got = f"HTTP {r.status_code}"
                    scam_type = r.text[:40]
                    ok = False
                    errors.append({"id": case["id"], "status": r.status_code, "detail": r.text[:120]})
                else:
                    body = r.json()
                    got = body.get("risk", "?")
                    scam_type = body.get("scam_type", "")
                    ok = got == case["expected_risk"]
                    if ok:
                        passed += 1
                    elif case["expected_risk"] == "scam" and got != "scam":
                        missed_scams.append({"id": case["id"], "got": got, "scam_type": scam_type})
                    elif case["expected_risk"] == "safe" and got == "scam":
                        false_scams.append({"id": case["id"], "got": got, "scam_type": scam_type})

                print(f"{case['id']:<32} | {case['expected_risk']:<10} | {got:<10} | {'PASS' if ok else 'FAIL':<4} | {scam_type}", flush=True)

    except httpx.ConnectError:
        print(f"\nError: Could not connect to Nazar at {BASE_URL}.")
        print("Start the server first: uvicorn app.main:app --port 8080 --env-file .env")
        return 1

    total = len(cases)
    pct = (passed / total * 100) if total else 0.0
    print(f"\nAccuracy: {passed}/{total} ({pct:.1f}%)")

    if missed_scams:
        print("\n[CRITICAL] Scam cases NOT marked 'scam':")
        for item in missed_scams:
            print(f"  - {item['id']}: got {item['got']} ({item['scam_type']})")

    if false_scams:
        print("\n[CRITICAL] Safe cases marked 'scam':")
        for item in false_scams:
            print(f"  - {item['id']}: got {item['got']} ({item['scam_type']})")

    if errors:
        print("\n[ERROR] HTTP errors:")
        for item in errors:
            print(f"  - {item['id']}: HTTP {item['status']} -> {item['detail']}")

    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main())
