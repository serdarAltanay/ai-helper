import { useEffect, useState } from 'react';
import type { AuditEntry } from '@yonga/protocol';
import { api } from '../api.ts';
import { fmtDateTime } from '../util.ts';
import { IconRefresh } from '../icons.tsx';
import type { Notify } from '../App.tsx';

export function AuditTab({ notify }: { notify: Notify }) {
  const [q, setQ] = useState('');
  const [rows, setRows] = useState<AuditEntry[] | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const t = setTimeout(() => {
      api.admin
        .audit(q)
        .then((r) => !cancelled && setRows(r))
        .catch((err: Error) => !cancelled && notify(err.message, true));
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [q, tick, notify]);

  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>Denetim kaydı</h2>
          <p>Yönetim işlemleri, girişler, reddedilen erişimler ve model kullanımı. Son 500 kayıt gösterilir; saklama süresi yapılandırmadadır.</p>
        </div>
        <div className="row">
          <input className="input" style={{ width: 240 }} placeholder="IP, işlem veya ayrıntı ara" value={q} onChange={(e) => setQ(e.target.value)} />
          <button className="btn icon" title="Yenile" onClick={() => setTick((t) => t + 1)}>
            <IconRefresh />
          </button>
        </div>
      </div>
      <div className="panel">
        <table className="table">
          <thead>
            <tr>
              <th style={{ width: 170 }}>Zaman</th>
              <th style={{ width: 150 }}>IP</th>
              <th style={{ width: 190 }}>İşlem</th>
              <th>Ayrıntı</th>
            </tr>
          </thead>
          <tbody>
            {rows?.map((r) => (
              <tr key={r.id}>
                <td className="mono faint" style={{ fontSize: 12 }}>
                  {fmtDateTime(r.ts)}
                </td>
                <td className="mono" style={{ fontSize: 12.5 }}>
                  {r.ip}
                </td>
                <td>
                  <span className={`badge plain${r.action.includes('red') || r.action.includes('hata') ? ' accent' : ''}`}>{r.action}</span>
                </td>
                <td className="wrap muted" style={{ fontSize: 12.5 }}>
                  {r.detail}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {rows && rows.length === 0 && <div className="table-empty">Kayıt yok.</div>}
      </div>
    </section>
  );
}
