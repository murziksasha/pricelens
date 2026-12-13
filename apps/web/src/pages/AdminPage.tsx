import { retentionSettingsInvalid } from '@pricelens/shared';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { NavLink, useNavigate, useOutletContext, useParams, useSearchParams } from 'react-router-dom';
import type { Me } from '../App';
import { ApiError, api, download } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { ProgressBar } from '../components/ProgressBar';

export function AdminPage() {
  const { t } = usePrefs();
  const { section = 'users' } = useParams();
  return (
    <div className="layout">
      <aside className="side stack">
        <NavLink to="/admin/users">{t('nav.users')}</NavLink>
        <NavLink to="/admin/sites">{t('nav.sites')}</NavLink>
        <NavLink to="/admin/constructor">{t('nav.constructor')}</NavLink>
        <NavLink to="/admin/health">{t('nav.health')}</NavLink>
        <NavLink to="/admin/settings">{t('nav.settings')}</NavLink>
        <NavLink to="/admin/backups">{t('nav.backups')}</NavLink>
        <NavLink to="/admin/audit">{t('nav.audit')}</NavLink>
      </aside>
      <section className="main">
        {section === 'users' && <Users />}
        {section === 'sites' && <Sites />}
        {section === 'constructor' && <Constructor />}
        {section === 'health' && <Health />}
        {section === 'settings' && <Settings />}
        {section === 'backups' && <Backups />}
        {section === 'audit' && <Audit />}
      </section>
    </div>
  );
}

function Users() {
  const { t } = usePrefs();
  const { me, refreshMe } = useOutletContext<{ me: Me; refreshMe?: () => Promise<Me | null> }>();
  const navigate = useNavigate();
  const [rows, setRows] = useState<Array<{ id: string; login: string; role: string; isActive: boolean }>>([]);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState('user');
  const [creating, setCreating] = useState(false);
  const [openPasswordId, setOpenPasswordId] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [passwordSavedId, setPasswordSavedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function handleError(err: unknown) {
    if (err instanceof ApiError) {
      if (err.code === 'last_admin') setError(t('errors.lastAdmin'));
      else if (err.code === 'cannot_delete_self') setError(t('errors.cannotDeleteSelf'));
      else if (err.code === 'validation_failed' || err.code === 'validation_error') setError(t('errors.validation'));
      else setError(err.code);
    } else {
      setError(String(err));
    }
  }

  function load() {
    api<typeof rows>('/api/users').then(setRows).catch(handleError);
  }
  useEffect(load, []);

  return (
    <div className="stack">
      <h1>{t('users.title')}</h1>
      <form
        className="row"
        onSubmit={async (event) => {
          event.preventDefault();
          setError(null);
          setCreating(true);
          try {
            await api('/api/users', { method: 'POST', body: JSON.stringify({ login, password, role }) });
            setLogin('');
            setPassword('');
            load();
          } catch (err) {
            handleError(err);
          } finally {
            setCreating(false);
          }
        }}
      >
        <input data-testid="new-login" placeholder={t('auth.login')} value={login} onChange={(event) => setLogin(event.target.value)} />
        <input data-testid="new-password" placeholder={t('auth.password')} value={password} onChange={(event) => setPassword(event.target.value)} />
        <select value={role} onChange={(event) => setRole(event.target.value)}>
          <option value="user">{t('roles.user')}</option>
          <option value="admin">{t('roles.admin')}</option>
        </select>
        <button className="primary" type="submit" disabled={creating}>{t('users.create')}</button>
      </form>
      {creating && <ProgressBar />}
      <table className="grid">
        <tbody>
          {rows.map((row) => (
            <tr key={row.id}>
              <td>{row.login}</td>
              <td>
                <select
                  value={row.role}
                  onChange={async (event) => {
                    setError(null);
                    const nextRole = event.target.value;
                    try {
                      await api(`/api/users/${row.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ role: nextRole }),
                      });
                      if (row.id === me?.id && nextRole !== 'admin') {
                        const updated = await refreshMe?.();
                        if (!updated || updated.role !== 'admin') {
                          navigate('/');
                          return;
                        }
                      }
                      load();
                    } catch (err) {
                      handleError(err);
                    }
                  }}
                >
                  <option value="user">{t('roles.user')}</option>
                  <option value="admin">{t('roles.admin')}</option>
                </select>
              </td>
              <td>{row.isActive ? t('users.active') : t('common.no')}</td>
              <td>
                <button
                  type="button"
                  onClick={async () => {
                    setError(null);
                    try {
                      await api(`/api/users/${row.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ isActive: !row.isActive }),
                      });
                      if (row.id === me?.id && row.isActive) {
                        const updated = await refreshMe?.();
                        if (!updated || updated.role !== 'admin') {
                          navigate('/');
                          return;
                        }
                      }
                      load();
                    } catch (err) {
                      handleError(err);
                    }
                  }}
                >
                  {row.isActive ? t('users.deactivate') : t('users.activate')}
                </button>
              </td>
              <td>
                {openPasswordId === row.id ? (
                  <span className="row">
                    <input
                      type="password"
                      placeholder={t('users.newPassword')}
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      onClick={async () => {
                        setError(null);
                        if (newPassword.length < 8) {
                          setError(t('errors.validation'));
                          return;
                        }
                        try {
                          await api(`/api/users/${row.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ password: newPassword }),
                          });
                          setPasswordSavedId(row.id);
                          setOpenPasswordId(null);
                          setNewPassword('');
                          setTimeout(() => setPasswordSavedId(null), 3000);
                        } catch (err) {
                          handleError(err);
                        }
                      }}
                    >
                      {t('common.save')}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPasswordId(null);
                        setNewPassword('');
                      }}
                    >
                      {t('common.close')}
                    </button>
                  </span>
                ) : (
                  <span className="row">
                    <button
                      type="button"
                      onClick={() => {
                        setOpenPasswordId(row.id);
                        setNewPassword('');
                        setError(null);
                      }}
                    >
                      {t('users.resetPassword')}
                    </button>
                    {passwordSavedId === row.id && <span className="muted">{t('users.passwordSaved')}</span>}
                  </span>
                )}
              </td>
              <td>
                {row.id !== me?.id && (
                  <button
                    type="button"
                    aria-label={t('users.delete')}
                    onClick={async () => {
                      setError(null);
                      if (confirm(t('users.deleteConfirm'))) {
                        try {
                          await api(`/api/users/${row.id}`, { method: 'DELETE' });
                          load();
                        } catch (err) {
                          handleError(err);
                        }
                      }
                    }}
                  >
                    ×
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function Sites() {
  const { t } = usePrefs();
  const [rows, setRows] = useState<Array<{ id: string; name: string; domain: string; enabled: boolean; urlTemplate: string; mode: string }>>([]);
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [urlTemplate, setUrlTemplate] = useState('https://example.test/search?q={query}');
  const [creating, setCreating] = useState(false);
  function load() { api<typeof rows>('/api/sites').then(setRows); }
  useEffect(load, []);
  async function create(event: FormEvent) {
    event.preventDefault();
    setCreating(true);
    try {
      await api('/api/sites', { method: 'POST', body: JSON.stringify({ key: name.toLowerCase().replace(/\s+/g, '-'), name, domain, mode: 'native', urlTemplate }) });
      setName('');
      setDomain('');
      load();
    } finally {
      setCreating(false);
    }
  }
  return (
    <div className="stack">
      <h1>{t('sites.title')}</h1>
      <form className="stack" onSubmit={create}>
        <input data-testid="site-name" placeholder={t('common.name')} value={name} onChange={(event) => setName(event.target.value)} />
        <input data-testid="site-domain" placeholder={t('sites.domain')} value={domain} onChange={(event) => setDomain(event.target.value)} />
        <input placeholder={t('sites.urlTemplate')} value={urlTemplate} onChange={(event) => setUrlTemplate(event.target.value)} />
        <p className="muted">{t('sites.templateHelp')}</p>
        <button className="primary" type="submit" disabled={creating}>{t('sites.new')}</button>
      </form>
      {creating && <ProgressBar />}
      {rows.map((row) => (
        <article key={row.id} className="card row">
          <strong>{row.name}</strong>
          <span>{row.domain}</span>
          <NavLink to={`/admin/constructor?site=${row.id}`}>{t('sites.editConstructor')}</NavLink>
          <button type="button" onClick={async () => { await api(`/api/sites/${row.id}`, { method: 'PATCH', body: JSON.stringify({ enabled: !row.enabled }) }); load(); }}>{row.enabled ? t('common.enabled') : t('common.no')}</button>
          <button type="button" onClick={() => api(`/api/sites/${row.id}/export`)}>{t('sites.export')}</button>
          <button type="button" onClick={async () => { if (confirm(t('sites.deleteConfirm'))) { await api(`/api/sites/${row.id}`, { method: 'DELETE' }); load(); } }}>{t('common.delete')}</button>
        </article>
      ))}
    </div>
  );
}

function Constructor() {
  const { t } = usePrefs();
  const [searchParams, setSearchParams] = useSearchParams();
  const siteParam = searchParams.get('site') || '';

  const [sites, setSites] = useState<Array<any>>([]);
  const [selectedSiteId, setSelectedSiteId] = useState(siteParam);
  const [loadedSite, setLoadedSite] = useState<any>(null);

  const [url, setUrl] = useState('');
  const [token, setToken] = useState('test123');
  const [html, setHtml] = useState('');
  const [items, setItems] = useState<Array<{ title: string; price: number | null }>>([]);
  const [_param, setParam] = useState('');
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<any[]>('/api/sites').then((list) => {
      setSites(list);
      if (siteParam) {
        const found = list.find((s) => s.id === siteParam);
        if (found) {
          setSelectedSiteId(found.id);
          setLoadedSite(found);
          setName(found.name);
          setDomain(found.domain);
          setUrl(found.urlTemplate);
        }
      }
    });
  }, [siteParam]);

  function onSelectSite(id: string) {
    setSelectedSiteId(id);
    setSaved(false);
    if (!id) {
      setSearchParams({});
      setLoadedSite(null);
      setName('');
      setDomain('');
      setUrl('');
      setParam('');
      setItems([]);
    } else {
      setSearchParams({ site: id });
      const found = sites.find((s) => s.id === id);
      if (found) {
        setLoadedSite(found);
        setName(found.name);
        setDomain(found.domain);
        setUrl(found.urlTemplate);
        setParam('');
      }
    }
  }

  function computeUrl() {
    if (!url) return `https://${domain}/search?q={query}`;
    if (token && url.includes(token)) {
      return url.replaceAll(token, '{query}');
    }
    return url;
  }

  return (
    <div className="stack">
      <h1>{t('constructor.title')}</h1>
      <label className="field">
        {t('constructor.pickSite')}
        <select value={selectedSiteId} onChange={(e) => onSelectSite(e.target.value)}>
          <option value="">{t('constructor.pickSite')}</option>
          {sites.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.domain})
            </option>
          ))}
        </select>
      </label>
      <p className="muted">{t('constructor.clickHelp')}</p>
      <label className="field">
        {t('constructor.pasteUrl')}
        <input
          value={url}
          onChange={(event) => {
            setUrl(event.target.value);
            setSaved(false);
          }}
        />
      </label>
      <label className="field">
        {t('constructor.probe')}
        <input
          value={token}
          onChange={(event) => setToken(event.target.value)}
        />
      </label>
      <button
        type="button"
        onClick={async () => {
          setError(null);
          setNotice(null);
          try {
            const res = await api<{ param: string | null; template: string }>('/api/admin/constructor/detect', {
              method: 'POST',
              body: JSON.stringify({ url, token }),
            });
            const found = res.param || '';
            setParam(found);
            if (res.template) setUrl(res.template);
            setNotice(found ? (found === 'path' ? t('constructor.detectedPath') : `${t('constructor.detectedParam')} ${found}`) : t('constructor.detectMiss'));
          } catch (err) {
            setError(err instanceof ApiError ? t('errors.validation') : t('constructor.detectMiss'));
          }
        }}
      >
        {t('constructor.detect')}
      </button>
      {notice && <p>{notice}</p>}
      {error && <p className="error">{error}</p>}
      <textarea value={html} onChange={(event) => setHtml(event.target.value)} rows={6} />
      <button
        type="button"
        disabled={previewing}
        onClick={async () => {
          setPreviewing(true);
          setError(null);
          try {
            const preview = await api<{ items: typeof items; error?: string | null }>('/api/admin/constructor/preview', {
              method: 'POST',
              body: JSON.stringify({ url, html, token }),
            });
            setItems(preview.items);
            if (preview.error === 'blocked_url') setError(t('constructor.blockedUrl'));
            else if (preview.error === 'upstream_blocked' || preview.error === 'site_paused') setError(t('constructor.blocked'));
            else if (preview.items.length === 0) setError(t('constructor.previewEmpty'));
          } catch (err) {
            setError(err instanceof ApiError && (err.code === 'site_paused' || err.code === 'upstream_blocked') ? t('constructor.blocked') : t('constructor.previewEmpty'));
          } finally {
            setPreviewing(false);
          }
        }}
      >
        {t('constructor.preview')}
      </button>
      {previewing && <ProgressBar />}
      <table className="grid">
        <tbody>{items.map((item, index) => <tr key={index}><td>{item.title}</td><td>{item.price}</td></tr>)}</tbody>
      </table>
      <input
        placeholder={t('common.name')}
        value={name}
        onChange={(event) => {
          setName(event.target.value);
          setSaved(false);
        }}
      />
      <input
        placeholder={t('sites.domain')}
        value={domain}
        onChange={(event) => {
          setDomain(event.target.value);
          setSaved(false);
        }}
      />
      <button
        className="primary"
        type="button"
        disabled={saving}
        onClick={async () => {
          setSaving(true);
          setSaved(false);
          const finalUrl = computeUrl();
          setError(null);
          try {
            if (selectedSiteId && loadedSite) {
              await api(`/api/sites/${selectedSiteId}`, {
                method: 'PATCH',
                body: JSON.stringify({
                  ...loadedSite,
                  name,
                  domain,
                  urlTemplate: finalUrl,
                  mode: loadedSite.mode || 'native',
                  parseRules: loadedSite.parseRules ?? {},
                }),
              });
              setSaved(true);
            } else {
              await api('/api/admin/constructor/save', {
                method: 'POST',
                body: JSON.stringify({
                  name,
                  domain,
                  urlTemplate: finalUrl,
                  parseRules: {},
                }),
              });
              setSaved(true);
            }
          } catch {
            setSaved(false);
            setError(t('errors.validation'));
          } finally {
            setSaving(false);
          }
        }}
      >
        {t('constructor.save')}
      </button>
      {saving && <ProgressBar />}
      {saved && <p>{t('constructor.saved')}</p>}
    </div>
  );
}

interface HealthSite {
  siteId: string;
  name: string;
  enabled: boolean;
  status: string;
  lastError: string | null;
  successRate: number | null;
  latencyMs: number | null;
  checkedAt: string | null;
}

interface HealthRunView {
  id: string;
  status: string;
  total: number;
  done: number;
  startedAt: string | null;
  siteIds: string[];
  currentSiteId: string | null;
  currentSiteStartedAt: string | null;
  error: string | null;
  cancelable: boolean;
}

interface HealthSummary {
  status: 'complete' | 'cancelled' | 'error';
  done: number;
  total: number;
}

function healthActive(run: HealthRunView | null) {
  return Boolean(run && (run.status === 'queued' || run.status === 'running' || run.status === 'canceling'));
}

function healthErrorText(t: (key: string) => string, code: string) {
  if (code === 'no_sites' || code === 'not_found' || code === 'health_run_not_active' || code === 'health_run_not_cancelable') {
    return t(`errors.${code}`);
  }
  return code;
}

function siteStatusLabel(t: (key: string) => string, status: string) {
  if (status === 'green') return t('health.green');
  if (status === 'red') return t('health.red');
  if (status === 'yellow') return t('health.yellow');
  if (status === 'unknown') return t('health.unknown');
  return status;
}

function Health() {
  const { t } = usePrefs();
  const [rows, setRows] = useState<HealthSite[]>([]);
  const [run, setRun] = useState<HealthRunView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summary, setSummary] = useState<HealthSummary | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const watched = useRef(false);
  const active = healthActive(run);

  function takeRun(next: HealthRunView | null) {
    setRun(next);
    if (healthActive(next)) {
      watched.current = true;
      setSummary(null);
      return;
    }
    if (watched.current && next && (next.status === 'complete' || next.status === 'cancelled' || next.status === 'error')) {
      watched.current = false;
      setSummary({ status: next.status, done: next.done, total: next.total });
    }
  }

  useEffect(() => {
    let stop = false;
    async function pull() {
      try {
        const data = await api<{ sites: HealthSite[]; run: HealthRunView | null }>('/api/admin/health');
        if (stop) return;
        setRows(data.sites);
        takeRun(data.run);
      } catch (err) {
        if (!stop) setError(err instanceof ApiError ? err.code : 'error');
      }
    }
    void pull();
    const timer = window.setInterval(() => {
      void pull();
    }, active ? 1000 : 5000);
    return () => {
      stop = true;
      window.clearInterval(timer);
    };
  }, [active]);

  useEffect(() => {
    if (!active || !run?.currentSiteStartedAt) return;
    setNow(Date.now());
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [active, run?.currentSiteStartedAt]);

  async function start(siteId?: string) {
    setError(null);
    try {
      const created = await api<HealthRunView>('/api/admin/health/run', {
        method: 'POST',
        body: JSON.stringify(siteId ? { siteId } : {}),
      });
      takeRun(created);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'error');
    }
  }

  async function cancel() {
    setError(null);
    try {
      const next = await api<HealthRunView>('/api/admin/health/cancel', { method: 'POST' });
      takeRun(next);
    } catch (err) {
      setError(err instanceof ApiError ? err.code : 'error');
    }
  }

  const current = rows.find((row) => row.siteId === run?.currentSiteId);
  const elapsed =
    run?.currentSiteStartedAt == null
      ? 0
      : Math.max(0, Math.floor((now - new Date(run.currentSiteStartedAt).getTime()) / 1000));
  const progressLabel =
    run && current
      ? t('health.checkingLive', { done: run.done, total: run.total, site: current.name, seconds: elapsed })
      : t('health.checking', { done: run?.done ?? 0, total: run?.total ?? 0 });

  return (
    <div className="stack">
      <div className="row">
        <h1>{t('health.title')}</h1>
        <button type="button" disabled={active} onClick={() => void start()}>
          {t('health.checkNow')}
        </button>
        {run?.cancelable && (run.status === 'queued' || run.status === 'running') && (
          <button type="button" onClick={() => void cancel()}>
            {t('health.cancel')}
          </button>
        )}
        {run?.status === 'canceling' && (
          <button type="button" disabled>
            {t('health.stopping')}
          </button>
        )}
      </div>
      {error && <p className="error">{healthErrorText(t, error)}</p>}
      {active && run && <ProgressBar live value={run.done} max={run.total} label={progressLabel} />}
      {summary && !active && (
        <p className="muted" role="status">
          {summary.status === 'complete' && t('health.summaryComplete', { total: summary.total })}
          {summary.status === 'cancelled' && t('health.summaryStopped', { done: summary.done, total: summary.total })}
          {summary.status === 'error' && t('health.summaryError')}
        </p>
      )}
      <table className="grid">
        <thead>
          <tr>
            <th>{t('results.site')}</th>
            <th>{t('common.status')}</th>
            <th>{t('health.successRate')}</th>
            <th>{t('health.latency')}</th>
            <th>{t('health.lastError')}</th>
            <th>{t('health.check')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const checking = active && run?.currentSiteId === row.siteId;
            const inQueue =
              Boolean(run) &&
              active &&
              run!.siteIds.includes(row.siteId) &&
              row.siteId !== run!.currentSiteId &&
              (!run!.startedAt || !row.checkedAt || new Date(row.checkedAt).getTime() < new Date(run!.startedAt).getTime());
            return (
              <tr key={row.siteId} className={checking ? 'health-active' : undefined}>
                <td>{row.name}</td>
                <td>
                  {checking ? (
                    <span className="health-checking">
                      <span className="health-spin" aria-hidden="true" />
                      {t('health.checkingNow')}
                      <span className="muted">{t('health.elapsed', { seconds: elapsed })}</span>
                    </span>
                  ) : (
                    <>
                      {siteStatusLabel(t, row.status)}
                      {inQueue && <span className="muted health-queue">{t('health.inQueue')}</span>}
                    </>
                  )}
                </td>
                <td>{row.successRate == null ? '' : `${Math.round(row.successRate * 100)}%`}</td>
                <td>{row.latencyMs ?? ''}</td>
                <td>{row.lastError ?? ''}</td>
                <td>
                  <button type="button" disabled={active} onClick={() => void start(row.siteId)}>
                    {t('health.check')}
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function Settings() {
  const { t } = usePrefs();
  const [form, setForm] = useState<Record<string, string>>({});
  const [saved, setSaved] = useState(false);
  const [saving, setSaving] = useState(false);
  const [settingsError, setSettingsError] = useState<string | null>(null);
  const [fxRates, setFxRates] = useState<Array<{ currency: string; rate: number; date: string }>>([]);
  function load() {
    api<Record<string, unknown>>('/api/admin/settings').then((data) => {
      const next: Record<string, string> = {};
      for (const [key, value] of Object.entries(data)) {
        if (key === 'fx_rates') continue;
        next[key] = String(value ?? '');
      }
      setFxRates(Array.isArray(data.fx_rates) ? (data.fx_rates as typeof fxRates) : []);
      setForm(next);
    });
  }
  useEffect(load, []);
  return (
    <form
      className="stack"
      onSubmit={async (event) => {
        event.preventDefault();
        setSaving(true);
        setSaved(false);
        setSettingsError(null);
        const body: Record<string, unknown> = {};
        for (const [key, value] of Object.entries(form)) {
          if (key === 'backup_keep') continue;
          body[key] = value === '***' || Number.isNaN(Number(value)) || value === '' ? value : Number(value);
          if (
            key.includes('key') ||
            key.includes('token') ||
            key.includes('cron') ||
            key.includes('language') ||
            key.includes('currency') ||
            key.includes('quiet') ||
            key.includes('host') ||
            key.includes('user') ||
            key.includes('password') ||
            key.includes('from')
          )
            body[key] = value;
          if (key === 'email_enabled' || key === 'own_sales_use_allocated') body[key] = value === 'true';
        }
        if (retentionSettingsInvalid(body)) {
          setSettingsError(t('settings.invalid'));
          setSaving(false);
          return;
        }
        try {
          await api('/api/admin/settings', { method: 'PUT', body: JSON.stringify(body) });
          setSaved(true);
          load();
        } catch (err) {
          if (err instanceof ApiError && err.code === 'invalid_settings') setSettingsError(t('settings.invalid'));
          else setSettingsError(err instanceof ApiError ? err.code : String(err));
        } finally {
          setSaving(false);
        }
      }}
    >
      <h1>{t('settings.title')}</h1>
      <label className="field">
        {t('settings.dealGreen')}
        <input
          value={form.deal_green_threshold || ''}
          onChange={(event) => setForm({ ...form, deal_green_threshold: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.dealYellow')}
        <input
          value={form.deal_yellow_threshold || ''}
          onChange={(event) => setForm({ ...form, deal_yellow_threshold: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.minMargin')}
        <input
          value={form.min_margin_uah || ''}
          onChange={(event) => setForm({ ...form, min_margin_uah: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.delivery')}
        <input
          value={form.cost_delivery || ''}
          onChange={(event) => setForm({ ...form, cost_delivery: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.repair')}
        <input
          value={form.cost_repair || ''}
          onChange={(event) => setForm({ ...form, cost_repair: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.askingToSale')}
        <input value={form.asking_to_sale_ratio || ''} onChange={(event) => setForm({ ...form, asking_to_sale_ratio: event.target.value })} />
      </label>
      <label className="field">
        {t('settings.saleLookback')}
        <input value={form.sale_lookback_days || ''} onChange={(event) => setForm({ ...form, sale_lookback_days: event.target.value })} />
      </label>
      <label className="field">
        {t('settings.minOwnSales')}
        <input value={form.min_own_sales || ''} onChange={(event) => setForm({ ...form, min_own_sales: event.target.value })} />
      </label>
      <label className="field">
        {t('settings.useAllocated')}
        <select
          value={form.own_sales_use_allocated === 'false' ? 'false' : 'true'}
          onChange={(event) => setForm({ ...form, own_sales_use_allocated: event.target.value })}
        >
          <option value="true">{t('common.yes')}</option>
          <option value="false">{t('common.no')}</option>
        </select>
      </label>
      <label className="field">
        {t('settings.fxMode')}
        <select value={form.fx_mode || 'nbu'} onChange={(event) => setForm({ ...form, fx_mode: event.target.value })}>
          <option value="nbu">{t('settings.fxModeNbu')}</option>
          <option value="manual">{t('settings.fxModeManual')}</option>
        </select>
      </label>
      <label className="field">
        {t('settings.fxUsd')}
        <input value={form.fx_usd_uah || ''} onChange={(event) => setForm({ ...form, fx_usd_uah: event.target.value })} />
      </label>
      <label className="field">
        {t('settings.fxEur')}
        <input value={form.fx_eur_uah || ''} onChange={(event) => setForm({ ...form, fx_eur_uah: event.target.value })} />
      </label>
      <label className="field">
        {t('settings.fxSpread')}
        <input value={form.fx_spread_pct || ''} onChange={(event) => setForm({ ...form, fx_spread_pct: event.target.value })} />
      </label>
      <p className="muted">
        {fxRates.length
          ? fxRates.map((row) => t('settings.fxLatest', { currency: row.currency, rate: row.rate, date: row.date })).join(' · ')
          : t('settings.fxNone')}
      </p>
      <label className="field">
        {t('settings.googleKey')}
        <input
          value={form.google_api_key || ''}
          onChange={(event) => setForm({ ...form, google_api_key: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.telegram')}
        <input
          value={form.telegram_bot_token || ''}
          onChange={(event) => setForm({ ...form, telegram_bot_token: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.smtpHost')}
        <input
          data-testid="smtp-host"
          value={form.smtp_host || ''}
          onChange={(event) => setForm({ ...form, smtp_host: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.smtpPort')}
        <input
          data-testid="smtp-port"
          value={form.smtp_port || ''}
          onChange={(event) => setForm({ ...form, smtp_port: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.smtpUser')}
        <input
          data-testid="smtp-user"
          value={form.smtp_user || ''}
          onChange={(event) => setForm({ ...form, smtp_user: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.smtpPassword')}
        <input
          data-testid="smtp-password"
          type="password"
          value={form.smtp_password || ''}
          onChange={(event) => setForm({ ...form, smtp_password: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.smtpFrom')}
        <input
          data-testid="smtp-from"
          value={form.smtp_from || ''}
          onChange={(event) => setForm({ ...form, smtp_from: event.target.value })}
        />
      </label>
      <label className="row">
        <input
          data-testid="email-enabled"
          type="checkbox"
          checked={form.email_enabled === 'true'}
          onChange={(event) => setForm({ ...form, email_enabled: String(event.target.checked) })}
        />
        {t('settings.emailEnabled')}
      </label>
      <label className="field">
        {t('settings.auditKeepDays')}
        <input
          value={form.audit_keep_days || ''}
          onChange={(event) => setForm({ ...form, audit_keep_days: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.auditKeepCount')}
        <input
          value={form.audit_keep_count || ''}
          onChange={(event) => setForm({ ...form, audit_keep_count: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.backupAutoDays')}
        <input
          value={form.backup_auto_days || ''}
          onChange={(event) => setForm({ ...form, backup_auto_days: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.backupManualDays')}
        <input
          value={form.backup_manual_days || ''}
          onChange={(event) => setForm({ ...form, backup_manual_days: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.backupFloor')}
        <input
          value={form.backup_floor || ''}
          onChange={(event) => setForm({ ...form, backup_floor: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.backupSafetyKeep')}
        <input
          value={form.backup_safety_keep || ''}
          onChange={(event) => setForm({ ...form, backup_safety_keep: event.target.value })}
        />
      </label>
      <label className="field">
        {t('settings.backupTime')}
        <input
          value={form.backup_cron || ''}
          onChange={(event) => setForm({ ...form, backup_cron: event.target.value })}
        />
      </label>
      <button className="primary" type="submit" disabled={saving}>
        {t('common.save')}
      </button>
      {saving && <ProgressBar />}
      {settingsError && <p className="error">{settingsError}</p>}
      {saved && <p>{t('settings.saved')}</p>}
    </form>
  );
}

function Backups() {
  const { t } = usePrefs();
  const [rows, setRows] = useState<Array<{ name: string; size: number; kind: string }>>([]);
  const [totalBytes, setTotalBytes] = useState(0);
  const [floor, setFloor] = useState(3);
  const [safetyKeep, setSafetyKeep] = useState(3);
  const [backingUp, setBackingUp] = useState(false);
  const [restoring, setRestoring] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ lines: string[]; onConfirm: () => void } | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  function load() {
    api<{ files: typeof rows; totalBytes: number; floor: number; safetyKeep: number }>('/api/admin/backups').then((data) => {
      setRows(data.files);
      setTotalBytes(data.totalBytes);
      setFloor(data.floor);
      setSafetyKeep(data.safetyKeep);
    });
  }
  useEffect(load, []);

  function kindLabel(kind: string) {
    if (kind === 'auto') return t('backups.typeAuto');
    if (kind === 'safety') return t('backups.typeSafety');
    return t('backups.typeManual');
  }

  function askDelete(row: { name: string; kind: string }) {
    const ordinary = rows.filter((item) => item.kind !== 'safety').length;
    const safety = rows.filter((item) => item.kind === 'safety').length;
    const lines = [t('backups.confirmDelete')];
    if (row.kind === 'safety' && safety - 1 < safetyKeep) lines.push(t('backups.safetyWarning', { keep: safetyKeep }));
    if (row.kind !== 'safety' && ordinary - 1 < floor) lines.push(t('backups.floorWarning', { floor }));
    setDialog({
      lines,
      onConfirm: () => {
        setDialog(null);
        void api(`/api/admin/backups/${row.name}`, { method: 'DELETE' }).then(load);
      },
    });
  }

  async function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!confirm(t('backups.confirmRestore'))) return;
    setError(null);
    setRestoring(file.name);
    try {
      const bytes = await file.arrayBuffer();
      const uploaded = await api<{ name: string }>('/api/admin/backups/upload', {
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          'x-backup-name': file.name,
        },
        body: bytes,
      });
      await api(`/api/admin/backups/${uploaded.name}/restore`, {
        method: 'POST',
        body: JSON.stringify({ confirm: true }),
      });
      load();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'invalid_backup') {
        setError(t('errors.invalidBackup'));
      } else if (err instanceof ApiError) {
        setError(err.code);
      } else {
        setError(String(err));
      }
    } finally {
      setRestoring(null);
    }
  }

  return (
    <div className="stack">
      <div className="row">
        <h1>{t('backups.title')}</h1>
        <button
          type="button"
          disabled={backingUp}
          onClick={async () => {
            setBackingUp(true);
            try {
              await api('/api/admin/backups', { method: 'POST' });
              load();
            } finally {
              setBackingUp(false);
            }
          }}
        >
          {t('backups.now')}
        </button>
        <input
          ref={fileInputRef}
          type="file"
          accept=".dump"
          style={{ display: 'none' }}
          onChange={handleFile}
        />
        <button
          type="button"
          disabled={Boolean(restoring) || backingUp}
          onClick={() => fileInputRef.current?.click()}
        >
          {t('backups.restoreFromFile')}
        </button>
        <button
          type="button"
          disabled={rows.length === 0 || Boolean(restoring) || backingUp}
          onClick={() =>
            setDialog({
              lines: [t('backups.deleteAllBody', { count: rows.length, size: totalBytes })],
              onConfirm: () => {
                setDialog(null);
                void api('/api/admin/backups/delete-all', { method: 'POST', body: JSON.stringify({ confirm: true }) }).then(load);
              },
            })
          }
        >
          {t('backups.deleteAll')}
        </button>
      </div>
      {error && <p className="error">{error}</p>}
      {(backingUp || Boolean(restoring)) && <ProgressBar />}
      <p>{t('backups.summary', { count: rows.length, size: totalBytes })}</p>
      {rows.length === 0 && <p className="muted">{t('backups.empty')}</p>}
      <div className="scroll-10 stack">
      {rows.map((row) => (
        <article key={row.name} className="row">
          <span>{row.name}</span>
          <span>{kindLabel(row.kind)}</span>
          <span>{row.size}</span>
          <button
            type="button"
            onClick={() => download(`/api/admin/backups/${row.name}`, row.name)}
          >
            {t('backups.download')}
          </button>
          <button
            type="button"
            disabled={Boolean(restoring)}
            onClick={async () => {
              if (confirm(t('backups.confirmRestore'))) {
                setRestoring(row.name);
                try {
                  await api(`/api/admin/backups/${row.name}/restore`, { method: 'POST', body: JSON.stringify({ confirm: true }) });
                } finally {
                  setRestoring(null);
                }
              }
            }}
          >
            {t('backups.restore')}
          </button>
          <button type="button" onClick={() => askDelete(row)}>{t('backups.delete')}</button>
        </article>
      ))}
      </div>
      {dialog && (
        <div className="dialog-backdrop">
          <div className="dialog stack" role="dialog">
            {dialog.lines.map((line) => <p key={line}>{line}</p>)}
            <div className="row">
              <button type="button" onClick={() => setDialog(null)}>{t('common.cancel')}</button>
              <button type="button" className="primary" onClick={dialog.onConfirm}>{t('common.confirm')}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Audit() {
  const { t } = usePrefs();
  const [rows, setRows] = useState<Array<{ id: string; action: string; entity: string; createdAt: string; actor: { login: string } | null }>>([]);
  const [confirming, setConfirming] = useState(false);
  function load() { api<typeof rows>('/api/admin/audit').then(setRows); }
  useEffect(load, []);
  return (
    <div className="stack">
      <div className="row">
        <h1>{t('audit.title')}</h1>
        <button type="button" onClick={() => setConfirming(true)}>{t('audit.clear')}</button>
      </div>
      <p>{t('audit.count', { count: rows.length })}</p>
      {rows.length === 0 && <p className="muted">{t('audit.empty')}</p>}
      <div className="scroll-10">
        <table className="grid">
          <thead>
            <tr>
              <th>{t('audit.time')}</th>
              <th>{t('audit.actor')}</th>
              <th>{t('audit.action')}</th>
              <th>{t('audit.entity')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id}><td>{row.createdAt.slice(0, 16)}</td><td>{row.actor?.login}</td><td>{row.action}</td><td>{row.entity}</td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {confirming && (
        <div className="dialog-backdrop">
          <div className="dialog stack" role="dialog">
            <p>{t('audit.clearOnlyLog')}</p>
            <p>{t('audit.clearCovers')}</p>
            <p>{t('audit.clearCopies')}</p>
            <div className="row">
              <button type="button" onClick={() => setConfirming(false)}>{t('common.cancel')}</button>
              <button
                type="button"
                className="primary"
                onClick={() => {
                  setConfirming(false);
                  void api('/api/admin/audit/clear', { method: 'POST', body: JSON.stringify({ confirm: true }) }).then(load);
                }}
              >
                {t('common.confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
