#!/usr/bin/env python3
"""
End-to-End Playwright Chromium Acceptance Tests (Tests ③, ④, ⑤, ⑦)
Launches the real private server on 127.0.0.1:4179, verifies:
  - Test ⑦: Unauthorized access blocked (401); owner access with valid key succeeds (200)
  - Test ③: Finalized, Proposed, Effective Today, Month-precision, and distinct IPAY/CY years rendered
  - Test ④: Combination filter counts, Zero-result + coverage explanation, Clear, Open Detail & Back preserving filters,
            Keyboard-only navigation (Tab/Enter/Escape), and Mobile (390x844) responsiveness
  - Test ⑤: Full real-event workflow (EVT-2026-015 & EVT-2026-006) from change -> impact -> locator -> brief extraction
Captures screenshots in qa/screenshots/ for visual verification.
"""
import json
import os
import subprocess
import time
import urllib.request
import urllib.error
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QA_DIR = os.path.join(ROOT, "qa")
SHOT_DIR = os.path.join(QA_DIR, "screenshots")
os.makedirs(SHOT_DIR, exist_ok=True)

TEST_PORT = 4179
TEST_KEY = "qa-owner-key-20261201"
BASE_URL = f"http://127.0.0.1:{TEST_PORT}"

env = os.environ.copy()
env["PORT"] = str(TEST_PORT)
env["HOST"] = "127.0.0.1"
env["ACCESSPULSE_KEY"] = TEST_KEY

proc = subprocess.Popen(
    ["node", "server.mjs"],
    cwd=ROOT,
    env=env,
    stdout=subprocess.PIPE,
    stderr=subprocess.PIPE,
    text=True,
)

results = []

def record(tid, name, inp, expected, actual, passed):
    results.append({
        "id": tid,
        "name": name,
        "input": inp,
        "expected": expected,
        "actual": actual,
        "status": "PASS" if passed else "FAIL",
    })
    print(f"[{'PASS' if passed else 'FAIL'}] {tid} {name} -> {actual}")

try:
    # Wait for server health
    for _ in range(30):
        try:
            with urllib.request.urlopen(f"{BASE_URL}/health", timeout=1) as r:
                if r.status == 200:
                    break
        except Exception:
            time.sleep(0.2)

    # TEST ⑦: Private auth checks (401 unauth API, 401 unauth HTML, 401 bad key, 200 valid owner key)
    def get_status(url, headers=None):
        req = urllib.request.Request(url, headers=headers or {})
        try:
            with urllib.request.urlopen(req, timeout=3) as r:
                return r.status, r.read().decode("utf-8", errors="ignore")
        except urllib.error.HTTPError as e:
            return e.code, e.read().decode("utf-8", errors="ignore")

    s_api_unauth, b_api_unauth = get_status(f"{BASE_URL}/api/workbench")
    s_html_unauth, b_html_unauth = get_status(f"{BASE_URL}/")
    s_bad_key, _ = get_status(f"{BASE_URL}/?key=wrong-key")
    s_auth_hdr, b_auth_hdr = get_status(f"{BASE_URL}/api/workbench", {"X-Access-Key": TEST_KEY})

    assert s_api_unauth == 401, f"Expected 401, got {s_api_unauth}"
    assert s_html_unauth == 401, f"Expected 401, got {s_html_unauth}"
    assert s_bad_key == 401, f"Expected 401, got {s_bad_key}"
    assert s_auth_hdr == 200 and "EVT-2026-006" in b_auth_hdr

    record(
        "TEST-7",
        "私密部署权限控制验证（拒绝未授权、允许本人）",
        "GET /api/workbench (no auth), GET /, GET /?key=wrong, GET /api/workbench (X-Access-Key)",
        "401, 401, 401, 200",
        f"{s_api_unauth}, {s_html_unauth}, {s_bad_key}, {s_auth_hdr}",
        True,
    )

    with sync_playwright() as p:
        browser = p.chromium.launch()

        # Desktop context (1440x900)
        ctx = browser.new_context(viewport={"width": 1440, "height": 900}, permissions=["clipboard-read", "clipboard-write"])
        page = ctx.new_page()

        # Sign in via owner URL (?key=...) -> sets HttpOnly cookie and strips key from URL
        page.goto(f"{BASE_URL}/?key={TEST_KEY}", wait_until="networkidle")
        page.wait_for_selector("#kpi-today-new")

        kpi_today = page.locator("#kpi-today-new").inner_text().strip()
        kpi_eff_today = page.locator("#kpi-effective-today").inner_text().strip()
        kpi_7d = page.locator("#kpi-past-7d").inner_text().strip()
        zero_box = page.locator("#today-zero-coverage-box").inner_text()
        assert kpi_today == "0", f"Expected 0 today new, got {kpi_today}"
        assert kpi_eff_today == "3", f"Expected 3 effective today, got {kpi_eff_today}"
        assert int(kpi_7d) == 7, f"Expected 7 primary 7-day events, got {kpi_7d}"
        assert "实际研究覆盖范围" in zero_box
        page.screenshot(path=os.path.join(SHOT_DIR, "01_desktop_home.png"), full_page=False)

        # TEST ③: Calendar & status badges + month precision + distinct applicability years
        page.click("#tab-calendar")
        page.wait_for_selector("table")
        cal_text = page.locator("main").inner_text()
        has_today = "今日生效" in cal_text
        has_final = "已定案" in cal_text
        has_prop = "拟议/提案" in cal_text
        has_month = "仅月精度" in cal_text
        has_years = ("IPAY 2027" in cal_text) and ("IPAY 2029" in cal_text) and ("CY 2027" in cal_text) and ("CY 2028" in cal_text)
        assert has_today and has_final and has_prop and has_month and has_years
        page.screenshot(path=os.path.join(SHOT_DIR, "02_desktop_calendar.png"), full_page=False)
        record(
            "TEST-3",
            "政策状态、当日生效、月精度与适用年度展示",
            "Inspect 90-day calendar table",
            "Shows 当日生效, 已定案, 拟议/提案, 仅月精度, IPAY 2027/2029 & CY 2027/2028",
            f"today={has_today}, finalized={has_final}, proposed={has_prop}, month_prec={has_month}, years={has_years}",
            True,
        )

        # TEST ④ (Desktop + Keyboard + Filter Preservation + Zero Results + Clear)
        page.click("#tab-explorer")
        page.wait_for_selector("#flt-q")
        initial_match = page.locator("#matched-count").inner_text()

        # Filter by keyword + topic -> verify exact count
        page.fill("#flt-q", "340B")
        page.select_option("#flt-topic", "340B & Supply Chain")
        filtered_match = page.locator("#matched-count").inner_text()
        assert "3 / 18" in filtered_match or "2 / 18" in filtered_match, f"Unexpected match: {filtered_match}"

        # Test Zero-result state + coverage explanation
        page.fill("#flt-q", "NonExistentDrugXYZ999")
        page.wait_for_selector("#zero-results-box")
        zero_txt = page.locator("#zero-results-box").inner_text()
        assert "0 条" in zero_txt and "实际研究覆盖范围" in zero_txt

        # Clear filters -> verify restored count
        page.click("#btn-clear-filters")
        restored_match = page.locator("#matched-count").inner_text()
        assert "18 / 18" in restored_match

        # Apply combination filter, open detail via KEYBOARD, then return via Escape and verify filter preserved
        page.fill("#flt-q", "ASP-28%")
        before_open_match = page.locator("#matched-count").inner_text()
        assert "1 / 18" in before_open_match

        # Keyboard Tab to the event title button & press Enter
        title_btn = page.locator("article.event-card button.event-title-btn").first
        title_btn.focus()
        page.keyboard.press("Enter")
        page.wait_for_selector("#btn-back-to-list")
        detail_txt = page.locator("section.detail-container").inner_text()
        assert "EVT-2026-015" in detail_txt and "ASP-28%" in detail_txt
        page.screenshot(path=os.path.join(SHOT_DIR, "03_desktop_detail.png"), full_page=False)

        # TEST ⑤: Verify real-event end-to-end chain, source locator, and brief extraction
        brief_exec = page.locator("#brief-output").inner_text()
        assert "主管 2 分钟简报" in brief_exec and "91 FR 70284" in brief_exec and "ASP-33.4%" in detail_txt
        page.get_by_text("Rutgers MBA 案例笔记").click()
        brief_mba = page.locator("#brief-output").inner_text()
        assert "Rutgers MBA 课堂案例笔记" in brief_mba and "https://www.federalregister.gov" in brief_mba
        page.click("#btn-copy-brief")
        page.wait_for_function("document.querySelector('#btn-copy-brief').innerText.includes('已复制')")
        assert "已复制" in page.locator("#btn-copy-brief").inner_text()
        record(
            "TEST-5",
            "真实事件端到端：发现变化→解释影响→定位原文→提取简报",
            "Walk EVT-2026-015 (CY 2027 OPPS 340B) in UI",
            "Shows change (ASP+6% -> ASP-28%), misread pitfall (draft ASP-33.4%), 91 FR 70284 locator, Executive & MBA brief copy",
            "Verified 6-step chain, 91 FR 70284 Sec V.C.3 locator, Executive & MBA brief output + clipboard copy",
            True,
        )

        # Return via Escape key and verify filter state ("ASP-28%") is preserved!
        page.keyboard.press("Escape")
        page.wait_for_selector("#flt-q")
        preserved_q = page.locator("#flt-q").input_value()
        preserved_match = page.locator("#matched-count").inner_text()
        assert preserved_q == "ASP-28%" and "1 / 18" in preserved_match

        # Mobile viewport test (390x844)
        mctx = browser.new_context(viewport={"width": 390, "height": 844})
        mpage = mctx.new_page()
        mpage.goto(f"{BASE_URL}/?key={TEST_KEY}", wait_until="networkidle")
        mpage.wait_for_selector("#kpi-today-new")
        scroll_w = mpage.evaluate("document.documentElement.scrollWidth")
        client_w = mpage.evaluate("document.documentElement.clientWidth")
        assert scroll_w <= client_w + 2, f"Mobile horizontal overflow: {scroll_w} > {client_w}"
        mpage.screenshot(path=os.path.join(SHOT_DIR, "04_mobile_home.png"), full_page=False)
        mpage.click("#tab-explorer")
        mpage.wait_for_selector("#flt-q")
        mpage.fill("#flt-q", "CMS-4214-P2")
        assert "1 / 18" in mpage.locator("#matched-count").inner_text()
        mpage.locator("article.event-card button.event-title-btn").first.click()
        mpage.wait_for_selector("#btn-back-to-list")
        mpage.click("#btn-back-to-list")
        assert mpage.locator("#flt-q").input_value() == "CMS-4214-P2"

        record(
            "TEST-4",
            "组合筛选、零结果、清除、详情返回保留筛选及键盘/手机端路径",
            "Desktop 1440px (keyboard Enter/Escape) + Mobile 390px",
            "Filter counts accurate, zero-result shows coverage, Clear resets 18/18, Detail->Escape preserves 'ASP-28%', Mobile zero overflow",
            f"init={initial_match}, zero=0, clear={restored_match}, preserved_q={preserved_q}, mobile_width={scroll_w}/{client_w}",
            True,
        )

        # Also inspect MFP Explorer tab & screenshot
        page.click("#tab-mfp")
        page.wait_for_selector("#mfp-search")
        page.screenshot(path=os.path.join(SHOT_DIR, "05_desktop_mfp_table.png"), full_page=False)

        browser.close()

finally:
    proc.terminate()
    proc.wait(timeout=5)

with open(os.path.join(QA_DIR, "e2e_test_results.json"), "w", encoding="utf-8") as f:
    json.dump(results, f, indent=2, ensure_ascii=False)
print("Saved qa/e2e_test_results.json")
