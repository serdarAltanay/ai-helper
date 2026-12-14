import { useCallback, useEffect, useState, type FormEvent } from 'react';
import type { AllowedIp, Me, Role } from '@yonga/protocol';
import { api } from '../api.ts';
import { fmtDateTime } from '../util.ts';
import { IconTrash } from '../icons.tsx';
import type { Notify } from '../App.tsx';

export function AccessTab({ me, notify }: { me: Me; notify: Notify }) {
  const [ips, setIps] = useState<AllowedIp[] | null>(null);
  const [address, setAddress] = useState('');
  const [label, setLabel] = useState('');
  const [role, setRole] = useState<Role>('user');
  const [armed, setArmed] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      setIps(await api.admin.ips());
    } catch (err) {
      notify((err as Error).message, true);
    }
  }, [notify]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (armed === null) return;
    const t = setTimeout(() => setArmed(null), 3000);
    return () => clearTimeout(t);
  }, [armed]);

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await api.admin.addIp({ address, label, role });
      notify(`${address} eklendi.`);
      setAddress('');
      setLabel('');
      await load();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function update(ip: AllowedIp, patch: Partial<{ role: Role; enabled: boolean }>) {
    try {
      await api.admin.updateIp(ip.id, patch);
      await load();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  async function remove(ip: AllowedIp) {
    if (armed !== ip.id) return setArmed(ip.id);
    setArmed(null);
    try {
      await api.admin.deleteIp(ip.id);
      notify(`${ip.address} silindi.`);
      await load();
    } catch (err) {
      notify((err as Error).message, true);
    }
  }

  return (
    <section className="section">
      <div className="section-head">
        <div>
          <h2>IP izin listesi</h2>
          <p>
            Yalnızca bu listedeki adresler sisteme erişebilir. Tek adres (<span className="mono">10.0.0.12</span>) veya ağ bloğu (
            <span className="mono">10.0.0.0/24</span>) girilebilir. Yönetici rolü yönetim paneline girişe izin verir; panel ayrıca
            parola ister. Bu sunucunun kendisi (localhost) her zaman yöneticidir.
          </p>
        </div>
        <span className="badge plain nowrap">Bu bilgisayar: {me.ip}</span>
      </div>

      <div className="panel">
        <form className="form-row" onSubmit={add}>
          <div className="field">
            <span className="label">Adres / CIDR</span>
            <input className="input mono" style={{ width: 200 }} placeholder="192.168.1.25" value={address} onChange={(e) => setAddress(e.target.value)} />
          </div>
          <div className="field grow">
            <span className="label">Etiket</span>
            <input className="input" placeholder="ör. Ahmet — geliştirme PC" value={label} onChange={(e) => setLabel(e.target.value)} />
          </div>
          <div className="field">
            <span className="label">Rol</span>
            <select className="select" value={role} onChange={(e) => setRole(e.target.value as Role)}>
              <option value="user">Kullanıcı</option>
              <option value="admin">Yönetici</option>
            </select>
          </div>
          <button className="btn primary" disabled={!address.trim()}>
            Ekle
          </button>
        </form>

        <table className="table">
          <thead>
            <tr>
              <th>Adres</th>
              <th>Etiket</th>
              <th>Rol</th>
              <th>Etkin</th>
              <th>Eklenme</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {ips?.map((ip) => (
              <tr key={ip.id} style={ip.enabled ? undefined : { opacity: 0.55 }}>
                <td className="mono">{ip.address}</td>
                <td className="wrap">{ip.label || <span className="faint">—</span>}</td>
                <td>
                  <select className="select" style={{ height: 26, fontSize: 12 }} value={ip.role} onChange={(e) => void update(ip, { role: e.target.value as Role })}>
                    <option value="user">Kullanıcı</option>
                    <option value="admin">Yönetici</option>
                  </select>
                </td>
                <td>
                  <button
                    className={`toggle${ip.enabled ? ' on' : ''}`}
                    aria-pressed={ip.enabled}
                    title={ip.enabled ? 'Devre dışı bırak' : 'Etkinleştir'}
                    onClick={() => void update(ip, { enabled: !ip.enabled })}
                  />
                </td>
                <td className="mono faint" style={{ fontSize: 12 }}>
                  {fmtDateTime(ip.createdAt)}
                </td>
                <td className="actions">
                  <button
                    className={`btn sm ${armed === ip.id ? 'danger' : 'ghost icon'}`}
                    style={armed === ip.id ? { color: 'var(--err)', borderColor: 'var(--err)' } : undefined}
                    title="Sil"
                    onClick={() => void remove(ip)}
                  >
                    {armed === ip.id ? 'Silmeyi onayla' : <IconTrash size={14} />}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {ips && ips.length === 0 && <div className="table-empty">Liste boş. Şu an yalnızca bu sunucunun kendisi erişebilir.</div>}
      </div>
    </section>
  );
}
