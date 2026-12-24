import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import {
  CONSTRUCTOR_HEADER_NAMES,
  constructorProfileSchema,
  emptyConstructorProfile,
  emptyFieldRule,
  fieldDrafted,
  type ConstructorProfile,
  type RowKind,
} from '@pricelens/shared';
import { ApiError, api } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { ProgressBar } from '../components/ProgressBar';

const ASSIGN_FIELDS = ['title', 'price', 'url', 'seller', 'location', 'condition', 'image'] as const;
type AssignField = (typeof ASSIGN_FIELDS)[number];

const HEADER_LABEL: Record<(typeof CONSTRUCTOR_HEADER_NAMES)[number], string> = {
  'Accept-Language': 'constructor.header.acceptLanguage',
  'User-Agent': 'constructor.header.userAgent',
  Referer: 'constructor.header.referer',
};

interface PreviewItem {
  title: string;
  price: number | null;
  url: string;
  seller?: string | null;
}

interface PreviewResponse {
  html: string;
  items: PreviewItem[];
  dropped: Record<string, number>;
  ready: boolean;
  error?: string | null;
}

interface SiteRow {
  id: string;
  name: string;
  domain: string;
  urlTemplate: string;
  parseRules?: { constructor?: unknown };
}

function cssPath(el: Element): string {
  const parts: string[] = [];
  let node: Element | null = el;
  while (node && node.tagName.toLowerCase() !== 'body' && parts.length < 6) {
    const tag = node.tagName.toLowerCase();
    const current: Element = node;
    const parent: Element | null = current.parentElement;
    if (!parent) break;
    const same = [...parent.children].filter((child) => child.tagName === current.tagName);
    parts.unshift(`${tag}:nth-of-type(${same.indexOf(node) + 1})`);
    node = parent;
  }
  return parts.join(' > ');
}

function withKind(profile: ConstructorProfile, rowKind: RowKind): ConstructorProfile {
  const next = { ...profile, rowKind, fields: { ...profile.fields } };
  if (rowKind === 'offer' && !next.fields.seller) next.fields.seller = emptyFieldRule();
  return next;
}

export function ConstructorPanel() {
  const { t } = usePrefs();
  const [searchParams, setSearchParams] = useSearchParams();
  const siteParam = searchParams.get('site') || '';
  const [sites, setSites] = useState<SiteRow[]>([]);
  const [selectedSiteId, setSelectedSiteId] = useState(siteParam);
  const [name, setName] = useState('');
  const [domain, setDomain] = useState('');
  const [url, setUrl] = useState('');
  const [token, setToken] = useState('ноутбук');
  const [html, setHtml] = useState('');
  const [items, setItems] = useState<PreviewItem[]>([]);
  const [dropped, setDropped] = useState<Record<string, number>>({});
  const [ready, setReady] = useState(false);
  const [profile, setProfile] = useState<ConstructorProfile>(() => emptyConstructorProfile());
  const [assignField, setAssignField] = useState<AssignField>('title');
  const [paramName, setParamName] = useState('');
  const [paramValue, setParamValue] = useState('');
  const [headerName, setHeaderName] = useState<'Accept-Language' | 'User-Agent' | 'Referer'>('User-Agent');
  const [headerValue, setHeaderValue] = useState('');
  const [excludeSelector, setExcludeSelector] = useState('');
  const [excludeText, setExcludeText] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const profileRef = useRef(profile);
  profileRef.current = profile;
  const htmlRef = useRef(html);
  htmlRef.current = html;
  const fieldRef = useRef(assignField);
  fieldRef.current = assignField;

  function applyProfile(next: ConstructorProfile) {
    setProfile(next);
    setReady(false);
    setSaved(false);
  }

  useEffect(() => {
    api<SiteRow[]>('/api/sites').then((list) => {
      setSites(list);
      if (!siteParam) return;
      const found = list.find((site) => site.id === siteParam);
      if (found) loadSite(found);
    });
  }, [siteParam]);

  function loadSite(found: SiteRow) {
    setSelectedSiteId(found.id);
    setName(found.name);
    setDomain(found.domain);
    setUrl(found.urlTemplate);
    const parsed = constructorProfileSchema.safeParse(found.parseRules?.constructor);
    setProfile(parsed.success ? parsed.data : emptyConstructorProfile());
    setItems([]);
    setDropped({});
    setReady(false);
    setHtml('');
  }

  function onSelectSite(id: string) {
    setSaved(false);
    setError(null);
    if (!id) {
      setSearchParams({});
      setSelectedSiteId('');
      setName('');
      setDomain('');
      setUrl('');
      setProfile(emptyConstructorProfile());
      setItems([]);
      setHtml('');
      setReady(false);
      return;
    }
    setSearchParams({ site: id });
    const found = sites.find((site) => site.id === id);
    if (found) loadSite(found);
  }

  function explain(err: unknown): string {
    if (!(err instanceof ApiError)) return t('errors.validation');
    if (err.code === 'preview_not_ready') return t('constructor.notReady');
    if (err.code === 'blocked_url') return t('constructor.blockedUrl');
    if (err.code === 'static_param_conflicts') return t('constructor.staticConflict');
    if (err.code === 'browser_unavailable') return t('constructor.browserMissing');
    if (err.code === 'upstream_blocked' || err.code === 'site_paused') return t('constructor.blocked');
    return t('errors.validation');
  }

  async function assign(selector: string, sample: string) {
    if (!htmlRef.current) return;
    setError(null);
    try {
      const result = await api<{ fields: ConstructorProfile['fields']; card: ConstructorProfile['card'] }>(
        '/api/admin/constructor/assign',
        {
          method: 'POST',
          body: JSON.stringify({
            field: fieldRef.current,
            sample,
            selector,
            html: htmlRef.current,
            profile: profileRef.current,
          }),
        },
      );
      applyProfile({ ...profileRef.current, fields: result.fields, card: result.card });
    } catch (err) {
      setError(explain(err));
    }
  }

  function bindFrame() {
    const doc = frameRef.current?.contentDocument;
    if (!doc) return;
    doc.onclick = (event) => {
      event.preventDefault();
      const target = event.target;
      if (!(target instanceof Element)) return;
      const sample = (target.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 200);
      void assign(cssPath(target), sample);
    };
  }

  const drafted =
    fieldDrafted(profile.fields.title) &&
    fieldDrafted(profile.fields.price) &&
    fieldDrafted(profile.fields.url) &&
    (profile.rowKind !== 'offer' || fieldDrafted(profile.fields.seller));
  const canSave = drafted && name.trim().length > 0 && domain.trim().length > 0 && url.includes('{query}');
  const droppedSum = Object.values(dropped).reduce((sum, count) => sum + count, 0);

  return (
    <div className="stack">
      <h1>{t('constructor.title')}</h1>
      <label className="field">
        {t('constructor.pickSite')}
        <select value={selectedSiteId} onChange={(event) => onSelectSite(event.target.value)}>
          <option value="">{t('constructor.pickSite')}</option>
          {sites.map((site) => (
            <option key={site.id} value={site.id}>
              {site.name} ({site.domain})
            </option>
          ))}
        </select>
      </label>
      <div className="row">
        <input value={name} placeholder={t('common.name')} onChange={(event) => { setName(event.target.value); setSaved(false); }} />
        <input value={domain} placeholder={t('sites.domain')} onChange={(event) => { setDomain(event.target.value); setSaved(false); }} />
      </div>

      <h2>{t('constructor.pasteUrl')}</h2>
      <label className="field">
        {t('constructor.pasteUrl')}
        <input value={url} onChange={(event) => { setUrl(event.target.value); setSaved(false); setReady(false); }} />
      </label>
      <label className="field">
        {t('constructor.probe')}
        <input value={token} onChange={(event) => setToken(event.target.value)} />
      </label>
      <button
        type="button"
        onClick={async () => {
          setError(null);
          setNotice(null);
          try {
            const res = await api<{ param: string | null; template: string; staticParams: Array<{ name: string; value: string }> }>(
              '/api/admin/constructor/detect',
              { method: 'POST', body: JSON.stringify({ url, token }) },
            );
            if (res.template) setUrl(res.template);
            applyProfile({ ...profile, fetch: { ...profile.fetch, staticParams: res.staticParams } });
            const found = res.param || '';
            setNotice(found ? (found === 'path' ? t('constructor.detectedPath') : `${t('constructor.detectedParam')} ${found}`) : t('constructor.detectMiss'));
          } catch (err) {
            setError(explain(err));
          }
        }}
      >
        {t('constructor.detect')}
      </button>
      <h2>{t('constructor.staticParams')}</h2>
      {profile.fetch.staticParams.map((param, index) => (
        <div className="row" key={`${param.name}-${index}`}>
          <span>{param.name} = {param.value}</span>
          <button
            type="button"
            onClick={() => applyProfile({
              ...profile,
              fetch: { ...profile.fetch, staticParams: profile.fetch.staticParams.filter((_, item) => item !== index) },
            })}
          >
            {t('constructor.remove')}
          </button>
        </div>
      ))}
      <div className="row">
        <input value={paramName} placeholder={t('constructor.paramName')} onChange={(event) => setParamName(event.target.value)} />
        <input value={paramValue} placeholder={t('constructor.paramValue')} onChange={(event) => setParamValue(event.target.value)} />
        <button
          type="button"
          onClick={() => {
            const nextName = paramName.trim();
            if (!nextName) return;
            applyProfile({
              ...profile,
              fetch: { ...profile.fetch, staticParams: [...profile.fetch.staticParams, { name: nextName, value: paramValue }] },
            });
            setParamName('');
            setParamValue('');
          }}
        >
          {t('constructor.add')}
        </button>
      </div>

      <h2>{t('constructor.fetch')}</h2>
      <div className="row">
        <label className="field">
          {t('constructor.fetch')}
          <select
            value={profile.fetch.engine}
            onChange={(event) => applyProfile({ ...profile, fetch: { ...profile.fetch, engine: event.target.value as 'http' | 'browser' } })}
          >
            <option value="http">{t('constructor.engineHttp')}</option>
            <option value="browser">{t('constructor.engineBrowser')}</option>
          </select>
        </label>
        <label className="field">
          {t('constructor.language')}
          <input
            value={profile.fetch.acceptLanguage}
            onChange={(event) => applyProfile({ ...profile, fetch: { ...profile.fetch, acceptLanguage: event.target.value } })}
          />
        </label>
        <label className="field">
          {t('constructor.waitMs')}
          <input
            type="number"
            min={0}
            max={15000}
            value={profile.fetch.waitMs}
            onChange={(event) => applyProfile({ ...profile, fetch: { ...profile.fetch, waitMs: Number(event.target.value) || 0 } })}
          />
        </label>
        <label className="field">
          {t('constructor.waitSelector')}
          <input
            value={profile.fetch.waitForSelector ?? ''}
            onChange={(event) => applyProfile({
              ...profile,
              fetch: { ...profile.fetch, waitForSelector: event.target.value.trim() ? event.target.value : null },
            })}
          />
        </label>
      </div>
      <h2>{t('constructor.headers')}</h2>
      {profile.fetch.headers.map((header, index) => (
        <div className="row" key={`${header.name}-${index}`}>
          <span>{header.name}</span>
          <button
            type="button"
            onClick={() => applyProfile({
              ...profile,
              fetch: { ...profile.fetch, headers: profile.fetch.headers.filter((_, item) => item !== index) },
            })}
          >
            {t('constructor.remove')}
          </button>
        </div>
      ))}
      <div className="row">
        <select value={headerName} onChange={(event) => setHeaderName(event.target.value as typeof headerName)}>
          {CONSTRUCTOR_HEADER_NAMES.map((name) => (
            <option key={name} value={name}>{t(HEADER_LABEL[name])}</option>
          ))}
        </select>
        <input value={headerValue} placeholder={t('constructor.headerValue')} onChange={(event) => setHeaderValue(event.target.value)} />
        <button
          type="button"
          onClick={() => {
            if (!headerValue.trim() || profile.fetch.headers.length >= 5) return;
            applyProfile({
              ...profile,
              fetch: { ...profile.fetch, headers: [...profile.fetch.headers, { name: headerName, value: headerValue.slice(0, 500) }] },
            });
            setHeaderValue('');
          }}
        >
          {t('constructor.add')}
        </button>
      </div>

      <h2>{t('constructor.rowKind')}</h2>
      <select value={profile.rowKind} onChange={(event) => applyProfile(withKind(profile, event.target.value as RowKind))}>
        <option value="product">{t('constructor.row.product')}</option>
        <option value="offer">{t('constructor.row.offer')}</option>
        <option value="classified">{t('constructor.row.classified')}</option>
      </select>

      <h2>{t('constructor.preview')}</h2>
      <p className="muted">{t('constructor.clickHelp')}</p>
      <label className="field">
        {t('constructor.pasteHtml')}
        <textarea value={html} onChange={(event) => { setHtml(event.target.value); setReady(false); }} rows={6} />
      </label>
      <button
        type="button"
        disabled={previewing}
        onClick={async () => {
          setPreviewing(true);
          setError(null);
          try {
            const preview = await api<PreviewResponse>('/api/admin/constructor/preview', {
              method: 'POST',
              body: JSON.stringify({ url, html, token, domain, profile }),
            });
            setItems(preview.items);
            setDropped(preview.dropped ?? {});
            setReady(Boolean(preview.ready));
            if (preview.html) setHtml(preview.html);
            if (preview.error === 'blocked_url') setError(t('constructor.blockedUrl'));
            else if (preview.error === 'browser_unavailable') setError(t('constructor.browserMissing'));
            else if (preview.error === 'upstream_blocked' || preview.error === 'site_paused') setError(t('constructor.blocked'));
            else if (preview.items.length === 0) setError(t('constructor.previewEmpty'));
          } catch (err) {
            setError(explain(err));
          } finally {
            setPreviewing(false);
          }
        }}
      >
        {t('constructor.preview')}
      </button>
      {previewing && <ProgressBar />}
      <label className="field">
        {t('constructor.assignAs')}
        <select value={assignField} onChange={(event) => setAssignField(event.target.value as AssignField)}>
          {ASSIGN_FIELDS.map((field) => (
            <option key={field} value={field}>{t(`constructor.field.${field}`)}</option>
          ))}
        </select>
      </label>
      <iframe className="constructor-frame" sandbox="allow-same-origin" srcDoc={html} ref={frameRef} title={t('constructor.preview')} onLoad={bindFrame} />

      <h2>{t('constructor.priceRules')}</h2>
      <div className="row">
        <label className="field">
          {t('constructor.currency')}
          <select
            value={profile.price.currency}
            onChange={(event) => applyProfile({ ...profile, price: { ...profile.price, currency: event.target.value as ConstructorProfile['price']['currency'] } })}
          >
            <option value="UAH">{t('constructor.currency.UAH')}</option>
            <option value="USD">{t('constructor.currency.USD')}</option>
            <option value="EUR">{t('constructor.currency.EUR')}</option>
            <option value="detect">{t('constructor.currency.detect')}</option>
          </select>
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={profile.price.ignoreStruck}
            onChange={(event) => applyProfile({ ...profile, price: { ...profile.price, ignoreStruck: event.target.checked } })}
          />
          {t('constructor.ignoreStruck')}
        </label>
        <label className="row">
          <input
            type="checkbox"
            checked={profile.price.ignoreFromPrefix}
            onChange={(event) => applyProfile({ ...profile, price: { ...profile.price, ignoreFromPrefix: event.target.checked } })}
          />
          {t('constructor.ignoreFrom')}
        </label>
        <label className="field">
          {t('constructor.priceMin')}
          <input
            type="number"
            value={profile.price.min ?? ''}
            onChange={(event) => applyProfile({ ...profile, price: { ...profile.price, min: event.target.value === '' ? null : Number(event.target.value) } })}
          />
        </label>
        <label className="field">
          {t('constructor.priceMax')}
          <input
            type="number"
            value={profile.price.max ?? ''}
            onChange={(event) => applyProfile({ ...profile, price: { ...profile.price, max: event.target.value === '' ? null : Number(event.target.value) } })}
          />
        </label>
      </div>
      <h2>{t('constructor.exclude')}</h2>
      {profile.exclude.selectors.map((selector) => <div key={selector}>{selector}</div>)}
      {profile.exclude.text.map((phrase) => <div key={phrase}>{phrase}</div>)}
      <div className="row">
        <input value={excludeSelector} placeholder={t('constructor.excludeSelector')} onChange={(event) => setExcludeSelector(event.target.value)} />
        <button
          type="button"
          onClick={() => {
            if (!excludeSelector.trim()) return;
            applyProfile({ ...profile, exclude: { ...profile.exclude, selectors: [...profile.exclude.selectors, excludeSelector.trim()] } });
            setExcludeSelector('');
          }}
        >
          {t('constructor.add')}
        </button>
        <input value={excludeText} placeholder={t('constructor.excludeText')} onChange={(event) => setExcludeText(event.target.value)} />
        <button
          type="button"
          onClick={() => {
            if (!excludeText.trim()) return;
            applyProfile({ ...profile, exclude: { ...profile.exclude, text: [...profile.exclude.text, excludeText.trim()] } });
            setExcludeText('');
          }}
        >
          {t('constructor.add')}
        </button>
      </div>

      <h2>{t('constructor.preview')}</h2>
      <p>
        {t('constructor.dropped')}: {droppedSum}
        {Object.entries(dropped).map(([reason, count]) => ` · ${reason} ${count}`)}
      </p>
      {ready && <p>{t('constructor.ready')}</p>}
      <table className="grid">
        <thead>
          <tr>
            <th>{t('constructor.field.title')}</th>
            <th>{t('constructor.field.price')}</th>
            <th>{t('constructor.field.url')}</th>
            <th>{t('constructor.col.seller')}</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item, index) => (
            <tr key={`${item.url}-${index}`}>
              <td>{item.title}</td>
              <td>{item.price}</td>
              <td>{item.url}</td>
              <td>{item.seller}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h2>{t('constructor.searchPart')}</h2>
      {selectedSiteId && !profile.active && <p className="muted">{t('constructor.legacyParse')}</p>}
      <label className="row">
        <input
          type="checkbox"
          checked={profile.search.enabled}
          onChange={(event) => applyProfile({ ...profile, search: { ...profile.search, enabled: event.target.checked } })}
        />
        {t('constructor.searchEnabled')}
      </label>
      <label className="field">
        {t('constructor.pollInterval')}
        <input
          type="number"
          min={1}
          value={profile.search.pollIntervalMinutes}
          onChange={(event) => applyProfile({ ...profile, search: { ...profile.search, pollIntervalMinutes: Number(event.target.value) || 1 } })}
        />
      </label>
      <label className="field">
        {t('constructor.defaultCondition')}
        <select
          value={profile.search.defaultCondition}
          onChange={(event) => applyProfile({
            ...profile,
            search: { ...profile.search, defaultCondition: event.target.value as ConstructorProfile['search']['defaultCondition'] },
          })}
        >
          <option value="new">{t('constructor.condition.new')}</option>
          <option value="used">{t('constructor.condition.used')}</option>
          <option value="unknown">{t('constructor.condition.unknown')}</option>
        </select>
      </label>

      {notice && <p>{notice}</p>}
      {error && <p className="error">{error}</p>}
      <div className="row">
        <button
          className="primary"
          type="button"
          disabled={saving || !canSave}
          onClick={async () => {
            setSaving(true);
            setError(null);
            try {
              const body = JSON.stringify({ name, domain, urlTemplate: url, profile: { ...profile, active: false } });
              if (selectedSiteId) {
                const site = await api<SiteRow>(`/api/admin/constructor/${selectedSiteId}/profile`, { method: 'PUT', body });
                loadSite({ ...site, name, domain, urlTemplate: url, parseRules: { constructor: { ...profile, active: false } } });
              } else {
                const site = await api<SiteRow>('/api/admin/constructor/save', { method: 'POST', body });
                setSites((list) => [...list, { ...site, name, domain, urlTemplate: url }]);
                setSelectedSiteId(site.id);
                setSearchParams({ site: site.id });
                setProfile({ ...profile, active: false });
              }
              setSaved(true);
              setNotice(t('constructor.draftSaved'));
            } catch (err) {
              setError(explain(err));
            } finally {
              setSaving(false);
            }
          }}
        >
          {t('constructor.save')}
        </button>
        <button
          type="button"
          disabled={!selectedSiteId || !ready}
          onClick={async () => {
            if (!selectedSiteId) return;
            setError(null);
            try {
              await api(`/api/admin/constructor/${selectedSiteId}/profile`, {
                method: 'PUT',
                body: JSON.stringify({ name, domain, urlTemplate: url, profile: { ...profile, active: false } }),
              });
              await api(`/api/admin/constructor/${selectedSiteId}/confirm`, {
                method: 'POST',
                body: JSON.stringify({ url, html, token, domain }),
              });
              setProfile({ ...profile, active: true });
              setNotice(t('constructor.confirmed'));
            } catch (err) {
              setError(explain(err));
            }
          }}
        >
          {t('constructor.confirm')}
        </button>
        <button
          type="button"
          disabled={!selectedSiteId}
          onClick={async () => {
            if (!selectedSiteId) return;
            setError(null);
            try {
              const site = await api<SiteRow>(`/api/admin/constructor/${selectedSiteId}/rollback`, { method: 'POST', body: '{}' });
              loadSite(site);
              setNotice(t('constructor.rolledBack'));
            } catch (err) {
              setError(explain(err));
            }
          }}
        >
          {t('constructor.rollback')}
        </button>
      </div>
      {saving && <ProgressBar />}
      {saved && <p>{t('constructor.saved')}</p>}
    </div>
  );
}
