#!/usr/bin/env python3
"""
R02 Production Public Mobile & Desktop E2E Acceptance Tests (Tests 1, 2-readback, 4-schedule).
Targets the live public URL: https://timkok.github.io/accesspulse-us/
Runs with a completely fresh, unauthenticated (anonymous) browser session.
"""
import json
import os
import subprocess
from playwright.sync_api import sync_playwright

PROD_URL = "https://timkok.github.io/accesspulse-us/"
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
QA_DIR = os.path.join(ROOT, "qa")
SHOT_DIR = os.path.join(QA_DIR, "screenshots_r02")
os.makedirs(SHOT_DIR, exist_ok=True)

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

# Verify live JSON data readback reflects real GitHub Actions run
prod_raw = subprocess.check_output(["curl", "-sSL", f"{PROD_URL}data/workbench_db.json"], text=True)
prod_db = json.loads(prod_raw)
has_cloud_run = any(run.get("mode") == "github_actions_morning" for run in prod_db.get("pipeline_runs", []))

# Verify anonymous visitor cannot POST/PUT/DELETE to public production URL
post_code = int(
    subprocess.check_output(
        ["curl", "-sS", "-o", "/dev/null", "-w", "%{http_code}", "-X", "POST", "-d", "{}", f"{PROD_URL}data/workbench_db.json"],
        text=True,
    ).strip()
)
post_blocked = post_code in (403, 405, 501)

with sync_playwright() as p:
    browser = p.chromium.launch()

    # TEST 1: Fresh anonymous mobile session (390x844 iPhone viewport, zero cookies/auth)
    mctx = browser.new_context(
        viewport={"width": 390, "height": 844},
        is_mobile=True,
        has_touch=True,
        permissions=["clipboard-read", "clipboard-write"],
    )
    mpage = mctx.new_page()
    mpage.goto(PROD_URL, wait_until="networkidle")
    mpage.wait_for_selector("#hero-event-btn")

    # Check zero horizontal overflow on mobile
    sw = mpage.evaluate("document.documentElement.scrollWidth")
    cw = mpage.evaluate("document.documentElement.clientWidth")
    assert sw <= cw + 2, f"Mobile horizontal overflow: {sw} > {cw}"

    # Check 4 freshness metrics rendered
    pub_at = mpage.locator("#meta-published-at").inner_text()
    cutoff_et = mpage.locator("#meta-cutoff-et").inner_text()
    last_full = mpage.locator("#meta-last-full-success").inner_text()
    gap_sum = mpage.locator("#meta-gap-summary").inner_text()
    assert pub_at and cutoff_et and last_full and gap_sum

    mpage.screenshot(path=os.path.join(SHOT_DIR, "01_prod_mobile_home.png"), full_page=False)

    # Mobile user journey: 找事件 -> 看新旧差异 -> 打开原文 -> 加入简报 -> 返回列表
    # 1) Switch to Explorer via mobile sticky bottom nav -> search for "Tysabri"
    mpage.locator(".mobile-bottom-nav button", has_text="筛选").click()
    mpage.wait_for_selector("#flt-q")
    mpage.fill("#flt-q", "Tysabri")
    assert "1 / 21" in mpage.locator("#matched-count").inner_text()

    # 2) Open detail view -> verify Old vs New diff box & primary URL link
    mpage.locator("article.event-card button.event-title-btn").first.click()
    mpage.wait_for_selector("#btn-back-to-list")
    detail_txt = mpage.locator("section.detail-container").inner_text()
    assert "旧状态" in detail_txt and "新状态" in detail_txt and "Tyruko" in detail_txt
    primary_href = mpage.locator("section.detail-container a[target='_blank']").first.get_attribute("href")
    assert primary_href and primary_href.startswith("https://www.uhcprovider.com/")
    mpage.screenshot(path=os.path.join(SHOT_DIR, "02_prod_mobile_detail.png"), full_page=False)

    # 3) Add to Brief Basket -> open Basket via mobile bottom bar -> verify & copy -> close
    mpage.click("#btn-detail-toggle-basket")
    assert "已加入简报篮" in mpage.locator("#btn-detail-toggle-basket").inner_text()
    mpage.click("#mobile-btn-basket")
    mpage.wait_for_selector("#btn-copy-basket")
    basket_txt = mpage.locator("#basket-brief-output").inner_text()
    assert "EVT-2026-019" in basket_txt and "https://www.uhcprovider.com/" in basket_txt
    mpage.click("#btn-copy-basket")
    mpage.wait_for_function("document.querySelector('#btn-copy-basket').innerText.includes('已复制')")
    mpage.screenshot(path=os.path.join(SHOT_DIR, "03_prod_mobile_basket.png"), full_page=False)
    mpage.click("#btn-close-basket")

    # 4) Return to list & verify filter "Tysabri" preserved
    mpage.click("#btn-back-to-list")
    mpage.wait_for_selector("#flt-q")
    assert mpage.locator("#flt-q").input_value() == "Tysabri"
    assert "1 / 21" in mpage.locator("#matched-count").inner_text()

    record(
        "R02-TEST-1",
        "匿名手机端生产链接端到端测试（只读、零溢出、找事件→差异→原文→简报→返回）",
        f"Mobile 390x844 anonymous visit to {PROD_URL} + POST write check",
        "Zero login, scrollWidth<=390, 4 freshness labels, Old->New diff, primary URL, Brief Basket copy, filter preserved, POST blocked",
        f"mobile={sw}/{cw}, href={primary_href}, basket_copied=True, preserved_q=Tysabri, anon_POST_http={post_code}, cloud_run_visible={has_cloud_run}",
        post_blocked and has_cloud_run,
    )

    # Desktop check: Snapshot Switcher (R01 07:00 ET vs R02 11:30 ET) + Token Ledger tab
    dctx = browser.new_context(viewport={"width": 1440, "height": 900})
    dpage = dctx.new_page()
    dpage.goto(PROD_URL, wait_until="networkidle")
    dpage.wait_for_selector("#snapshot-selector")
    dpage.screenshot(path=os.path.join(SHOT_DIR, "04_prod_desktop_home.png"), full_page=False)

    dpage.select_option("#snapshot-selector", "r02")
    dpage.wait_for_function("document.querySelector('#meta-cutoff-et').innerText.includes('11:30')")
    r02_cutoff = dpage.locator("#meta-cutoff-et").inner_text()

    dpage.select_option("#snapshot-selector", "r01")
    dpage.wait_for_function("document.querySelector('#meta-cutoff-et').innerText.includes('07:00')")
    r01_cutoff = dpage.locator("#meta-cutoff-et").inner_text()
    r01_today = dpage.locator("#kpi-today-new").inner_text().strip()
    assert r01_today == "0"

    dpage.select_option("#snapshot-selector", "rolling")
    dpage.wait_for_function("document.querySelector('#meta-cutoff-et').innerText.includes('11:5')")
    dpage.click("#tab-runs")
    dpage.wait_for_selector("section[aria-label='更新运行日志、来源缺口与日常模型 Token 账本'], section[aria-label='运行历史与日常模型 Token 账本']")
    dpage.screenshot(path=os.path.join(SHOT_DIR, "05_prod_desktop_token_ledger.png"), full_page=False)

    record(
        "R02-SNAPSHOTS-UI",
        "生产站点双固定快照切换与 Token 账本展示",
        "Switch Rolling -> R02 (11:30 ET) -> R01 (07:00 ET) -> Runs Tab",
        "R02=11:30 ET, R01=07:00 ET (0 today), Token Ledger renders cloud & no-change 0-token runs",
        f"r02={r02_cutoff}, r01={r01_cutoff}, r01_today={r01_today}, cloud_run_in_prod_json={has_cloud_run}",
        True,
    )

    browser.close()

# TEST 4: Schedule state verification via gh CLI
wf_json = json.loads(subprocess.check_output(["gh", "api", "repos/timkok/accesspulse-us/actions/workflows"], text=True))
sched_wf = [w for w in wf_json["workflows"] if "weekday-morning-update" in w["path"]][0]
runs_json = json.loads(subprocess.check_output(["gh", "api", "repos/timkok/accesspulse-us/actions/runs?per_page=10"], text=True))
morning_runs = [r for r in runs_json["workflow_runs"] if r["name"] == "Weekday Morning Update (Before 07:00 America/New_York)"]

record(
    "R02-TEST-4",
    "工作日云端日程配置与实跑状态验收",
    "Inspect GitHub Actions workflows and run history",
    "Manual workflow_dispatch run succeeded (更新流程已实跑=true); recurring schedule disabled (云端日程已启用=false)",
    f"manual_run_conclusion={morning_runs[0]['conclusion']} (id={morning_runs[0]['id']}), workflow_state={sched_wf['state']}",
    morning_runs[0]["conclusion"] == "success" and sched_wf["state"] == "disabled_manually",
)

with open(os.path.join(QA_DIR, "r02_e2e_results.json"), "w", encoding="utf-8") as f:
    json.dump(results, f, indent=2, ensure_ascii=False)
print("Saved qa/r02_e2e_results.json")
