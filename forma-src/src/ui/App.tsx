import React, { useEffect, useRef, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import type { Project, ProductConfig } from '../core/schema';
import { PROJECT_SCHEMA, PROJECT_VERSION } from '../core/schema';
import { CATS, blank, STYLE_NAMES, type CatalogItem } from '../core/catalog';
import { buildModel } from '../core/engine';
import { listProjects, saveProject, deleteProject, type Stored } from '../platform/store';
import { ProjectWrites } from '../platform/projectWrites';
import { isNative, pickFile, readText, saveFile } from '../platform/files';
import { migrateProject } from '../core/migrate';
import { Editor } from './Editor';
import { Docs } from './Docs';
import { Toaster, toast, Modal, Boundary } from './common';
import { projectJson, safeName } from '../docs/bundle';
import { thumb } from './offscreen';

export const APP_VERSION = '1.2.5';
export type DiskState = 'idle' | 'saving' | 'error';
const PIN_HASH = '3f83c39e586b757844029ad05bdde398b8df962206745d31450bb4cacee3fe1d';
async function sha(s: string) { const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)); return [...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join(''); }
const uid = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
function newProject(name: string, config: ProductConfig): Stored {
  const now = new Date().toISOString();
  return { schema: PROJECT_SCHEMA, version: PROJECT_VERSION, id: uid(), name, created: now, updated: now, config: JSON.parse(JSON.stringify(config)), prices: null, photos: [], docVersion: 1, draft: true };
}
type Route = { s: 'home' } | { s: 'edit'; id: string } | { s: 'docs'; id: string };
function parseHash(): Route { const h = location.hash.replace(/^#\/?/, '').split('/'); if (h[0] === 'p' && h[1]) return h[2] === 'docs' ? { s: 'docs', id: h[1] } : { s: 'edit', id: h[1] }; return { s: 'home' }; }

function Lock({ onOk }: { onOk: () => void }) {
  const [v, setV] = useState(''), [e, setE] = useState('');
  const go = async () => { if (await sha('forma-pin|' + v.trim()) === PIN_HASH) onOk(); else { setE('Неверный PIN'); setV(''); } };
  return <div className="lock"><div className="card">
    <div style={{ fontSize: 40 }}>🪑</div><b style={{ fontSize: 20 }}>Форма</b><span className="muted">Введите PIN для входа</span>
    <input type="password" inputMode="numeric" autoFocus value={v} onChange={x => setV(x.target.value)} onKeyDown={x => { if (x.key === 'Enter') go(); }} aria-label="PIN" data-testid="pin" />
    <button className="btn" onClick={go}>Войти</button><small style={{ color: 'var(--err)', minHeight: 18 }} role="alert">{e}</small>
    <p className="hint">Блокировка закрывает интерфейс, но не шифрует проекты на устройстве.</p>
  </div></div>;
}

function Home({ open, create, projects, reload }: { open: (id: string) => void; create: (name: string, c: ProductConfig) => Promise<void>; projects: Stored[]; reload: () => Promise<void> }) {
  const [cat, setCat] = useState<ProductConfig['category']>('nightstand');
  const [th, setTh] = useState<Record<string, string>>({});
  const [del, setDel] = useState<Stored | null>(null);
  const opening = useRef(false);
  const [busy, setBusy] = useState(false);
  const runOpen = async (work: () => Promise<void>) => {
    if (opening.current) return;
    opening.current = true; setBusy(true);
    try { await work(); }
    catch (e: any) { toast(e instanceof SyntaxError ? 'Файл повреждён: это не JSON.' : 'Не удалось открыть проект: ' + (e?.message || 'Попробуйте снова.')); }
    finally { opening.current = false; setBusy(false); }
  };
  const start = (name: string, config: ProductConfig) => void runOpen(() => create(name, config));
  const items: CatalogItem[] = CATS.find(x => x.id === cat)!.items;
  useEffect(() => { let alive = true; (async () => { for (const it of CATS.flatMap(x => x.items)) { if (!alive) return; await new Promise(r => setTimeout(r, 10)); try { const u = thumb(it.config, it.id); setTh(t => ({ ...t, [it.id]: u })); } catch { /* без превью */ } } })(); return () => { alive = false; }; }, []);
  const importJson = () => void runOpen(async () => {
    const f = await pickFile('application/json,.json'); if (!f) return;
    const p = migrateProject(JSON.parse(await readText(f))); const s: Stored = { ...p, id: uid(), updated: new Date().toISOString(), draft: false }; await saveProject(s); await reload(); toast('Проект открыт из файла'); open(s.id);
  });
  const logout = () => { if (isNative()) location.reload(); else { try { sessionStorage.removeItem('sotka-gate'); } catch { /* */ } location.reload(); } };
  return <>
    <div className="top"><h1>Форма — дизайнерская мебель</h1>
      {!isNative() && <a className="btn sm sec" href="/sotka/hub/">Все приложения</a>}
      <button className="btn sm ghost" onClick={logout}>Выйти</button></div>
    <div className="wrap">
      <div className="hero"><div><h2>Выбрал → настроил → посмотрел → скачал</h2><p>Выберите модель, измените размеры, материалы и цвет — 3D-модель, чертежи, деталировка и смета пересчитаются сразу.</p></div></div>
      <div className="cats">
        {CATS.map(k => <button key={k.id} className={'cat' + (cat === k.id ? ' on' : '')} onClick={() => setCat(k.id)} data-testid={'cat-' + k.id}><i>{k.icon}</i><div><b>{k.name}</b><span>{k.items.length} моделей</span></div></button>)}
      </div>
      <div className="grid">
        {items.map(it => <button key={it.id} className="model" disabled={busy} onClick={() => start(it.name, it.config)} data-testid={'m-' + it.id}>
          {th[it.id] ? <img className="pv" src={th[it.id]} alt={'Превью ' + it.name} /> : <span className="pv" />}
          <span className="tx"><span className="st">{STYLE_NAMES[it.config.style]}</span><br /><b>{it.name}</b><p>{it.blurb}</p><p className="small">{it.config.size.width}×{it.config.size.height}×{it.config.size.depth} мм</p></span></button>)}
        <button className="model new" disabled={busy} onClick={() => start(({ nightstand: 'Моя тумба', wardrobe: 'Мой шкаф', dresser: 'Моё трюмо', bed: 'Моя кровать' } as const)[cat], blank(cat))} data-testid="m-new"><span className="pv">＋</span><span className="tx"><b>Создать свою модель</b><p>Пустой корпус — настройте всё сами.</p></span></button>
      </div>
      <div className="sec-h"><h3>Мои проекты</h3><button className="btn sm sec" disabled={busy} onClick={importJson}>Открыть файл проекта</button></div>
      {busy && <p className="hint" role="status" data-testid="opening-project">Открываем проект… Дождитесь завершения.</p>}
      {!projects.length ? <p className="muted">Пока пусто. Проект сохраняется автоматически, как только вы начнёте настройку.</p> :
        <div className="plist">{projects.map(p => <div className="prow" key={p.id}>
          {th['p:' + p.id] ? <img src={th['p:' + p.id]} alt="" /> : <ThumbP p={p} onReady={u => setTh(t => ({ ...t, ['p:' + p.id]: u }))} />}
          <div className="t"><b>{p.name}</b>{p.draft && <span className="badge rv" style={{ marginLeft: 6 }}>черновик</span>}<small>{({ nightstand: 'Тумба', wardrobe: 'Шкаф', dresser: 'Трюмо', bed: 'Кровать' } as const)[p.config.category]} · {p.config.size.width}×{p.config.size.height}×{p.config.size.depth} · изменён {new Date(p.updated).toLocaleString('ru-RU')}</small></div>
          <button className="btn sm" disabled={busy} onClick={() => open(p.id)}>Открыть</button>
          <button className="btn sm sec" aria-label="Сохранить файл проекта" onClick={() => saveFile(`${p.name}.forma.json`, new Blob([JSON.stringify({ ...p, draft: undefined }, null, 1)], { type: 'application/json' }))}>JSON</button>
          <button className="btn sm ghost" aria-label="Удалить проект" disabled={busy} onClick={() => setDel(p)}>🗑</button></div>)}</div>}
      <p className="small muted" style={{ marginTop: 28 }}>Форма {APP_VERSION}. Работает без интернета и без ИИ. Проекты хранятся на этом устройстве; для переноса сохраните файл JSON.</p>
    </div>
    {del && <Modal title="Удалить проект?" text={`«${del.name}» будет удалён с этого устройства. Отменить нельзя.`} actions={[{ label: 'Отмена', kind: 'sec', onClick: () => setDel(null) }, { label: 'Удалить', onClick: async () => { await deleteProject(del.id); setDel(null); reload(); } }]} />}
  </>;
}
function ThumbP({ p, onReady }: { p: Stored; onReady: (u: string) => void }) {
  useEffect(() => { const h = setTimeout(() => { try { onReady(thumb(p.config, 'p:' + p.id + p.updated)); } catch { /* */ } }, 50); return () => clearTimeout(h); }, []);
  return <img alt="" />;
}

/** Плавающая кнопка хаба сайта (если есть): body.has-hub — CSS переносит её в свободный угол нижней панели. */
function useHub() { useEffect(() => { const f = () => document.body.classList.toggle('has-hub', !!document.getElementById('hubBtn')); f(); const t = setInterval(f, 1500); return () => clearInterval(t); }, []); }
export function App() {
  useHub();
  const [unlocked, setUnlocked] = useState(!isNative());
  const [route, setRoute] = useState<Route>(parseHash());
  const [projects, setProjects] = useState<Stored[]>([]);
  const [projectsLoaded, setProjectsLoaded] = useState(false);
  const [cur, setCur] = useState<Stored | null>(null);
  const [leave, setLeave] = useState(false);
  const writes = useRef(new ProjectWrites());
  const writeNumber = useRef(0);
  const [diskState, setDiskState] = useState<DiskState>('idle');
  const diskRef = useRef<DiskState>('idle');
  const setDisk = (state: DiskState) => { diskRef.current = state; setDiskState(state); };
  const leaveBusy = useRef(false);
  const reload = async () => { setProjects(await listProjects()); setProjectsLoaded(true); };
  useEffect(() => { reload(); const f = () => { const r = parseHash(); setRoute(r); if (r.s === 'docs') window.scrollTo(0, 0); }; window.addEventListener('hashchange', f); return () => window.removeEventListener('hashchange', f); }, []);
  useEffect(() => { if (route.s !== 'home') { const p = projects.find(x => x.id === route.id); if (p && (!cur || cur.id !== p.id)) setCur(p); } }, [route, projects]);
  // системная кнопка «Назад» Android
  const routeRef = useRef(route); routeRef.current = route; const curRef = useRef(cur); curRef.current = cur;
  useEffect(() => {
    if (!isNative()) return; const h = CapApp.addListener('backButton', () => {
      const r = routeRef.current;
      if (r.s === 'home') CapApp.exitApp(); else if (r.s === 'edit') requestLeave(); else returnTo('/p/' + r.id);
    }); return () => { h.then(x => x.remove()); };
  }, []);
  useEffect(() => { const f = (e: BeforeUnloadEvent) => { if (routeRef.current.s !== 'home' && (curRef.current?.draft || diskRef.current !== 'idle')) { e.preventDefault(); e.returnValue = ''; } }; window.addEventListener('beforeunload', f); return () => window.removeEventListener('beforeunload', f); }, []);
  const go = (h: string) => { location.hash = h; };
  // Explicit in-app return never navigates to an unrelated browser-history entry.
  const returnTo = (h: string) => { location.replace('#' + h); };
  const create = async (name: string, c: ProductConfig) => { const p = newProject(name, c); await saveProject(p); setCur(p); await reload(); go('/p/' + p.id); };
  // Save committed edits immediately in order. Even a rapid click on Save or
  // Discard must not leave a delayed draft that can overwrite/resurrect it.
  const persist = (p: Stored) => {
    const number = ++writeNumber.current;
    setDisk('saving');
    const pending = writes.current.enqueue(async () => { await saveProject(p); await reload(); });
    pending.then(
      () => { if (number === writeNumber.current) setDisk('idle'); },
      e => { if (number === writeNumber.current) { setDisk('error'); toast('Не удалось сохранить: ' + e.message); } }
    );
    return pending;
  };
  const change = (p: Project) => {
    const s: Stored = { ...p, updated: new Date().toISOString(), draft: curRef.current?.draft };
    curRef.current = s; setCur(s); void persist(s).catch(() => {});
  };
  const saveNow = async (): Promise<boolean> => {
    const current = curRef.current; if (!current) return false;
    const s = { ...current, draft: false, updated: new Date().toISOString() };
    curRef.current = s; setCur(s);
    try { await persist(s); toast('Проект сохранён на устройстве'); return true; }
    catch {
      // Preserve current edits and allow retry. Do not mark an unsaved draft
      // as retained if this was the latest attempt and it failed.
      if (current.draft && curRef.current === s) { const draft = { ...s, draft: true }; curRef.current = draft; setCur(draft); }
      return false;
    }
  };
  async function requestLeave() {
    if (leaveBusy.current) return;
    if (curRef.current?.draft) { setLeave(true); return; }
    leaveBusy.current = true;
    try {
      await writes.current.idle();
      if (diskRef.current === 'error') { toast('Изменения не сохранены. Повторите сохранение или скачайте JSON.'); return; }
      returnTo('/');
    } finally { leaveBusy.current = false; }
  }
  const discard = async () => {
    if (leaveBusy.current) return; const id = curRef.current?.id; if (!id) return;
    leaveBusy.current = true;
    ++writeNumber.current;
    setDisk('saving');
    try {
      await writes.current.enqueue(async () => { await deleteProject(id); await reload(); });
      setDisk('idle'); setLeave(false); curRef.current = null; setCur(null); go('/');
    } catch (e: any) { setDisk('error'); toast('Не удалось удалить черновик: ' + e.message); }
    finally { leaveBusy.current = false; }
  };
  const retainAndLeave = async () => {
    if (leaveBusy.current) return;
    leaveBusy.current = true;
    try { if (await saveNow()) { setLeave(false); go('/'); } }
    finally { leaveBusy.current = false; }
  };
  if (!unlocked) return <><Lock onOk={() => setUnlocked(true)} /><Toaster /></>;
  let body: React.ReactNode;
  if (route.s === 'home') body = <Home open={id => go('/p/' + id)} create={create} projects={projects} reload={reload} />;
  else if (projectsLoaded && !projects.some(x => x.id === route.id)) body = <div className="wrap"><div className="card" role="status" data-testid="missing-project">
    <h2>Проект не найден на этом устройстве</h2><p>Возможно, он сохранён в другом браузере или уже удалён. Если у вас есть файл JSON, его можно открыть на главной странице.</p>
    <button type="button" className="btn" onClick={() => go('/')}>На главную</button></div></div>;
  else if (!cur || cur.id !== route.id) body = <div className="wrap">Загрузка…</div>;
  else if (route.s === 'edit') body = <Boundary what="Редактор" onBack={() => go('/')}><EditorWrap cur={cur} change={change} saveNow={saveNow} diskState={diskState} onDocs={() => go('/p/' + cur.id + '/docs')} onBack={requestLeave} /></Boundary>;
  else body = <Boundary what="Документы" onBack={() => go('/p/' + cur.id)}><Docs project={cur} onChange={change} onBack={() => returnTo('/p/' + cur.id)} /></Boundary>;
  return <>{body}
    {leave && <Modal title="Сохранить проект?" text="Проект ещё не сохранён. Сохранить его в «Мои проекты»?" actions={[
      { label: 'Отмена', kind: 'sec', onClick: () => setLeave(false) },
      { label: 'Не сохранять', kind: 'sec', onClick: discard },
      { label: 'Сохранить', onClick: retainAndLeave }]} />}
    <Toaster /></>;
}
function EditorWrap({ cur, change, saveNow, diskState, onDocs, onBack }: { cur: Stored; change: (p: Project) => void; saveNow: () => void; diskState: DiskState; onDocs: () => void; onBack: () => void }) {
  return <Editor project={cur} onChange={change} onSave={saveNow} diskState={diskState} onDocs={onDocs} saved={!cur.draft} onBack={onBack}
    onJson={async () => { const ok = await saveFile(`${safeName(cur.name)}.forma.json`, projectJson(cur)); if (ok) toast(isNative() ? 'Файл проекта сохранён' : 'Файл проекта скачан'); }} />;
}
export { buildModel };
