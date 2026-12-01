export type Classification =
  | 'new_development'
  | 'substantive_update'
  | 'duplicate_only'
  | 'needs_verification'
  | 'baseline_policy';

export type PolicyStatus =
  | 'finalized'
  | 'proposed'
  | 'effective_today'
  | 'pending_verification'
  | 'court_order_paused'
  | 'withdrawn';

export type EvidenceStrength = 'strong_primary' | 'moderate_corroborated' | 'weak_pending';

export interface EventDates {
  announcement_date: string;
  announcement_date_precision: 'day' | 'month' | 'datetime_et';
  substantive_change_date: string;
  substantive_change_precision: 'day' | 'month' | 'datetime_et';
  effective_date: string | null;
  effective_date_precision: 'day' | 'month' | 'n/a';
  price_applicability_period: string;
  contract_year: string;
  comment_deadline: string | null;
}

export interface AnalysisChain {
  raw_facts: string;
  prior_state: string;
  key_delta: string;
  affected_mechanisms_and_roles: string;
  commercial_implications: string;
  next_verification_steps: string;
}

export interface Uncertainties {
  known_facts: string;
  missing_evidence: string;
  affected_decisions: string;
  next_institution_and_doc: string;
  source_conflict_note: string | null;
}

export interface RevisionItem {
  revision_id: string;
  timestamp_et: string;
  change_type: string;
  summary: string;
  source_id: string;
}

export interface PharmaEvent {
  event_id: string;
  primary_event_id: string;
  title: string;
  title_zh: string;
  summary_2min: string;
  old_state?: string;
  new_state?: string;
  why_now?: string;
  time_uncertainty?: string | null;
  classification: Classification;
  classification_label: string;
  window_bucket: string;
  is_effective_today: boolean;
  is_in_7d_window: boolean;
  is_in_90d_calendar: boolean;
  dates: EventDates;
  policy_status: PolicyStatus;
  policy_status_label: string;
  topics: string[];
  channels: string[];
  impacted_entities: {
    companies: string[];
    products: string[];
    payers: string[];
    roles: string[];
  };
  evidence_strength: EvidenceStrength;
  evidence_strength_label: string;
  commercial_impact_score: number;
  urgency_score: number;
  ranking_rationale: string;
  delta_from_prior_state: string;
  analysis_chain: AnalysisChain;
  uncertainties: Uncertainties;
  merged_duplicate_count: number;
  revision_history: RevisionItem[];
}

export interface ClaimRecord {
  claim_id: string;
  event_id: string;
  claim_text: string;
  epistemic_tag: 'fact' | 'inference' | 'open_question';
  source_id: string;
  institution: string;
  document_title: string;
  published_date: string;
  date_precision: 'day' | 'month';
  locator: string;
  direct_url: string;
  access_status: 'verified_200' | 'waf_403_corroborated' | 'post_cutoff_excluded';
  is_duplicate_reprint: boolean;
}

export interface CmsMfpRecord {
  ipay: string;
  drug_name: string;
  active_ingredient: string;
  company: string;
  channel: string;
  mfp_2027_30des: string;
  mfp_2028_30des: string;
  baseline_gross_or_wac_30des: string;
  headline_discount: string;
  baseline_medicare_spend: string;
  baseline_enrollees: number;
  conditions: string;
  hcpcs_code: string;
  hcpcs_dosage: string;
  hcpcs_price: string;
  lifecycle_flag: string;
  remarks: string;
}

export interface LlmTelemetry {
  verification_mode: string;
  model: string;
  reasoning_effort: string;
  calls: number;
  input_tokens: number | string;
  output_tokens: number | string;
  skipped_steps?: string[];
}

export interface PipelineRun {
  run_id: string;
  started_at_et: string;
  completed_at_et: string;
  published_at_et?: string;
  status: 'success' | 'partial_failure' | 'failed';
  status_label: string;
  mode: string;
  coverage_window: string;
  sources_checked: { name: string; status: string; http: number; note?: string }[];
  events_added: number;
  events_updated: number;
  duplicates_skipped: number;
  today_new_count: number;
  is_frozen_snapshot: boolean;
  llm_telemetry?: LlmTelemetry;
}

export interface WorkbenchPayload {
  meta: {
    product_name: string;
    snapshot_id: string;
    round?: string;
    cutoff_et: string;
    cutoff_utc: string;
    published_at_et?: string;
    seven_day_window_start_et: string;
    seven_day_window_end_et: string;
    ninety_day_window_end_et: string;
    last_full_success_et: string;
    last_run_et: string;
    last_run_status: string;
    gap_summary?: string;
    coverage_note: string;
  };
  events: PharmaEvent[];
  claims: ClaimRecord[];
  cms_mfp_summary: CmsMfpRecord[];
  pipeline_runs: PipelineRun[];
}

export interface FilterState {
  q: string;
  windowScope: 'all' | 'today_new' | 'past_7d' | 'effective_today' | 'upcoming_90d' | 'pre_window';
  classification: string;
  topic: string;
  policyStatus: string;
  evidenceStrength: string;
  company: string;
  product: string;
  payer: string;
  role: string;
  dateFilter: string;
  sortBy: 'priority' | 'impact' | 'urgency' | 'announcement_date' | 'effective_date';
}
