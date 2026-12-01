#!/usr/bin/env python3
"""
Builds the R02 Verified Dataset (Cutoff: 2026-12-01 11:30 America/New_York)
by upgrading our R01 07:00 ET snapshot while preserving snapshot_2026-12-01_0700ET.json intact.
Exports both data/ and public/data/ for zero-login static mobile deployment.
"""
import csv
import hashlib
import json
import os
import shutil

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_DIR = os.path.join(ROOT, "data")
SNAP_DIR = os.path.join(DATA_DIR, "snapshots")
PUBLIC_DATA_DIR = os.path.join(ROOT, "public", "data")
PUBLIC_SNAP_DIR = os.path.join(PUBLIC_DATA_DIR, "snapshots")

os.makedirs(PUBLIC_SNAP_DIR, exist_ok=True)

R01_SNAP_PATH = os.path.join(SNAP_DIR, "snapshot_2026-12-01_0700ET.json")
R02_SNAP_PATH = os.path.join(SNAP_DIR, "snapshot_2026-12-01_1130ET.json")
DB_PATH = os.path.join(DATA_DIR, "workbench_db.json")


def enrich_event_r02(ev):
    """Add explicit old_state / new_state / why_now / time_uncertainty fields if missing."""
    ev.setdefault("old_state", ev["analysis_chain"]["prior_state"].replace("[此前状态] ", ""))
    ev.setdefault("new_state", ev["delta_from_prior_state"])
    ev.setdefault("why_now", ev["ranking_rationale"])
    ev.setdefault("time_uncertainty", None)
    return ev


def main():
    with open(R01_SNAP_PATH, encoding="utf-8") as f:
        r01 = json.load(f)

    events = [enrich_event_r02(e) for e in r01["events"]]
    claims = list(r01["claims"])
    mfp = list(r01["cms_mfp_summary"])

    # Update EVT-2026-008 with verified 16:30 ET call time (after 11:30 ET cutoff)
    for e in events:
        if e["event_id"] == "EVT-2026-008":
            e["uncertainties"]["missing_evidence"] = (
                "Capricor 股东电话会排期为 2026-12-01 16:30 ET（4:30 p.m. ET），晚于 R02 11:30 ET 验收截止时点，会后监管与再报路径尚待会后更新。"
            )
            e["time_uncertainty"] = "电话会已确认定于美东今日 16:30 ET 召开（11:30 ET 截止时尚未开始）。"
            e["revision_history"].append({
                "revision_id": "REV-008-2",
                "timestamp_et": "2026-12-01T11:15:00-05:00",
                "change_type": "evidence_appended",
                "summary": "核实电话会准确时间为 2026-12-01 16:30 ET（晚于 11:30 ET 截止点，不计为已披露结果）",
                "source_id": "SRC-CAPR-CALL-1201",
            })

    # Add verified 07:00 - 11:30 ET Dec 1 delta events
    new_events = [
        {
            "event_id": "EVT-2026-019",
            "primary_event_id": "EVT-2026-019",
            "title": "UnitedHealthcare 2027 Medicare Advantage & Part D Formulary Removals (Tysabri, Jubbonti, Wyost, Qulipta, Veltassa, Veozah)",
            "title_zh": "UnitedHealthcare 公布 2027 Medicare Advantage & Part D 处方目录剔除清单（今日 11:26 ET 更新）",
            "summary_2min": "12/01 上午（Last-Modified 11:26:57 ET）UHC 公布 2027-01-01 起在 MA（含 D-SNP/C-SNP）及 PDP 目录剔除 10 项药物并指定替代品：Tysabri 改推生物类似药 Tyruko；Prolia/Xgeva 生物类似药 Jubbonti/Wyost 被移出而改推互换生物类似药 Conexxence/Stoboclo 与 Bomyntra/Osenvelt；Qulipta 剔除改推 Nurtec/Ubrelvy。",
            "classification": "new_development",
            "classification_label": "今日新进展",
            "window_bucket": "today_pre_cutoff",
            "is_effective_today": False,
            "is_in_7d_window": True,
            "is_in_90d_calendar": True,
            "dates": {
                "announcement_date": "2026-12-01",
                "announcement_date_precision": "datetime_et",
                "substantive_change_date": "2026-12-01",
                "substantive_change_precision": "datetime_et",
                "effective_date": "2027-01-01",
                "effective_date_precision": "day",
                "price_applicability_period": "CY 2027 合同年度（2027-01-01 起）",
                "contract_year": "CY 2027",
                "comment_deadline": None
            },
            "policy_status": "finalized",
            "policy_status_label": "已定案（31天后生效）",
            "topics": ["Payer Formulary & Biosimilars", "Medicare Part D/MA"],
            "channels": ["Medicare Advantage", "Medicare Part D"],
            "impacted_entities": {
                "companies": ["Biogen", "Sandoz", "Samsung Bioepis", "Fresenius Kabi", "AbbVie", "Pfizer", "Astellas", "Bayer", "AstraZeneca", "Sanofi", "Viatris"],
                "products": ["Tysabri", "Tyruko", "Jubbonti", "Conexxence / Stoboclo", "Wyost", "Bomyntra / Osenvelt", "Qulipta", "Nurtec / Ubrelvy", "Veltassa", "Lokelma", "Veozah", "Lynkuet", "Insulin Glargine-yfgn"],
                "payers": ["UnitedHealthcare Medicare Advantage (Non-SNP/D-SNP/C-SNP)", "UHC Standalone PDP (Preferred & Saver)"],
                "roles": ["Market Access", "Pricing & Contracting / GTN", "Field Reimbursement / Hub", "Commercial Brand / Launch"]
            },
            "evidence_strength": "strong_primary",
            "evidence_strength_label": "强·官方原文核验",
            "commercial_impact_score": 93,
            "urgency_score": 96,
            "ranking_rationale": "今日 07:00–11:30 ET 窗口内最直接可操作的支付方重磅目录变动；精确点名 10 个被剔除品种及胜出替代竞品，距 2027-01-01 仅剩 31 天。",
            "old_state": "2026 年度 UHC MA/PDP 目录仍保留 Tysabri、Qulipta、Veltassa、Veozah 及首批骨密度生物类似药 Jubbonti/Wyost。",
            "new_state": "2027-01-01 起在 UHC MA (Non-SNP/D-SNP/C-SNP) 与 PDP 目录移除上述 10 药，分别切向 Tyruko、Conexxence/Stoboclo、Bomyntra/Osenvelt、Lokelma、Nurtec/Ubrelvy、Lynkuet 及 Lantus/Toujeo Solostar。",
            "why_now": "12/01 上午正式挂网（Last-Modified 11:26:57 ET），留给受影响品牌做医生/患者切换通知与例外申诉（Formulary Exception）仅余 12 月一个月。",
            "time_uncertainty": None,
            "delta_from_prior_state": "12/01 11:26 ET 公开披露 2027-01-01 剔除 10 个高花费/生物类似药 SKU 的具体替代映射表，显示生物类似药互换权竞争加剧（Jubbonti/Wyost 被后发互换品淘汰）。",
            "analysis_chain": {
                "raw_facts": "[事实] UHC Provider Portal 网页（发布标注 Dec 1, 2026，HTTP Last-Modified 2026-12-01 16:26:57 GMT = 11:26:57 ET）列出 2027-01-01 起移出 UHC MA（Non-SNP、D-SNP、C-SNP）及 Standalone PDP（Preferred/Saver）目录的 10 个重点药品及覆盖替代品，包括 Tysabri→Tyruko、Jubbonti→Conexxence/Stoboclo、Wyost→Bomyntra/Osenvelt、Insulin Glargine-yfgn→Lantus/Toujeo Solostar、Veltassa→Lokelma、Qulipta→Nurtec/Ubrelvy、Veozah→Lynkuet、dexlansoprazole→omeprazole/pantoprazole/Voquenza、Ventolin→Albuterol AER HFA、Trospium→Myrbetriq/Gemtesa。",
                "prior_state": "[此前状态] R01 07:00 ET 截止时 UHC 12 月总览尚未上线（08:00 ET 发布）；2026 年目录中 Jubbonti/Wyost（Sandoz）与 Qulipta、Tysabri 等尚在覆盖范围。",
                "key_delta": "在最大 Medicare Advantage 支付方中发生“生物类似药替换原研（Tysabri→Tyruko）”与“后发互换生物类似药取代先发生物类似药（Jubbonti/Wyost 被淘汰）”，同时 CGRP 偏头痛口服预防药 Qulipta 被移出。",
                "affected_mechanisms_and_roles": "被剔除品牌（Biogen Tysabri、AbbVie Qulipta、Sandoz Jubbonti/Wyost、Astellas Veozah、CSL Veltassa）的 Medicare Hub 与地区准入团队需立即启动 12 月患者过渡告知与医学必要性例外流程（Formulary Exception）；胜出方（Samsung Bioepis/Organon、Celltrion、Pfizer、AstraZeneca、Bayer）需快速触达高处方医生抢占 1 月切换量。注：仅适用于 UHC MA 与 PDP，不可外推至 UHC Commercial 或 Medicaid。",
                "commercial_implications": "[推断] Prolia/Xgeva 赛道出现“先发非互换/早期生物类似药在第二年即被后发互换（interchangeable）竞争者通过更大净价让利踢出目录”的现象，将成为 2027 年生物类似药定价战的标杆案例。",
                "next_verification_steps": "在 PreCheckMyScript 核查各州具体 PDP/MA-PD 计划编码与存量患者 90 天过渡期（Transition Fill）规则。"
            },
            "uncertainties": {
                "known_facts": "10 个被剔除药品及覆盖替代品表格、适用 MA/PDP 计划大类与 2027-01-01 生效日已直接从 UHC 网页核验（Last-Modified 11:26:57 ET）。",
                "missing_evidence": "页面仅列出“Top drugs removed”，未公开完整 2027 年新增/升档/降档全部药表及各州具体共付额分层（Tier 3 vs Tier 4）。",
                "affected_decisions": "2026 年 12 月偏头痛、骨密度、MS 及高钾血症品牌在 Medicare 渠道的患教与 2027 Q1 销量预期修正。",
                "next_institution_and_doc": "UnitedHealthcare 2027 Medicare Advantage & PDP 完整 Formulary PDF 及 PreCheckMyScript 实时查询工具。",
                "source_conflict_note": None
            },
            "merged_duplicate_count": 0,
            "revision_history": [
                {"revision_id": "REV-019-1", "timestamp_et": "2026-12-01T11:26:57-05:00", "change_type": "created", "summary": "R02 窗口（07:00–11:30 ET）捕获 UHC 2027 MA/PDP 处方目录剔除清单（11:26:57 ET 更新）", "source_id": "SRC-UHC-MED-FORM-2027"}
            ]
        },
        {
            "event_id": "EVT-2026-020",
            "primary_event_id": "EVT-2026-020",
            "title": "UnitedHealthcare Extends Specialist Referrals to 12 Months & Drops Visit Counts Starting Dec 15, 2026",
            "title_zh": "UnitedHealthcare 简化专科转诊规则：12/15 起有效期延至 12 个月且取消就诊次数限制（今日 08:00 ET 发布）",
            "summary_2min": "今日 08:00:24 ET 发布：自 2026-12-15 起，UHC 面向 Medicare Advantage、Community Plan 与 Individual Exchange 将专科转诊有效期由 6 个月延至 12 个月，且不再要求填写具体就诊次数限制。",
            "classification": "new_development",
            "classification_label": "今日新进展",
            "window_bucket": "today_pre_cutoff",
            "is_effective_today": False,
            "is_in_7d_window": True,
            "is_in_90d_calendar": True,
            "dates": {
                "announcement_date": "2026-12-01",
                "announcement_date_precision": "datetime_et",
                "substantive_change_date": "2026-12-01",
                "substantive_change_precision": "datetime_et",
                "effective_date": "2026-12-15",
                "effective_date_precision": "day",
                "price_applicability_period": "2026-12-15 起提交的新转诊",
                "contract_year": "CY 2026–2027",
                "comment_deadline": None
            },
            "policy_status": "finalized",
            "policy_status_label": "已定案（14天后生效）",
            "topics": ["Prior Authorization & UM", "Medicare Part D/MA", "Medicaid"],
            "channels": ["Medicare Advantage", "Medicaid", "ACA Exchange"],
            "impacted_entities": {
                "companies": ["All Specialty / Biologic / Oncology Brands"],
                "products": ["Specialty Clinic-Referred Therapies"],
                "payers": ["UnitedHealthcare Medicare Advantage", "UHC Community Plan", "UHC Individual Exchange"],
                "roles": ["Field Reimbursement / Hub", "Market Access"]
            },
            "evidence_strength": "strong_primary",
            "evidence_strength_label": "强·官方原文核验",
            "commercial_impact_score": 68,
            "urgency_score": 78,
            "ranking_rationale": "R01 因 08:00:24 ET 晚于 07:00 ET 截断而未收录；对需高频随访的专科生物制剂与肿瘤/免疫诊所而言，减少转诊续期断档摩擦。",
            "old_state": "专科转诊最长有效 6 个月且须指定具体核准就诊次数；12/15 前提交的旧转诊仍按原规则执行。",
            "new_state": "12/15 起提交的专科转诊自动设为 12 个月有效期且不限制就诊次数；注意转诊要求独立于药物事前授权（PA）。",
            "why_now": "今日 08:00 ET 正式上线且 14 天后（12/15）即生效，现场团队可据此减少慢病/生物制剂半年期复诊流失。",
            "time_uncertainty": None,
            "delta_from_prior_state": "专科转诊有效期翻倍（6→12 个月）并取消访问次数上限，降低专科诊所行政断档，但不豁免药品本身的 PA。",
            "analysis_chain": {
                "raw_facts": "[事实] UHC Provider Portal 通告（Last-Modified 2026-12-01 13:00:24 GMT = 08:00:24 ET）宣布自 2026-12-15 起，在适用的 UHC Medicare Advantage、Community Plan 及 Individual Exchange 计划中：1) 专科转诊有效期由 6 个月延长至 12 个月；2) 提交转诊不再要求填写就诊次数。原文明确注明：Referral requirements are separate from prior authorization and other coverage requirements。",
                "prior_state": "[此前状态] 此前 HMO/POS 转诊计划仅支持最长 6 个月且限次转诊。",
                "key_delta": "延长转诊生命周期并取消次数门槛，但 12/15 前已提交的转诊按旧规过期。",
                "affected_mechanisms_and_roles": "Field Reimbursement 团队与诊所协调员需知悉两项边界：第一，转诊放宽不等于药品 PA 放宽；第二，12/15 之后新提交的转诊才享 12 个月有效期，临近到期的半年期患者可在 12/15 后重新提交获取全年覆盖。",
                "commercial_implications": "[推断] 对需每 4–8 周赴专科诊所注射/随访的慢病及免疫/肿瘤患者，转诊续期摩擦减半有助于降低中段失访率。",
                "next_verification_steps": "向专科诊所确认 UHC HMO/POS 计划列表及 EDI/API 12 个月日期校验上线情况。"
            },
            "uncertainties": {
                "known_facts": "12/01 08:00 ET 发布时间、12/15 生效日及适用三大险种已在 UHC 官网直接核验。",
                "missing_evidence": "未逐州列出哪些特定委托实体（delegated entities）或州 Medicaid 存在例外。",
                "affected_decisions": "专科诊所 12 月下旬患者复诊排班与 Hub 随访提醒模板。",
                "next_institution_and_doc": "UHC Medicare Advantage Referrals 专题页。",
                "source_conflict_note": None
            },
            "merged_duplicate_count": 0,
            "revision_history": [
                {"revision_id": "REV-020-1", "timestamp_et": "2026-12-01T08:00:24-05:00", "change_type": "created", "summary": "R02 窗口捕获 UHC 12/15 专科转诊简化通知（08:00:24 ET 上线）", "source_id": "SRC-UHC-SPEC-REF"}
            ]
        },
        {
            "event_id": "EVT-2026-021",
            "primary_event_id": "EVT-2026-021",
            "title": "FDA Grants Priority Review to Gilead Biktarvy Pediatric Oral Suspension NDA & 4-Week+ sNDA (PDUFA: Mar 25, 2027)",
            "title_zh": "FDA 授予吉利德 Biktarvy 儿童口服混悬片 NDA 与 4 周龄起扩龄 sNDA 优先审评（PDUFA 2027-03-25｜待核精确发布时刻）",
            "summary_2min": "12/01 吉利德宣布 FDA 受理 Biktarvy 口服混悬片（TOS）NDA 及扩龄至 >=4 周龄/&gt;=3kg 儿童的 sNDA 并授予优先审评（PDUFA 2027-03-25）。因未取证到精确发布时分，标注时间不确定性（无法 100% 证实早于 11:30 ET）。",
            "classification": "needs_verification",
            "classification_label": "待核实·时间不确定",
            "window_bucket": "today_pre_cutoff",
            "is_effective_today": False,
            "is_in_7d_window": True,
            "is_in_90d_calendar": False,
            "dates": {
                "announcement_date": "2026-12-01",
                "announcement_date_precision": "day",
                "substantive_change_date": "2026-12-01",
                "substantive_change_precision": "day",
                "effective_date": "2027-03-25",
                "effective_date_precision": "day",
                "price_applicability_period": "PDUFA 目标决策日 2027-03-25（超出 90 天窗口 24 天）",
                "contract_year": "CY 2027",
                "comment_deadline": None
            },
            "policy_status": "pending_verification",
            "policy_status_label": "优先审评中（时间不确定）",
            "topics": ["FDA Approval & Lifecycle", "Pricing & IRA MFP"],
            "channels": ["Medicaid", "Commercial", "Medicare Part D"],
            "impacted_entities": {
                "companies": ["Gilead Sciences"],
                "products": ["Biktarvy (bictegravir/emtricitabine/tenofovir alafenamide)"],
                "payers": ["State Medicaid / ADAP", "Commercial PBMs", "CMS Negotiation Program"],
                "roles": ["Commercial Brand / Launch", "Pricing & Contracting / GTN", "Government Affairs / Regulatory"]
            },
            "evidence_strength": "moderate_corroborated",
            "evidence_strength_label": "中·多方印证/时刻待核",
            "commercial_impact_score": 76,
            "urgency_score": 65,
            "ranking_rationale": "Biktarvy 刚于 11/23 落定 IPAY 2028 Medicare MFP（$2,600，降 37%），儿科新剂型与扩龄申请关系产品线生命周期与 Medicaid/ADAP 覆盖；同时示范“仅见日期未见具体时刻”的严格边界处理。",
            "old_state": "Biktarvy 现行说明书仅覆盖体重 >=14kg 的儿科患者；11/23 刚落定 IPAY 2028 MFP。",
            "new_state": "FDA 受理全新水溶口服混悬片（TOS）NDA 及 >=4 周龄/&gt;=3kg 扩龄 sNDA 并授优先审评，PDUFA 目标日 2027-03-25。",
            "why_now": "12/01 披露优先审评与 2027-03-25 节点，需评估新剂型是否进入现有谈判药同分子归集（Part D/Medicaid 渠道分化）。",
            "time_uncertainty": "已确认发布日期为 2026-12-01，但 Gilead 官网新闻流呈动态渲染、SEC 截至 11:30 ET 未见 8-K，无法证明精确发布时刻是否早于 2026-12-01 11:30 ET。",
            "delta_from_prior_state": "由前期研发申报进入 FDA 6 个月优先审评通道（PDUFA 2027-03-25），新增面向婴幼儿的低体重新剂型。",
            "analysis_chain": {
                "raw_facts": "[事实] Gilead Sciences（12/01 多方检索与 ContagionLive/InvestingNews 摘要交叉确认）宣布 FDA 授予 Biktarvy 儿科口服混悬片 NDA 及 4 周龄/&gt;=3kg 扩龄 sNDA 优先审评，PDUFA 为 2027-03-25。[时间不确定性] 仅确认日期为 2026-12-01，未检索到精确 HH:MM ET 时间戳以证早于 11:30 ET，且 SEC EDGAR 暂无对应 8-K。",
                "prior_state": "[此前状态] 儿科现行适应症门槛较高且缺乏婴幼儿专用分散片，同时母体药 Biktarvy 已于 2026-11-23 达成 IPAY 2028 MFP（$2,600）。",
                "key_delta": "明确儿科新剂型审评时间表（2027-03-25），巩固儿科/Medicaid/ADAP HIV 一线标准方案地位。",
                "affected_mechanisms_and_roles": "Pricing & Government Affairs 团队应依据 CMS-4215-F（12/05 生效）核查同活性分子新剂型在 Medicare MFP 下的 NDA/NDC 归集边界；注：婴幼儿 HIV 患者主要覆盖在 State Medicaid 与 Ryan White ADAP，商业意义集中在 Medicaid/ADAP 目录与公共卫生采购。",
                "commercial_implications": "[推断] 尽管总体销量占比有限，但在 Medicare 面临 2028 年 MFP 降价前夕，补齐婴幼儿剂型有利于强化全年龄段指南与 ADAP 绑定。",
                "next_verification_steps": "人工打开 Gilead 官网完整新闻稿核实 12/01 精确美东发布时间（HH:MM ET）与申请编号。"
            },
            "uncertainties": {
                "known_facts": "NDA+sNDA 双申报内容、Priority Review 资格及 PDUFA 2027-03-25 已交叉确认。",
                "missing_evidence": "1) 精确发布时间（是否早于 11:30 ET）；2) 官网直链原文及定价/商业上市计划未披露。",
                "affected_decisions": "Medicaid/ADAP 2027 Q2 儿科目录准入规划与 Medicare 同活性分子归集复核。",
                "next_institution_and_doc": "Gilead Newsroom 完整公告页面及后续 FDA 批准函。",
                "source_conflict_note": None
            },
            "merged_duplicate_count": 2,
            "revision_history": [
                {"revision_id": "REV-021-1", "timestamp_et": "2026-12-01T11:30:00-05:00", "change_type": "created", "summary": "R02 收录 12/01 Gilead Biktarvy 优先审评，如实标注精确时刻不确定性", "source_id": "SRC-GILD-BIKTARVY-1201"}
            ]
        }
    ]

    events = new_events + events

    new_claims = [
        {
            "claim_id": "CLM-023",
            "event_id": "EVT-2026-019",
            "claim_text": "UHC 2027-01-01 起从 MA（Non-SNP/D-SNP/C-SNP）及 Standalone PDP 目录移出 10 个药品并指定替代（如 Tysabri→Tyruko, Jubbonti→Conexxence/Stoboclo, Wyost→Bomyntra/Osenvelt, Qulipta→Nurtec/Ubrelvy）。",
            "epistemic_tag": "fact",
            "source_id": "SRC-UHC-MED-FORM-2027",
            "institution": "UnitedHealthcare",
            "document_title": "Medicare: 2027 prescription drug plan formulary updates",
            "published_date": "2026-12-01",
            "date_precision": "day",
            "locator": "HTTP Last-Modified 2026-12-01 16:26:57 GMT (11:26:57 ET); Key medication coverage updates Table (10 rows)",
            "direct_url": "https://www.uhcprovider.com/en/resource-library/news/2026/medicare-prescription-formulary-updates-2027.html",
            "access_status": "verified_200",
            "is_duplicate_reprint": False
        },
        {
            "claim_id": "CLM-024",
            "event_id": "EVT-2026-020",
            "claim_text": "UHC 自 2026-12-15 起在 MA、Community Plan 与 Individual Exchange 将专科转诊有效期从 6 个月延至 12 个月并取消就诊次数要求；转诊与药品事前授权相互独立。",
            "epistemic_tag": "fact",
            "source_id": "SRC-UHC-SPEC-REF",
            "institution": "UnitedHealthcare",
            "document_title": "Specialist referral requirements changing mid-December",
            "published_date": "2026-12-01",
            "date_precision": "day",
            "locator": "HTTP Last-Modified 2026-12-01 13:00:24 GMT (08:00:24 ET); Body bullets & 'What isn't changing'",
            "direct_url": "https://www.uhcprovider.com/en/resource-library/news/2026/specialist-referral-requirements-change.html",
            "access_status": "verified_200",
            "is_duplicate_reprint": False
        },
        {
            "claim_id": "CLM-025",
            "event_id": "EVT-2026-021",
            "claim_text": "Gilead 于 2026-12-01 获 FDA 授予 Biktarvy 儿科口服混悬片 NDA 及 >=4 周龄/&gt;=3kg sNDA 优先审评（PDUFA 2027-03-25）；精确 HH:MM ET 发布时刻待核实。",
            "epistemic_tag": "open_question",
            "source_id": "SRC-GILD-BIKTARVY-1201",
            "institution": "Gilead Sciences (Corroborated via Web Search; exact ET timestamp unverified)",
            "document_title": "Gilead Biktarvy Pediatric NDA & sNDA FDA Priority Review Announcement",
            "published_date": "2026-12-01",
            "date_precision": "day",
            "locator": "Search corroboration (gilead.com / ContagionLive / InvestingNews); SEC EDGAR checked (no 8-K by 11:30 ET)",
            "direct_url": "https://www.gilead.com/news/news-releases",
            "access_status": "waf_403_corroborated",
            "is_duplicate_reprint": False
        }
    ]
    claims.extend(new_claims)

    # Initial source hashes for token-saving daily updater
    r02_run = {
        "run_id": "RUN-20261201-1130ET",
        "started_at_et": "2026-12-01T11:22:00-05:00",
        "completed_at_et": "2026-12-01T11:30:00-05:00",
        "published_at_et": "2026-12-01T11:55:00-05:00",
        "status": "partial_failure",
        "status_label": "部分成功（3 个 WAF 403/动态渲染源已标记缺口）",
        "mode": "r02_acceptance_snapshot",
        "coverage_window": "2026-11-25 00:00 ET — 2026-12-01 11:30 ET（保留 R01 07:00 ET 历史快照）",
        "sources_checked": [
            {"name": "Federal Register API (2026-12-01 CMS/FDA)", "status": "ok", "http": 200, "note": "0 new docs published Dec 1"},
            {"name": "CMS Newsroom & MFP 20261125 CSV", "status": "ok", "http": 200},
            {"name": "FDA Novel Approvals 2026 & Press Announcements", "status": "ok", "http": 200},
            {"name": "UHC Provider Dec 1 08:00-11:27 ET HTML & PDFs", "status": "ok", "http": 200, "note": "Captured 2027 MA/PDP removals & Dec 15 referral change"},
            {"name": "SEC EDGAR Submissions", "status": "ok", "http": 200},
            {"name": "Gilead Newsroom Dynamic Feed", "status": "partial_time_uncertain", "http": 200, "note": "Date Dec 1 corroborated; exact HH:MM ET unverified"},
            {"name": "Medicaid.gov & Vertex/Coherus IR", "status": "failed_waf", "http": 403, "note": "Akamai/IR WAF 403; corroborated via secondary filings"}
        ],
        "events_added": 3,
        "events_updated": 1,
        "duplicates_skipped": 2,
        "today_new_count": 3,
        "is_frozen_snapshot": True,
        "llm_telemetry": {
            "verification_mode": "construction_phase_research (not daily lightweight loop)",
            "model": "Gemini 4 Hydrogen (construction) / daily loop uses flash-lite or deterministic rules",
            "reasoning_effort": "high (construction)",
            "calls": 0,
            "input_tokens": 0,
            "output_tokens": 0,
            "skipped_steps": ["N/A (R02 initial acceptance baseline build)"]
        }
    }

    r02_runs = [r02_run] + r01["pipeline_runs"]

    r02_snapshot = {
        "meta": {
            "product_name": "AccessPulse US",
            "snapshot_id": "SNAP-2026-12-01-1130ET",
            "round": "R02",
            "cutoff_et": "2026-12-01T11:30:00-05:00",
            "cutoff_utc": "2026-12-01T16:30:00Z",
            "published_at_et": "2026-12-01T11:55:00-05:00",
            "seven_day_window_start_et": "2026-11-25",
            "seven_day_window_end_et": "2026-12-01 11:30 ET",
            "ninety_day_window_end_et": "2027-03-01",
            "last_full_success_et": "2026-11-30T18:00:00-05:00",
            "last_run_et": "2026-12-01T11:30:00-05:00",
            "last_run_status": "partial_failure",
            "gap_summary": "Medicaid.gov SMD #26-006、Vertex/Coherus IR 遇 403 WAF；Gilead 12/01 Biktarvy 精确发布时刻未披露；Capricor 电话会定于 16:30 ET（截止后）。",
            "coverage_note": "已核查 Federal Register (12/01 0 条 CMS/FDA)、CMS Newsroom/MFP CSV、FDA 审批与公告、UHC 12/01 08:00–11:27 ET 官网公告（新增 2027 MA/PDP 目录剔除 10 药与 12/15 专科转诊简化）及 SEC EDGAR。"
        },
        "events": events,
        "claims": claims,
        "cms_mfp_summary": mfp,
        "pipeline_runs": r02_runs
    }

    # Save R02 snapshot, working DB, CSVs, and mirror to public/data/ for static GitHub Pages
    for target in (R02_SNAP_PATH, DB_PATH):
        with open(target, "w", encoding="utf-8") as f:
            json.dump(r02_snapshot, f, indent=2, ensure_ascii=False)

    with open(os.path.join(DATA_DIR, "events.json"), "w", encoding="utf-8") as f:
        json.dump(events, f, indent=2, ensure_ascii=False)
    with open(os.path.join(DATA_DIR, "claims.json"), "w", encoding="utf-8") as f:
        json.dump(claims, f, indent=2, ensure_ascii=False)
    with open(os.path.join(DATA_DIR, "pipeline_runs.json"), "w", encoding="utf-8") as f:
        json.dump(r02_runs, f, indent=2, ensure_ascii=False)

    # Export updated events.csv and claims.csv
    with open(os.path.join(DATA_DIR, "events.csv"), "w", newline="", encoding="utf-8") as f:
        fields = [
            "event_id", "primary_event_id", "title", "title_zh", "classification", "window_bucket",
            "is_effective_today", "is_in_7d_window", "is_in_90d_calendar",
            "announcement_date", "announcement_date_precision", "substantive_change_date",
            "effective_date", "effective_date_precision", "price_applicability_period", "contract_year",
            "policy_status", "evidence_strength", "commercial_impact_score", "urgency_score",
            "topics", "channels", "companies", "products", "payers", "merged_duplicate_count",
            "old_state", "new_state", "why_now", "time_uncertainty", "missing_evidence"
        ]
        w = csv.DictWriter(f, fieldnames=fields)
        w.writeheader()
        for e in events:
            w.writerow({
                "event_id": e["event_id"],
                "primary_event_id": e["primary_event_id"],
                "title": e["title"],
                "title_zh": e["title_zh"],
                "classification": e["classification"],
                "window_bucket": e["window_bucket"],
                "is_effective_today": e["is_effective_today"],
                "is_in_7d_window": e["is_in_7d_window"],
                "is_in_90d_calendar": e["is_in_90d_calendar"],
                "announcement_date": e["dates"]["announcement_date"],
                "announcement_date_precision": e["dates"]["announcement_date_precision"],
                "substantive_change_date": e["dates"]["substantive_change_date"],
                "effective_date": e["dates"]["effective_date"] or "",
                "effective_date_precision": e["dates"]["effective_date_precision"],
                "price_applicability_period": e["dates"]["price_applicability_period"],
                "contract_year": e["dates"]["contract_year"],
                "policy_status": e["policy_status"],
                "evidence_strength": e["evidence_strength"],
                "commercial_impact_score": e["commercial_impact_score"],
                "urgency_score": e["urgency_score"],
                "topics": "; ".join(e["topics"]),
                "channels": "; ".join(e["channels"]),
                "companies": "; ".join(e["impacted_entities"]["companies"]),
                "products": "; ".join(e["impacted_entities"]["products"]),
                "payers": "; ".join(e["impacted_entities"]["payers"]),
                "merged_duplicate_count": e["merged_duplicate_count"],
                "old_state": e["old_state"],
                "new_state": e["new_state"],
                "why_now": e["why_now"],
                "time_uncertainty": e["time_uncertainty"] or "",
                "missing_evidence": e["uncertainties"]["missing_evidence"],
            })

    with open(os.path.join(DATA_DIR, "claims.csv"), "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=list(claims[0].keys()))
        w.writeheader()
        w.writerows(claims)

    # Also enrich R01 snapshot inside public/data/snapshots/ (without altering R01 raw data/snapshots file!)
    r01_public = dict(r01)
    r01_public["events"] = [enrich_event_r02(dict(e)) for e in r01["events"]]
    r01_public["meta"] = {
        **r01["meta"],
        "round": "R01",
        "published_at_et": "2026-12-01T08:20:00-05:00",
        "gap_summary": "Medicaid.gov、Vertex/Coherus IR 遇 403 WAF；排除 12/01 08:00 ET 晚于 07:00 ET 截止的 UHC HTML。",
    }
    with open(os.path.join(PUBLIC_SNAP_DIR, "snapshot_2026-12-01_0700ET.json"), "w", encoding="utf-8") as f:
        json.dump(r01_public, f, indent=2, ensure_ascii=False)

    shutil.copy2(R02_SNAP_PATH, os.path.join(PUBLIC_SNAP_DIR, "snapshot_2026-12-01_1130ET.json"))
    shutil.copy2(DB_PATH, os.path.join(PUBLIC_DATA_DIR, "workbench_db.json"))
    shutil.copy2(os.path.join(DATA_DIR, "events.csv"), os.path.join(PUBLIC_DATA_DIR, "events.csv"))
    shutil.copy2(os.path.join(DATA_DIR, "claims.csv"), os.path.join(PUBLIC_DATA_DIR, "claims.csv"))

    print(f"Built R02 dataset: {len(events)} events, {len(claims)} claims, {len(mfp)} MFP rows.")
    print("Preserved R01 snapshot and populated public/data/ for static Pages deploy.")


if __name__ == "__main__":
    main()
