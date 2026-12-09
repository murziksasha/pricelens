import { useEffect, useMemo, useState } from 'react';
import { useOutletContext } from 'react-router-dom';
import type { Me } from '../App';
import { api, ApiError } from '../lib/api';
import { inDesktopApp, openExternal } from '../lib/open';
import { allSelected, planBulkPurchase, selectAll, toggleId } from '../lib/selection';
import { usePrefs } from '../lib/i18n';
import { ProgressBar } from '../components/ProgressBar';
import { PriceHistory } from '../components/PriceHistory';

interface SiteRow { id: string; name: string; selected: boolean; enabled: boolean }
interface GroupRow { id: string; name: string; siteIds: string[] }
interface FolderRow { id: string; name: string; count: number }
type BulkStatus = 'interesting' | 'rejected' | 'contacted';
interface ResultRow {
  listingId: string;
  title: string;
  price: number;
  currency: string;
  priceUah: number | null;
  url: string;
  siteName: string;
  location: string | null;
  condition: string;
  imageUrl: string | null;
  visited: { login: string | null; visitedAt: string } | null;
  mark: string | null;
  duplicateOf: string | null;
  priceDropped: boolean;
  priceDrop: number | null;
  daysListed: number;
  sellerHint: 'negotiable' | 'motivated' | null;
  buyBelow: number | null;
  deal: { label: string; score: number | null };
  profit: number | null;
  expectedSource: 'manual' | 'own_sales' | 'asking_median' | 'none';
  expectedSamples: number;
  groupName: string | null;
  groupId: string | null;
  newRange: { min: number; max: number } | null;
  usedRange: { min: number; max: number } | null;
  defects: string[];
  partsRange: { min: number; max: number } | null;
  bought: { count: number; lastPrice: number; lastAt: string } | null;
  priceHint: number | null;
  specs: Record<string, string | number | null> | null;
  seller: string | null;
}

const COLUMNS = ['title', 'price', 'site', 'location', 'condition', 'deal'] as const;

export function SearchPage() {
  const { t } = usePrefs();
  const { me } = useOutletContext<{ me: Me }>();
  const [sites, setSites] = useState<SiteRow[]>([]);
  const [groups, setGroups] = useState<GroupRow[]>([]);
  const [query, setQuery] = useState('');
  const [priceMin, setPriceMin] = useState('');
  const [priceMax, setPriceMax] = useState('');
  const [condition, setCondition] = useState('');
  const [city, setCity] = useState('');
  const [rows, setRows] = useState<ResultRow[]>([]);
  const [runs, setRuns] = useState<Array<{ siteName: string; status: string; error: string | null }>>([]);
  const [hideVisited, setHideVisited] = useState(false);
  const [cursor, setCursor] = useState(0);
  const [picked, setPicked] = useState<string[]>([]);
  const [compare, setCompare] = useState(false);
  const [buy, setBuy] = useState<ResultRow | null>(null);
  const [note, setNote] = useState('');
  const [cols, setCols] = useState<string[]>(() => JSON.parse(localStorage.getItem('pricelens.cols') || 'null') || [...COLUMNS]);
  const [filter, setFilter] = useState('');
  const [searching, setSearching] = useState(false);
  const [failed, setFailed] = useState(false);
  const [savingPurchase, setSavingPurchase] = useState(false);
  const [recentPurchases, setRecentPurchases] = useState<Array<{ id: string; purchasedAt: string; items: Array<{ title: string }> }>>([]);
  const [addTo, setAddTo] = useState('');
  const [bulkMsg, setBulkMsg] = useState('');
  const [bulkBuy, setBulkBuy] = useState<ResultRow[] | null>(null);
  const [savingBulk, setSavingBulk] = useState(false);
  const [saveOpen, setSaveOpen] = useState(false);
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [targetFolder, setTargetFolder] = useState('');
  const [newFolder, setNewFolder] = useState('');
  const [saveError, setSaveError] = useState('');

  useEffect(() => {
    if (!buy) return;
    setAddTo('');
    api<{ items: typeof recentPurchases }>('/api/purchases')
      .then((data) => setRecentPurchases(data.items.slice(0, 10)))
      .catch(() => setRecentPurchases([]));
  }, [buy]);

  useEffect(() => {
    api<{ sites: SiteRow[]; groups: GroupRow[] }>('/api/me/sites').then((data) => {
      setSites(data.sites.filter((site) => site.enabled));
      setGroups(data.groups);
    });
  }, []);

  const visible = useMemo(() => {
    return rows.filter((row) => {
      if (hideVisited && row.visited) return false;
      if (filter && !`${row.title} ${row.siteName} ${row.location ?? ''}`.toLowerCase().includes(filter.toLowerCase())) return false;
      return true;
    });
  }, [rows, hideVisited, filter]);

  const visibleIds = useMemo(() => visible.map((row) => row.listingId), [visible]);
  // Bulk actions act on selected rows of the current results (FR-VIS-007).
  const pickedRows = useMemo(() => rows.filter((row) => picked.includes(row.listingId)), [rows, picked]);

  function patchRows(ids: string[], patch: Partial<ResultRow>) {
    setRows((current) => current.map((row) => (ids.includes(row.listingId) ? { ...row, ...patch } : row)));
  }

  function visitedNow() {
    return { login: me?.login ?? null, visitedAt: new Date().toISOString() };
  }

  /** FR-VIS-001: opening a listing through the app records a visit. */
  function recordVisit(row: ResultRow) {
    patchRows([row.listingId], { visited: visitedNow() });
    void api(`/api/listings/${row.listingId}/visit`, { method: 'POST' }).catch(() => undefined);
  }

  /** FR-UI-008: Enter on the current row; also used for links outside the table. */
  function openRow(row: ResultRow) {
    recordVisit(row);
    void openExternal(row.url);
  }

  async function markOne(row: ResultRow, status: BulkStatus) {
    await api(`/api/listings/${row.listingId}/mark`, { method: 'POST', body: JSON.stringify({ status }) });
    patchRows([row.listingId], { mark: status });
  }

  async function bulkVisit() {
    const ids = pickedRows.map((row) => row.listingId);
    if (ids.length === 0) return;
    await api('/api/listings/bulk-visit', { method: 'POST', body: JSON.stringify({ listingIds: ids }) });
    patchRows(ids, { visited: visitedNow() });
    setBulkMsg(t('bulk.done', { count: ids.length }));
  }

  async function bulkMark(status: BulkStatus) {
    const ids = pickedRows.map((row) => row.listingId);
    if (ids.length === 0) return;
    await api('/api/listings/bulk-mark', { method: 'POST', body: JSON.stringify({ listingIds: ids, status }) });
    patchRows(ids, { mark: status });
    setBulkMsg(t('bulk.done', { count: ids.length }));
  }

  /** FR-BUY-007: bought for a selection opens one simplified purchase form. */
  function startBulkBuy() {
    const plan = planBulkPurchase(pickedRows);
    if (!plan.ok) {
      setBulkMsg(t(`bulk.error.${plan.error}`));
      return;
    }
    setBulkBuy(pickedRows);
  }

  async function openSave() {
    setSaveError('');
    setNewFolder('');
    const list = await api<FolderRow[]>('/api/folders');
    setFolders(list);
    setTargetFolder(list[0]?.id ?? '');
    setSaveOpen(true);
  }

  /** FR-SAVE-003: save the selection into an existing or a new folder. */
  async function saveToFolder() {
    const ids = pickedRows.map((row) => row.listingId);
    if (ids.length === 0) return;
    setSaveError('');
    try {
      let folderId = targetFolder;
      if (!folderId) {
        if (!newFolder.trim()) {
          setSaveError(t('saved.nameRequired'));
          return;
        }
        folderId = (await api<FolderRow>('/api/folders', { method: 'POST', body: JSON.stringify({ name: newFolder.trim() }) })).id;
      }
      const result = await api<{ added: number; skipped: number }>(`/api/folders/${folderId}/links`, {
        method: 'POST',
        body: JSON.stringify({ listingIds: ids }),
      });
      setSaveOpen(false);
      setBulkMsg(t('saved.added', { added: result.added, skipped: result.skipped }));
    } catch (error) {
      setSaveError(error instanceof ApiError && error.code === 'folder_name_taken' ? t('saved.nameTaken') : t('common.error'));
    }
  }

  function toggle(id: string) {
    setSites((current) => current.map((site) => (site.id === id ? { ...site, selected: !site.selected } : site)));
  }

  async function search() {
    const siteIds = sites.filter((site) => site.selected).map((site) => site.id);
    if (!query || siteIds.length === 0) return;
    setSearching(true);
    setFailed(false);
    setRuns([]);
    setPicked([]);
    setBulkMsg('');
    try {
      const created = await api<{ id: string }>('/api/searches', {
        method: 'POST',
        body: JSON.stringify({
          query,
          siteIds,
          filters: {
            priceMin: priceMin ? Number(priceMin) : null,
            priceMax: priceMax ? Number(priceMax) : null,
            condition: condition || null,
            city: city || null,
          },
        }),
      });
      let done = false;
      while (!done) {
        const view = await api<{ done: boolean; failed?: boolean; rows: ResultRow[]; runs: typeof runs }>(`/api/searches/${created.id}`);
        setRows(view.rows);
        setRuns(view.runs);
        done = view.done;
        if (view.failed) setFailed(true);
        if (!done) await new Promise((resolve) => setTimeout(resolve, 400));
      }
    } finally {
      setSearching(false);
    }
  }

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement;
      const tag = target.tagName;
      const typing = tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
      if (event.key === '/' && !typing) {
        event.preventDefault();
        document.getElementById('q')?.focus();
        return;
      }
      // FR-UI-005: shortcuts never fire while typing, with a drawer form open, or with Ctrl/Cmd/Alt (keeps Ctrl+R etc.).
      if (typing || buy || bulkBuy || saveOpen) return;
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === 'Escape') {
        setPicked([]);
        return;
      }
      const row = visible[cursor];
      if (!row) return;
      const key = event.key.toLowerCase();
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        setCursor((value) => Math.min(visible.length - 1, value + 1));
      }
      if (event.key === 'ArrowUp') {
        event.preventDefault();
        setCursor((value) => Math.max(0, value - 1));
      }
      if (key === 'v') recordVisit(row);
      if (key === 'i') void markOne(row, 'interesting');
      if (key === 'r') void markOne(row, 'rejected');
      if (key === 'b') setBuy(row);
      if (event.key === ' ' && tag !== 'BUTTON' && tag !== 'A') {
        event.preventDefault();
        setPicked((current) => toggleId(current, row.listingId));
      }
      // A focused link or button handles Enter itself (the search button would re-run the search).
      if (event.key === 'Enter' && tag !== 'A' && tag !== 'BUTTON') {
        event.preventDefault();
        openRow(row);
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [cursor, visible, buy, bulkBuy, saveOpen, me]);

  const start = Math.max(0, cursor - 20);
  const windowRows = visible.slice(start, start + 60);

  return (
    <div className="layout">
      <aside className="side stack">
        <strong>{t('search.sites')}</strong>
        <div className="row">
          <button type="button" onClick={() => setSites((list) => list.map((site) => ({ ...site, selected: true })))}>{t('search.all')}</button>
          <button type="button" onClick={() => setSites((list) => list.map((site) => ({ ...site, selected: false })))}>{t('search.none')}</button>
          <button type="button" onClick={() => setSites((list) => list.map((site) => ({ ...site, selected: !site.selected })))}>{t('search.invert')}</button>
        </div>
        {groups.map((group) => (
          <button key={group.id} type="button" onClick={() => setSites((list) => list.map((site) => ({ ...site, selected: group.siteIds.includes(site.id) })))}>
            {group.name}
          </button>
        ))}
        {sites.map((site) => (
          <label key={site.id} className="row">
            <input data-testid={`site-${site.name}`} type="checkbox" checked={site.selected} onChange={() => toggle(site.id)} />
            {site.name}
          </label>
        ))}
        <label className="field">{t('search.priceMin')}<input value={priceMin} onChange={(event) => setPriceMin(event.target.value)} /></label>
        <label className="field">{t('search.priceMax')}<input value={priceMax} onChange={(event) => setPriceMax(event.target.value)} /></label>
        <label className="field">
          {t('search.condition')}
          <select value={condition} onChange={(event) => setCondition(event.target.value)}>
            <option value="">{t('search.conditionAny')}</option>
            <option value="new">{t('search.conditionNew')}</option>
            <option value="used">{t('search.conditionUsed')}</option>
          </select>
        </label>
        <label className="field">{t('search.city')}<input value={city} onChange={(event) => setCity(event.target.value)} /></label>
      </aside>
      <section className="main stack">
        <form className="row" onSubmit={(event) => { event.preventDefault(); void search(); }}>
          <input id="q" data-testid="search" placeholder={t('search.placeholder')} value={query} onChange={(event) => setQuery(event.target.value)} />
          <button className="primary" type="submit">{t('search.submit')}</button>
          <label className="row"><input type="checkbox" checked={hideVisited} onChange={(event) => setHideVisited(event.target.checked)} />{t('results.hideVisited')}</label>
          <input placeholder={t('results.filter')} value={filter} onChange={(event) => setFilter(event.target.value)} />
          <button type="button" onClick={() => setCompare(true)}>{t('compare.title')}</button>
        </form>
        {searching && (
          runs.length > 0 ? (
            <ProgressBar
              value={runs.filter((run) => run.status === 'complete' || run.status === 'error').length}
              max={runs.length}
              label={t('search.progress', {
                done: runs.filter((run) => run.status === 'complete' || run.status === 'error').length,
                total: runs.length,
              })}
            />
          ) : (
            <ProgressBar />
          )
        )}
        <p className="muted">{t('shortcuts.hint')}</p>
        {failed && (
          <p className="error">
            {t('search.failed')}{' '}
            <button type="button" onClick={() => search()}>
              {t('search.retry')}
            </button>
          </p>
        )}
        {runs.some((run) => run.status === 'error') && (
          <p className="error">{t('search.partial')}: {runs.filter((run) => run.error).map((run) => `${run.siteName} (${run.error})`).join(', ')}</p>
        )}
        <div className="row">
          {COLUMNS.map((column) => (
            <label key={column} className="row">
              <input
                type="checkbox"
                checked={cols.includes(column)}
                onChange={() => {
                  const next = cols.includes(column) ? cols.filter((item) => item !== column) : [...cols, column];
                  setCols(next);
                  localStorage.setItem('pricelens.cols', JSON.stringify(next));
                }}
              />
              {t(`results.${column === 'site' ? 'site' : column === 'title' ? 'title' : column === 'price' ? 'price' : column === 'location' ? 'location' : column === 'condition' ? 'condition' : 'deal'}`)}
            </label>
          ))}
        </div>
        <div className="row bulk-bar" data-testid="bulk-bar">
          <button type="button" data-testid="select-all" onClick={() => setPicked((current) => selectAll(current, visibleIds))}>{t('bulk.selectAll')}</button>
          <button type="button" data-testid="clear-selection" disabled={picked.length === 0} onClick={() => setPicked([])}>{t('bulk.clear')}</button>
          <span className="muted">{t('bulk.selected', { count: pickedRows.length })}</span>
          <button type="button" data-testid="bulk-visited" disabled={pickedRows.length === 0} onClick={() => void bulkVisit()}>{t('bulk.visited')}</button>
          <button type="button" data-testid="bulk-interesting" disabled={pickedRows.length === 0} onClick={() => void bulkMark('interesting')}>{t('marks.interesting')}</button>
          <button type="button" data-testid="bulk-rejected" disabled={pickedRows.length === 0} onClick={() => void bulkMark('rejected')}>{t('marks.rejected')}</button>
          <button type="button" data-testid="bulk-bought" disabled={pickedRows.length === 0} onClick={startBulkBuy}>{t('marks.bought')}</button>
          <button type="button" data-testid="bulk-save" disabled={pickedRows.length === 0} onClick={() => void openSave()}>{t('saved.saveTo')}</button>
          {bulkMsg && <span className="muted">{bulkMsg}</span>}
        </div>
        <div className="table-wrap" tabIndex={0} data-testid="results">
          <table className="grid">
            <thead>
              <tr>
                <th className="pick">
                  <input
                    type="checkbox"
                    aria-label={t('bulk.selectAll')}
                    checked={allSelected(picked, visibleIds)}
                    onChange={() =>
                      setPicked((current) =>
                        allSelected(current, visibleIds) ? current.filter((id) => !visibleIds.includes(id)) : selectAll(current, visibleIds),
                      )
                    }
                  />
                </th>
                {cols.includes('title') && <th>{t('results.title')}</th>}
                {cols.includes('price') && <th>{t('results.price')}</th>}
                {cols.includes('site') && <th>{t('results.site')}</th>}
                {cols.includes('location') && <th>{t('results.location')}</th>}
                {cols.includes('condition') && <th>{t('results.condition')}</th>}
                {cols.includes('deal') && <th>{t('results.deal')}</th>}
              </tr>
            </thead>
            <tbody>
              {windowRows.map((row, index) => {
                const absolute = start + index;
                return (
                  <tr
                    key={row.listingId}
                    className={`${row.visited ? 'dim' : ''} ${absolute === cursor ? 'selected' : ''} ${picked.includes(row.listingId) ? 'picked' : ''}`}
                    onClick={(event) => {
                      setCursor(absolute);
                      const el = event.target as HTMLElement;
                      // Keep keyboard focus on the table so Enter / V / I / R / B act on this row (FR-UI-005).
                      if (!el.closest('a, input, button, select, label')) {
                        (event.currentTarget.closest('.table-wrap') as HTMLElement | null)?.focus({ preventScroll: true });
                        // FR-UI-006: Ctrl/Cmd+click on the row (not on the title link) toggles selection.
                        if (event.ctrlKey || event.metaKey) setPicked((current) => toggleId(current, row.listingId));
                      }
                    }}
                  >
                    <td className="pick">
                      <input
                        type="checkbox"
                        data-testid={`pick-${row.listingId}`}
                        aria-label={t('bulk.selectRow')}
                        checked={picked.includes(row.listingId)}
                        onChange={() => setPicked((current) => toggleId(current, row.listingId))}
                      />
                    </td>
                    {cols.includes('title') && (
                      <td>
                        {row.imageUrl && <img className="thumb" alt="" src={row.imageUrl} />}{' '}
                        <a
                          className="title-link"
                          data-testid={`open-${row.listingId}`}
                          href={row.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          onClick={(event) => {
                            // FR-UI-008: plain click / Ctrl+click / middle click use the browser's own new-tab handling.
                            recordVisit(row);
                            if (inDesktopApp()) {
                              event.preventDefault();
                              void openExternal(row.url);
                            }
                          }}
                          onAuxClick={(event) => {
                            if (event.button === 1) recordVisit(row);
                          }}
                        >
                          {row.title}
                        </a>
                        {row.mark && <span className={`badge mark-${row.mark}`}>{t(`marks.${row.mark}`)}</span>}
                        {row.visited && <span className="badge">{t('results.openedBy', { user: row.visited.login || t('users.deletedAccount'), date: row.visited.visitedAt.slice(0, 10) })}</span>}
                        {row.duplicateOf && <span className="badge">{t('results.duplicate')}</span>}
                        {row.defects?.map((tag) => <span key={tag} className="badge bad">{t(`results.defect.${tag}`)}</span>)}
                        {row.priceDropped && (
                          <span className="badge warn">
                            {t('results.priceDrop')}
                            {row.priceDrop != null && ` −${Math.round(row.priceDrop)}`}
                          </span>
                        )}
                        <span className="muted"> {t('results.daysListed', { count: row.daysListed })}</span>
                        {row.sellerHint && <span className="badge deal">{t(`results.sellerHint.${row.sellerHint}`)}</span>}
                        {row.bought && <span className="badge">{t('purchase.badge', { count: row.bought.count, price: row.bought.lastPrice, date: row.bought.lastAt.slice(0, 10) })}</span>}
                        {row.priceHint != null && row.priceHint > 0 && <span className="badge deal">{t('purchase.cheaper', { amount: Math.round(row.priceHint) })}</span>}
                        {row.groupName && <span className="muted"> {row.groupName}</span>}
                        {row.newRange && <span className="muted"> {t('groups.rangeNew')} {row.newRange.min}-{row.newRange.max}</span>}
                        {row.usedRange && <span className="muted"> {t('groups.rangeUsed')} {row.usedRange.min}-{row.usedRange.max}</span>}
                        {row.partsRange && <span className="muted"> {t('groups.rangeParts')} {row.partsRange.min}-{row.partsRange.max}</span>}
                        {absolute === cursor && row.groupId && <PriceHistory groupId={row.groupId} />}
                      </td>
                    )}
                    {cols.includes('price') && (
                      <td>
                        {row.price} {row.currency}
                        {row.currency !== 'UAH' && row.priceUah != null && (
                          <div className="muted">{t('results.approxUah', { amount: Math.round(row.priceUah) })}</div>
                        )}
                      </td>
                    )}
                    {cols.includes('site') && <td>{row.siteName}</td>}
                    {cols.includes('location') && <td>{row.location}</td>}
                    {cols.includes('condition') && <td>{row.condition}</td>}
                    {cols.includes('deal') && (
                      <td>
                        <span className={`badge ${row.deal.label === 'deal' ? 'deal' : row.deal.label === 'yellow' ? 'warn' : ''}`}>
                          {row.deal.label === 'insufficient' ? t('results.insufficient') : `${Math.round((row.deal.score || 0) * 100)}%`}
                        </span>
                        {row.buyBelow != null && (
                          <span className={`badge ${row.priceUah != null && row.priceUah <= row.buyBelow ? 'deal' : ''}`}>
                            {t('results.buyBelow', { amount: row.buyBelow })}
                          </span>
                        )}
                        {row.profit != null && (
                          <span className="muted">
                            {' '}
                            {t('results.profit')} {Math.round(row.profit)}{' '}
                            <span className="badge">{t(`results.saleSource.${row.expectedSource}`, { count: row.expectedSamples })}</span>
                          </span>
                        )}
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {!searching && visible.length === 0 && <p className="muted">{t('search.noResults')}</p>}
        </div>
      </section>
      {compare && (
        <div className="drawer">
          <div className="row">
            <strong>{t('compare.title')}</strong>
            <button type="button" onClick={() => setCompare(false)}>{t('common.close')}</button>
          </div>
          {picked.length === 0 && <p>{t('compare.empty')}</p>}
          <div className="compare">
            {rows.filter((row) => picked.includes(row.listingId)).map((row) => (
              <article key={row.listingId} className="card stack">
                <strong>{row.title}</strong>
                <span>{row.price} {row.currency}</span>
                <span>{row.siteName}</span>
                <span>{row.seller}</span>
                <span>{row.condition}</span>
                <span>{row.specs ? JSON.stringify(row.specs) : ''}</span>
                <a
                  href={row.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={(event) => {
                    recordVisit(row);
                    if (inDesktopApp()) {
                      event.preventDefault();
                      void openExternal(row.url);
                    }
                  }}
                >
                  {t('compare.link')}
                </a>
              </article>
            ))}
          </div>
        </div>
      )}
      {buy && (
        <form
          className="drawer stack"
          onSubmit={async (event) => {
            event.preventDefault();
            setSavingPurchase(true);
            try {
              const data = new FormData(event.currentTarget);
              const item = { listingId: buy.listingId, qty: Number(data.get('qty') || 1), unitPrice: Number(data.get('price')) };
              if (addTo) {
                await api(`/api/purchases/${addTo}/items`, { method: 'POST', body: JSON.stringify(item) });
              } else {
                await api('/api/purchases', {
                  method: 'POST',
                  body: JSON.stringify({ items: [item], note: String(data.get('note') || ''), currency: buy.currency }),
                });
              }
              if (note) {
                await api(`/api/listings/${buy.listingId}/notes`, { method: 'POST', body: JSON.stringify({ body: note, shared: false }) });
              }
              patchRows([buy.listingId], { mark: 'bought' });
              setBuy(null);
            } finally {
              setSavingPurchase(false);
            }
          }}
        >
          <strong>{t('purchase.formTitle')}</strong>
          <label className="field">{t('purchase.unitPrice')}<input name="price" defaultValue={buy.price} /></label>
          <label className="field">{t('common.quantity')}<input name="qty" defaultValue={1} /></label>
          <label className="field">{t('common.note')}<input name="note" value={note} onChange={(event) => setNote(event.target.value)} /></label>
          <label className="field">
            {t('purchase.addTo')}
            <select value={addTo} onChange={(event) => setAddTo(event.target.value)}>
              <option value="">{t('purchase.newPurchase')}</option>
              {recentPurchases.map((row) => (
                <option key={row.id} value={row.id}>
                  {`${row.purchasedAt.slice(0, 10)} · ${row.items.map((item) => item.title).join(', ').slice(0, 60)}`}
                </option>
              ))}
            </select>
          </label>
          <div className="row">
            <button className="primary" type="submit" disabled={savingPurchase}>{t('common.save')}</button>
            <button type="button" onClick={() => setBuy(null)}>{t('common.cancel')}</button>
          </div>
          {savingPurchase && <ProgressBar />}
        </form>
      )}
      {bulkBuy && (
        <form
          className="drawer stack"
          data-testid="bulk-buy"
          onSubmit={async (event) => {
            event.preventDefault();
            const data = new FormData(event.currentTarget);
            const plan = planBulkPurchase(bulkBuy);
            if (!plan.ok) return;
            setSavingBulk(true);
            try {
              const items = plan.items.map((item) => ({
                listingId: item.listingId,
                qty: Number(data.get(`qty-${item.listingId}`) || 1),
                unitPrice: Number(data.get(`price-${item.listingId}`) ?? item.unitPrice),
              }));
              await api('/api/purchases', {
                method: 'POST',
                body: JSON.stringify({ items, currency: plan.currency, note: String(data.get('note') || '') || undefined }),
              });
              patchRows(items.map((item) => item.listingId), { mark: 'bought' });
              setBulkMsg(t('bulk.done', { count: items.length }));
              setBulkBuy(null);
            } finally {
              setSavingBulk(false);
            }
          }}
        >
          <strong>{t('bulk.buyTitle', { count: bulkBuy.length })}</strong>
          <p className="muted">{t('bulk.buyHint')}</p>
          <table className="grid">
            <thead>
              <tr>
                <th>{t('results.title')}</th>
                <th>{t('purchase.unitPrice')}</th>
                <th>{t('common.quantity')}</th>
              </tr>
            </thead>
            <tbody>
              {bulkBuy.map((row) => (
                <tr key={row.listingId}>
                  <td>{row.title}</td>
                  <td><input name={`price-${row.listingId}`} defaultValue={row.price} /></td>
                  <td><input name={`qty-${row.listingId}`} defaultValue={1} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          <label className="field">{t('common.note')}<input name="note" /></label>
          <div className="row">
            <button className="primary" type="submit" disabled={savingBulk}>{t('common.save')}</button>
            <button type="button" onClick={() => setBulkBuy(null)}>{t('common.cancel')}</button>
          </div>
          {savingBulk && <ProgressBar />}
        </form>
      )}
      {saveOpen && (
        <form
          className="drawer stack"
          data-testid="save-drawer"
          onSubmit={(event) => {
            event.preventDefault();
            void saveToFolder();
          }}
        >
          <strong>{t('saved.saveTitle', { count: pickedRows.length })}</strong>
          <label className="field">
            {t('saved.folder')}
            <select data-testid="save-folder" value={targetFolder} onChange={(event) => setTargetFolder(event.target.value)}>
              {folders.map((folder) => (
                <option key={folder.id} value={folder.id}>{`${folder.name} (${folder.count})`}</option>
              ))}
              <option value="">{t('saved.newFolder')}</option>
            </select>
          </label>
          {targetFolder === '' && (
            <label className="field">
              {t('saved.folderName')}
              <input data-testid="new-folder-name" value={newFolder} onChange={(event) => setNewFolder(event.target.value)} />
            </label>
          )}
          {saveError && <p className="error">{saveError}</p>}
          <div className="row">
            <button className="primary" type="submit">{t('common.save')}</button>
            <button type="button" onClick={() => setSaveOpen(false)}>{t('common.cancel')}</button>
          </div>
        </form>
      )}
    </div>
  );
}
