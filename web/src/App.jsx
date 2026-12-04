import { useCallback, useEffect, useState } from 'react';
import { api, currentWorkspace, WORKSPACE } from './api.js';
import Shelf from './views/Shelf.jsx';
import RunView from './views/RunView.jsx';
import Settings from './views/Settings.jsx';
import Playground from './views/Playground.jsx';
import TalkTrack from './views/TalkTrack.jsx';
import TopMenu, { applyFontSize } from "./top-menu/TopMenu.jsx";
import VerifyMark from "./components/VerifyMark.jsx";
import ShelfLink from "./components/ShelfLink.jsx";
import ModeModal from "./mode-modal/ModeModal.jsx";

// Hash routes: #/ (shelf), #/run/<card>, #/settings[/<section.field>], #/playground.
export function parseRoute(hash) {
  const parts = String(hash || '').replace(/^#\/?/, '').split('/').filter(Boolean);
  if (parts[0] === 'run' && parts[1]) return { view: 'run', card: parts[1] };
  if (parts[0] === 'settings') return { view: 'settings', focus: parts[1] && /^[A-Za-z][A-Za-z0-9]*\.[A-Za-z]+$/.test(parts[1]) ? parts[1] : null };
  if (parts[0] === 'playground') return { view: 'playground' };
  if (parts[0] === 'talk') return { view: 'talk' };
  return { view: 'shelf' };
}

// Rule 2 (amended 2026-11-28): the Real-or-mock modal says which mode the lab is in and what that means (it replaced the banner).
// Until /api/config has answered (or when it failed) the modal shows nothing (mode={null}); Live is this lab's word for REAL, and Live with no environment set is "off".
export const MODE_LINES = {
  mock: 'A simulated PingOne inside this lab. Nothing leaves this machine.',
  live: (issuer) => `Every call goes to your PingOne environment at ${issuer} and its answers are real. The diagrams and their Simulate walkthrough are illustrations.`,
  off: 'Live, not connected: set your PingOne environment in Settings, or switch to Mock.',
};

export function viewTitle(route, cards, name = 'PingOne Lab') {
  const lab = name || 'PingOne Lab';
  if (route.view === 'settings') return `Settings - ${lab}`;
  if (route.view === 'playground') return `Protocol Playground - ${lab}`;
  if (route.view === 'talk') return `Talk track - ${lab}`;
  if (route.view === 'run') { const card = cards.find((c) => c.id === route.card); return `${card ? card.title : 'Unknown card'} - ${lab}`; }
  return `Catalog - ${lab}`;
}

const THEMES = ['auto', 'light', 'dark'];
const read = (key, fallback) => { try { return window.localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const write = (key, value) => { try { window.localStorage.setItem(key, value); } catch { /* storage may be blocked */ } };

export default function App() {
  const [route, setRoute] = useState(() => parseRoute(window.location.hash));
  const [config, setConfig] = useState(null);
  const [cards, setCards] = useState([]);
  const [me, setMe] = useState({ signedIn: false });
  const [verticals, setVerticals] = useState([]);
  const [vertical, setVertical] = useState(() => read('p1lab-vertical', ''));
  const [story, setStory] = useState(null);
  const [theme, setTheme] = useState(() => (THEMES.includes(read('p1lab-theme', 'auto')) ? read('p1lab-theme', 'auto') : 'auto'));
  const [fontStep, setFontStep] = useState(() => (['S', 'M', 'L'].includes(read('p1lab-font', 'M')) ? read('p1lab-font', 'M') : 'M'));
  const [presenter, setPresenter] = useState(() => new URLSearchParams(window.location.search).get('present') === '1');
  const [loadError, setLoadError] = useState(null);
  // Set by the header's Sign in: the sign-in card starts its flow as soon as it shows, instead of waiting for Run.
  const [signInRequested, setSignInRequested] = useState(false);
  const signIn = () => { setSignInRequested(true); window.location.hash = '#/run/signin'; };

  const refresh = useCallback(async () => {
    const [c, k, m] = await Promise.all([api.config(), api.cards(), api.me()]);
    if (!c.ok || !k.ok) { setLoadError(c.data?.error || k.data?.error || 'the lab server did not answer'); return; }
    setLoadError(null);
    setConfig(c.data);
    setCards(k.data.cards);
    setMe(m.ok ? m.data : { signedIn: false });
  }, []);

  useEffect(() => { refresh(); }, [refresh]);
  useEffect(() => {
    const onHash = () => { setRoute(parseRoute(window.location.hash)); window.scrollTo?.(0, 0); };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);
  useEffect(() => {
    api.stories().then((r) => { if (r.ok) { setVerticals(r.data.verticals); setVertical((v) => (r.data.verticals.some((x) => x.id === v) ? v : r.data.default)); } });
  }, []);
  useEffect(() => {
    if (!vertical) return;
    write('p1lab-vertical', vertical);
    api.story(vertical).then((r) => setStory(r.ok ? r.data : null));
  }, [vertical]);
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'auto') root.removeAttribute('data-theme'); else root.setAttribute('data-theme', theme);
    write('p1lab-theme', theme);
  }, [theme]);
  useEffect(() => {
    applyFontSize(fontStep);
    write('p1lab-font', fontStep);
  }, [fontStep]);
  // A customer.config accent (checked on the server for white text at 4.5:1) replaces Ping red at run time, in both
  // themes. Without one, the shared Ping red stands.
  useEffect(() => {
    const root = document.documentElement;
    const accent = config?.customer?.customAccent ? config.customer.accent : null;
    for (const prop of ['--accent', '--accent-gradient']) {
      if (accent) root.style.setProperty(prop, accent); else root.style.removeProperty(prop);
    }
  }, [config]);
  // The workspace this tab works in. Switching remembers it, drops ?workspace= from the URL, and reloads: each
  // workspace has its own session, runs and traces on the server.
  const workspace = currentWorkspace();
  const [workspaceDraft, setWorkspaceDraft] = useState(workspace);
  const switchWorkspace = (event) => {
    event.preventDefault();
    const next = workspaceDraft.trim().toLowerCase();
    if (!WORKSPACE.test(next) || next === workspace) return;
    write('p1lab-workspace', next);
    window.history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
    window.location.reload();
  };
  const reset = useCallback(async () => {
    await api.reset();
    await refresh();
  }, [refresh]);
  const [modeBusy, setModeBusy] = useState(false);
  // Rule 19: Real is disabled with the server's reason while the live settings are incomplete. The fields ride
  // /api/config (refetched by refresh()), so the toggle is always in sync with the server's answer.
  const realAvailable = config ? config.realAvailable !== false : null; // null = not loaded yet
  const realReason = config?.realReason || null;
  const switchMode = async (next) => {
    if (next === config?.mode || modeBusy) return;
    if (next === 'live' && realAvailable === false) return; // Real is disabled with the reason; the button is too
    setModeBusy(true);
    await api.setMode(next);
    setModeBusy(false);
    await refresh();
  };
  useEffect(() => {
    if (!presenter) return undefined;
    const onKey = (e) => { if (e.key === 'Escape') setPresenter(false); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [presenter]);

  // The window title names the view, then the lab.
  useEffect(() => { document.title = viewTitle(route, cards, config?.customer?.name); }, [route, cards, config]);

  const signOut = async () => { await api.signOut(); await refresh(); };
  const skipToMain = (event) => { event.preventDefault(); document.getElementById('main')?.focus(); };
  const card = route.view === 'run' ? cards.find((c) => c.id === route.card && c.kind === 'flow') : null;
  const name = config?.customer?.name || 'PingOne Lab';
  // PingOne's subject is a user id; the username reads better in the header and as a default login_hint.
  const signedInAs = me.signedIn ? (me.user?.username || me.user?.subject) : null;

  return (
    <div className={`app${presenter ? ' presenter' : ''}`}>
      {/* The skip link never changes the hash: the router reads the hash, so "#main" would leave the current view. */}
      <a className="skip" href="#main" onClick={skipToMain}>Skip to content</a>
      {/* The standard app shell (STANDALONE-UI-PATTERNS section 1): Core Dark bar first, then <main>. */}
      <header className="shell-bar">
        <span className="shell-brand">
          <img className="shell-logo" src="/ping-logo.png" alt="Ping Identity" width="30" height="30" />
          <h1><a href="#/">{name}</a></h1>
          {config && <span className={`shell-badge${config.mode === 'mock' ? '' : ' shell-badge--real'}`} data-testid="mode-badge">{config.mode === 'mock' ? 'Mock' : 'Real'}</span>}
        </span>
        <nav className="shell-nav" aria-label="Main">
          {/* A card's run page sits under the catalog, so the Catalog pill stays lit there (aria-current="true": the current
              section, not this exact page). */}
          <a href="#/" aria-current={route.view === 'shelf' ? 'page' : route.view === 'run' ? 'true' : undefined}>Catalog</a>
          <a href="#/playground" aria-current={route.view === 'playground' ? 'page' : undefined}>Playground</a>
          <a href="#/settings" aria-current={route.view === 'settings' ? 'page' : undefined}>Settings</a>
          <a href="#/talk" aria-current={route.view === 'talk' ? 'page' : undefined}>Talk track</a>
        </nav>
        <TopMenu
          mode={{ value: config?.mode === 'live' ? 'real' : 'mock', onChange: switchMode, realAvailable, realHint: realReason }}
          vertical={{ value: vertical, onChange: setVertical, options: verticals.map((v) => v.id || v) }}
          theme={{ value: theme, onChange: setTheme }}
          fontSize={{ value: fontStep, onChange: setFontStep }}
          present={{ active: presenter, onToggle: () => setPresenter((p) => !p) }}
          talkTrack={{ active: route.view === 'talk', onToggle: () => { window.location.hash = '#/talk'; } }}
          help={{ href: "https://github.com/curtismu7/pingone-LAB#readme" }}
          version={config?.version || null}
          onReset={reset}
          extra={(
            <form className="workspace" onSubmit={switchWorkspace} aria-label="Workspace">
              <label className="inline">Workspace
                <input type="text" value={workspaceDraft} onChange={(e) => setWorkspaceDraft(e.target.value)} maxLength={32} spellCheck={false} autoComplete="off" title="Lowercase letters, digits and hyphens, up to 32. Each workspace has its own sign-in, runs and traces." data-testid="workspace" />
              </label>
              <button type="submit" disabled={!WORKSPACE.test(workspaceDraft.trim().toLowerCase()) || workspaceDraft.trim().toLowerCase() === workspace}>Switch</button>
            </form>
          )}
          showSignIn
          signedIn={me.signedIn
            ? { subject: signedInAs, onSignOut: signOut }
            : { subject: null, onSignIn: signIn }}
        >
          {/* The way back to the Demo Shelf (launcher); the lab's own home view is the Catalog. */}
          <ShelfLink headers={{ 'x-lab-workspace': currentWorkspace() }} />
          <VerifyMark id="pingone-lab" headers={() => ({ 'x-lab-workspace': currentWorkspace() })} />
        </TopMenu>
      </header>
      <main id="main" tabIndex={-1}>
        {loadError && <p className="pt pt-error" role="alert">Could not load the lab: {loadError}</p>}
        {config?.customer?.tagline && <p className="tagline">{config.customer.tagline}</p>}
        {route.view === 'shelf' && <Shelf cards={cards} story={story} verticals={verticals} vertical={vertical} onVertical={setVertical} />}
        {route.view === 'run' && (card
          ? <RunView key={card.id} card={card} story={story?.cards?.[card.id]} onChanged={refresh} signedInAs={signedInAs}
              autoStart={card.id === 'signin' && signInRequested} onAutoStarted={() => setSignInRequested(false)} />
          : cards.length > 0 && <p>Unknown card. <a href="#/">Back to the catalog</a></p>)}
        {route.view === 'settings' && <Settings focus={route.focus} onChanged={refresh} warnings={config?.customer?.warnings || []} />}
        {route.view === 'playground' && <Playground cards={cards} onChanged={refresh} signedInAs={signedInAs} mock={config ? config.mode === 'mock' : null} />}
        {route.view === 'talk' && <TalkTrack />}
      </main>
      <footer className="foot">
        <p>Live tokens are shown masked (first 6 and last 4 characters) and mock tokens whole, each with its decoded header and claims; secrets never leave the lab server. <a href="#/settings">Settings</a></p>
      </footer>
      <ModeModal mode={config ? (config.mode !== 'mock' ? 'real' : 'mock') : null} lines={{ mock: MODE_LINES.mock, real: config?.issuer ? MODE_LINES.live(config.issuer) : MODE_LINES.off }} storageKey="p1l-mode" />
    </div>
  );
}
