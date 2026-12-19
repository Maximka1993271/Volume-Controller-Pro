#!/usr/bin/env python3
"""Playwright end-to-end checks for the unpacked Volume Controller Pro extension.

Examples:
  python scripts/e2e-extension.py --browser edge
  python scripts/e2e-extension.py --browser edge --headed
  python scripts/e2e-extension.py --browser chromium --executable /path/to/chromium

The test loads the real unpacked MV3 extension, opens its popup, checks the
settings screen and EQ controls, and fails on uncaught popup JavaScript errors.
It does not simulate a physical audio device or claim to validate audible DSP.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import tempfile
import time
from pathlib import Path

try:
    from playwright.sync_api import sync_playwright, TimeoutError as PlaywrightTimeoutError
except ImportError as exc:  # pragma: no cover - environment setup path
    print("Playwright is missing. Install it with: python -m pip install -r developer/requirements-e2e.txt", file=sys.stderr)
    raise SystemExit(2) from exc

PROJECT_DIR = Path(__file__).resolve().parents[2]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Run extension UI E2E checks in Microsoft Edge or Chromium.")
    parser.add_argument("--browser", choices=("edge", "chromium"), default="edge")
    parser.add_argument("--executable", default=os.environ.get("VCP_BROWSER_EXECUTABLE"),
                        help="Optional browser executable path (EDGE_EXECUTABLE may also be used).")
    parser.add_argument("--headed", action="store_true", help="Run with a visible browser window (default).")
    parser.add_argument("--headless", action="store_true", help="Run headless where the browser supports extension loading.")
    parser.add_argument("--timeout", type=int, default=20000, help="Timeout in milliseconds.")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    headless = args.headless and not args.headed
    executable = args.executable
    if args.browser == "edge" and not executable:
        executable = os.environ.get("EDGE_EXECUTABLE")

    with tempfile.TemporaryDirectory(prefix="vcp-edge-e2e-") as profile_dir:
        with sync_playwright() as playwright:
            launch_kwargs = {
                "user_data_dir": profile_dir,
                "headless": headless,
                # Playwright disables extensions by default; allow the unpacked MV3 extension.
                "ignore_default_args": ["--disable-extensions"],
                "args": [
                    f"--disable-extensions-except={PROJECT_DIR}",
                    f"--load-extension={PROJECT_DIR}",
                    "--no-first-run",
                    "--no-default-browser-check",
                ],
                "timeout": args.timeout,
            }
            if executable:
                launch_kwargs["executable_path"] = executable
            elif args.browser == "edge":
                launch_kwargs["channel"] = "msedge"

            browser_type = playwright.chromium
            try:
                context = browser_type.launch_persistent_context(**launch_kwargs)
            except Exception as exc:
                print(f"FAIL: could not launch {args.browser}: {exc}", file=sys.stderr)
                if args.browser == "edge":
                    print("Install Microsoft Edge or set EDGE_EXECUTABLE to msedge.exe.", file=sys.stderr)
                return 2

            failures: list[str] = []
            page = None
            try:
                # MV3 service worker may appear just after persistent context startup.
                deadline = time.monotonic() + args.timeout / 1000
                service_worker = None
                while time.monotonic() < deadline:
                    workers = context.service_workers
                    service_worker = next((worker for worker in workers
                                           if worker.url.endswith("/background.js")), None)
                    if service_worker:
                        break
                    try:
                        service_worker = context.wait_for_event("serviceworker", timeout=1000)
                        if service_worker and service_worker.url.endswith("/background.js"):
                            break
                    except PlaywrightTimeoutError:
                        pass
                if not service_worker or "/background.js" not in service_worker.url:
                    failures.append("MV3 background service worker did not start; check whether browser policy allows loading unpacked extensions and whether developer mode is enabled")
                else:
                    extension_id = service_worker.url.split("/")[2]
                    print(f"PASS: extension service worker started ({extension_id})")

                    page = context.new_page()
                    page_errors: list[str] = []
                    console_errors: list[str] = []
                    page.on("pageerror", lambda error: page_errors.append(str(error)))
                    page.on("console", lambda message: console_errors.append(message.text)
                            if message.type == "error" else None)

                    popup_url = f"chrome-extension://{extension_id}/popup.html"
                    page.goto(popup_url, wait_until="domcontentloaded", timeout=args.timeout)
                    page.wait_for_selector("#settingsBtn", state="attached", timeout=args.timeout)
                    page.wait_for_timeout(800)

                    manifest_version = page.evaluate("chrome.runtime.getManifest().version")
                    expected_version = json.loads((PROJECT_DIR / "manifest.json").read_text(encoding="utf-8"))["version"]
                    if manifest_version != expected_version:
                        failures.append(f"unexpected extension version: {manifest_version}; expected {expected_version}")
                    else:
                        print(f"PASS: popup loaded from the unpacked extension (version {manifest_version})")

                    body_text = page.locator("body").inner_text()
                    if len(body_text.strip()) < 100:
                        failures.append("popup body did not render expected UI content")
                    else:
                        print("PASS: popup UI rendered")

                    # Open Settings and verify the search control and category navigation.
                    page.locator("#settingsBtn").click()
                    page.locator("#settingsPanel").wait_for(state="visible", timeout=args.timeout)
                    page.locator("#settingsSearchInput").wait_for(state="visible", timeout=args.timeout)
                    page.locator("#settingsTabAudio").click()
                    page.locator("#settingsCategoryAudio").wait_for(state="visible", timeout=args.timeout)
                    print("PASS: Settings opens and Audio Effects category is reachable")

                    # Return to main screen and verify the EQ control surface can be opened and edited.
                    page.locator("#settingsCloseBtn").click()
                    page.locator("#graphicEqDisclosure").click()
                    page.locator("#graphicEqPanel").wait_for(state="visible", timeout=args.timeout)
                    band = page.locator("#graphicEqBand2")
                    band.evaluate("(el) => { el.value = '2'; el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }")
                    value = page.locator("#graphicEqValue2").inner_text()
                    if "2" not in value:
                        failures.append(f"EQ slider did not update its readout (got {value!r})")
                    else:
                        print("PASS: graphic EQ panel opens and slider updates its readout")

                    if page_errors:
                        failures.extend(f"uncaught popup error: {item}" for item in page_errors)
                    # Browser console can contain expected extension/platform warnings;
                    # report them for diagnosis but fail only on uncaught page exceptions.
                    if console_errors:
                        print(f"INFO: {len(console_errors)} browser console error message(s) captured")

            except Exception as exc:
                failures.append(f"E2E execution error: {exc}")
            finally:
                context.close()

            if failures:
                print("\nE2E FAILED:", file=sys.stderr)
                for failure in failures:
                    print(f" - {failure}", file=sys.stderr)
                return 1

            print("\nE2E PASSED: extension startup, popup, Settings navigation and graphic EQ UI.")
            print("Note: audible DSP, tabCapture and physical output require manual hardware/browser acceptance.")
            return 0


if __name__ == "__main__":
    raise SystemExit(main())
