import { useEffect, useState } from 'react';
import { api, ApiError } from '../lib/api';
import { usePrefs } from '../lib/i18n';
import { inDesktopApp, openExternal } from '../lib/open';
import { allSelected, selectAll, toggleId } from '../lib/selection';

interface FolderRow { id: string; name: string; count: number }
interface SavedLinkRow {
  id: string;
  listingId: string | null;
  url: string;
  addedAt: string;
  snapshot: { title: string; price: number | null; currency: string; site: string; url: string; imageUrl: string | null };
  currentPrice: number | null;
  mark: string | null;
}
interface FolderView { id: string; name: string; links: SavedLinkRow[] }

/** FR-SAVE-001..006: the user's private folders of saved listings. */
export function SavedPage() {
  const { t } = usePrefs();
  const [folders, setFolders] = useState<FolderRow[]>([]);
  const [current, setCurrent] = useState<FolderView | null>(null);
  const [newName, setNewName] = useState('');
  const [rename, setRename] = useState('');
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState('');

  async function loadFolders(select?: string) {
    const list = await api<FolderRow[]>('/api/folders');
    setFolders(list);
    const id = select ?? current?.id ?? list[0]?.id;
    if (id && list.some((folder) => folder.id === id)) await openFolder(id);
    else setCurrent(null);
  }

  async function openFolder(id: string) {
    const view = await api<FolderView>(`/api/folders/${id}`);
    setCurrent(view);
    setRename(view.name);
    setPicked([]);
    setError('');
  }

  useEffect(() => {
    void loadFolders();
  }, []);

  function failed(cause: unknown) {
    setError(cause instanceof ApiError && cause.code === 'folder_name_taken' ? t('saved.nameTaken') : t('common.error'));
  }

  function openLink(link: SavedLinkRow) {
    // FR-VIS-001: a saved link that still points at a known listing records a visit.
    if (link.listingId) void api(`/api/listings/${link.listingId}/visit`, { method: 'POST' }).catch(() => undefined);
  }

  const ids = current?.links.map((link) => link.id) ?? [];

  return (
    <div className="layout">
      <aside className="side stack">
        <strong>{t('saved.folders')}</strong>
        <form
          className="row"
          onSubmit={async (event) => {
            event.preventDefault();
            if (!newName.trim()) return;
            try {
              const created = await api<FolderRow>('/api/folders', { method: 'POST', body: JSON.stringify({ name: newName.trim() }) });
              setNewName('');
              await loadFolders(created.id);
            } catch (cause) {
              failed(cause);
            }
          }}
        >
          <input data-testid="folder-new" placeholder={t('saved.folderName')} value={newName} onChange={(event) => setNewName(event.target.value)} />
          <button type="submit">{t('common.create')}</button>
        </form>
        {folders.length === 0 && <p className="muted">{t('saved.noFolders')}</p>}
        {folders.map((folder) => (
          <button
            key={folder.id}
            type="button"
            className={current?.id === folder.id ? 'primary' : undefined}
            onClick={() => void openFolder(folder.id)}
          >
            {`${folder.name} (${folder.count})`}
          </button>
        ))}
      </aside>
      <section className="main stack">
        <h1>{t('saved.title')}</h1>
        {error && <p className="error">{error}</p>}
        {current && (
          <>
            <form
              className="row"
              onSubmit={async (event) => {
                event.preventDefault();
                if (!rename.trim()) return;
                try {
                  await api(`/api/folders/${current.id}`, { method: 'PATCH', body: JSON.stringify({ name: rename.trim() }) });
                  await loadFolders(current.id);
                } catch (cause) {
                  failed(cause);
                }
              }}
            >
              <input data-testid="folder-rename" value={rename} onChange={(event) => setRename(event.target.value)} />
              <button type="submit">{t('saved.rename')}</button>
              <button
                type="button"
                onClick={async () => {
                  if (!confirm(t('saved.deleteConfirm'))) return;
                  await api(`/api/folders/${current.id}`, { method: 'DELETE' });
                  setCurrent(null);
                  await loadFolders('');
                }}
              >
                {t('saved.deleteFolder')}
              </button>
              <button
                type="button"
                disabled={picked.length === 0}
                onClick={async () => {
                  await api(`/api/folders/${current.id}/links/remove`, { method: 'POST', body: JSON.stringify({ linkIds: picked }) });
                  await loadFolders(current.id);
                }}
              >
                {t('saved.removeSelected')}
              </button>
            </form>
            {current.links.length === 0 ? (
              <p className="muted">{t('saved.emptyFolder')}</p>
            ) : (
              <div className="table-wrap">
                <table className="grid">
                  <thead>
                    <tr>
                      <th className="pick">
                        <input
                          type="checkbox"
                          aria-label={t('bulk.selectAll')}
                          checked={allSelected(picked, ids)}
                          onChange={() => setPicked((list) => (allSelected(list, ids) ? [] : selectAll(list, ids)))}
                        />
                      </th>
                      <th>{t('results.title')}</th>
                      <th>{t('results.price')}</th>
                      <th>{t('results.site')}</th>
                      <th>{t('saved.addedAt')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {current.links.map((link) => (
                      <tr key={link.id} className={picked.includes(link.id) ? 'picked' : undefined}>
                        <td className="pick">
                          <input
                            type="checkbox"
                            aria-label={t('bulk.selectRow')}
                            checked={picked.includes(link.id)}
                            onChange={() => setPicked((list) => toggleId(list, link.id))}
                          />
                        </td>
                        <td>
                          {link.snapshot.imageUrl && <img className="thumb" alt="" src={link.snapshot.imageUrl} />}{' '}
                          <a
                            className="title-link"
                            href={link.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={(event) => {
                              openLink(link);
                              if (inDesktopApp()) {
                                event.preventDefault();
                                void openExternal(link.url);
                              }
                            }}
                            onAuxClick={(event) => {
                              if (event.button === 1) openLink(link);
                            }}
                          >
                            {link.snapshot.title}
                          </a>
                          {link.mark && <span className={`badge mark-${link.mark}`}>{t(`marks.${link.mark}`)}</span>}
                        </td>
                        <td>
                          {`${link.snapshot.price ?? ''} ${link.snapshot.currency}`}
                          {link.currentPrice != null && link.snapshot.price != null && link.currentPrice !== link.snapshot.price && (
                            <div className="muted">{t('saved.priceNow', { price: link.currentPrice })}</div>
                          )}
                        </td>
                        <td>{link.snapshot.site}</td>
                        <td>{link.addedAt.slice(0, 10)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
