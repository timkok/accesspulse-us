import React, { useMemo, useState } from 'react';
import { CmsMfpRecord } from '../types';

interface Props {
  records: CmsMfpRecord[];
}

export const MfpExplorerView: React.FC<Props> = ({ records }) => {
  const [ipayFilter, setIpayFilter] = useState<'all' | '2027' | '2028'>('all');
  const [channelFilter, setChannelFilter] = useState<'all' | 'Part B + Part D' | 'Part D'>('all');
  const [search, setSearch] = useState('');

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return records.filter((r) => {
      if (ipayFilter !== 'all' && r.ipay !== ipayFilter) return false;
      if (channelFilter !== 'all' && r.channel !== channelFilter) return false;
      if (q) {
        const hay = `${r.drug_name} ${r.active_ingredient} ${r.company} ${r.conditions} ${r.hcpcs_code} ${r.lifecycle_flag}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [records, ipayFilter, channelFilter, search]);

  return (
    <section className="panel" aria-label="CMS 谈判药品 MFP 台账">
      <div className="panel-header">
        <div>
          <h2 className="panel-title">IRA Medicare 谈判药品 MFP 台账（IPAY 2027 即将生效 &amp; IPAY 2028 最新公布）</h2>
          <p className="panel-sub">
            直接提取自 CMS 2026-11-25 官方数据文件（CMS_Negotiation_Program_Selected_Drug_List_and_Maximum_Fair_Price_Data_File_20261125.csv）及两期官方 Fact Sheet。
          </p>
        </div>
        <span className="badge badge-blue">匹配 {filtered.length} / {records.length} 条</span>
      </div>

      <div className="filter-grid" style={{ marginBottom: 14 }}>
        <div className="field">
          <label htmlFor="mfp-search">搜索药名 / 成分 / 药企 / HCPCS</label>
          <input
            id="mfp-search"
            type="text"
            placeholder="例：Trulicity, Ozempic, J3380, Deselected..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="mfp-ipay">适用年度 (IPAY)</label>
          <select id="mfp-ipay" value={ipayFilter} onChange={(e) => setIpayFilter(e.target.value as 'all' | '2027' | '2028')}>
            <option value="all">全部 (IPAY 2027 + 2028)</option>
            <option value="2027">IPAY 2027（2027-01-01 生效 · 15 药）</option>
            <option value="2028">IPAY 2028（11/23 公布 · 含 4 Part B / 退选 / 暂停）</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="mfp-channel">Medicare 通道</label>
          <select id="mfp-channel" value={channelFilter} onChange={(e) => setChannelFilter(e.target.value as 'all' | 'Part B + Part D' | 'Part D')}>
            <option value="all">全部通道</option>
            <option value="Part B + Part D">含 Part B (HCPCS)</option>
            <option value="Part D">仅 Part D</option>
          </select>
        </div>
        <div className="field" style={{ display: 'flex', alignItems: 'flex-end' }}>
          <button
            type="button"
            className="btn btn-outline"
            style={{ width: '100%', justifyContent: 'center' }}
            onClick={() => {
              setIpayFilter('all');
              setChannelFilter('all');
              setSearch('');
            }}
          >
            重置台账筛选
          </button>
        </div>
      </div>

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>IPAY</th>
              <th>药品名称 &amp; 药企</th>
              <th>通道 / HCPCS</th>
              <th>2027 30-DES MFP</th>
              <th>2028 30-DES MFP</th>
              <th>基线价 &amp; 降幅</th>
              <th>11/25 CSV 生命周期状态与备注</th>
            </tr>
          </thead>
          <tbody>
            {filtered.map((r) => (
              <tr key={`${r.ipay}-${r.drug_name}`}>
                <td>
                  <span className={`badge ${r.ipay === '2027' ? 'badge-emerald' : 'badge-blue'}`}>IPAY {r.ipay}</span>
                </td>
                <td>
                  <strong>{r.drug_name}</strong>
                  <div style={{ fontSize: '0.77rem', color: 'var(--text-soft)' }}>
                    {r.active_ingredient} · {r.company}
                  </div>
                  <div style={{ fontSize: '0.75rem', color: 'var(--text-muted)' }}>{r.conditions}</div>
                </td>
                <td>
                  <div>{r.channel}</div>
                  {r.hcpcs_code && (
                    <div style={{ fontSize: '0.76rem', color: '#1d4ed8', fontWeight: 600 }}>
                      {r.hcpcs_code} {r.hcpcs_price ? `(${r.hcpcs_price} / ${r.hcpcs_dosage})` : ''}
                    </div>
                  )}
                </td>
                <td><strong>{r.mfp_2027_30des || '—'}</strong></td>
                <td><strong>{r.mfp_2028_30des || '—'}</strong></td>
                <td>
                  <div>{r.baseline_gross_or_wac_30des}</div>
                  <span className="badge badge-slate">{r.headline_discount}</span>
                </td>
                <td>
                  <span className={`badge ${r.lifecycle_flag.includes('Deselected') || r.lifecycle_flag.includes('Court') ? 'badge-rose' : r.lifecycle_flag.includes('Renegotiated') ? 'badge-violet' : 'badge-emerald'}`}>
                    {r.lifecycle_flag}
                  </span>
                  {r.remarks && <div style={{ fontSize: '0.75rem', color: 'var(--text-soft)', marginTop: 4 }}>{r.remarks}</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
};
