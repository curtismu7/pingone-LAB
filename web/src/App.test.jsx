import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import App, { MODE_LINES, parseRoute } from './App.jsx';
import { mockServer, BASE_ROUTES, CARDS, ISSUER, hop } from './testApi.js';
import { AIRLINE, findRetiredNames } from '../../server/src/brand/airlineBrand.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const go = (hash) => { window.location.hash = hash; };

beforeEach(() => { go('#/'); });
afterEach(() => { vi.unstubAllGlobals(); });

// Hold GET /api/config on a promise (the page shows no modal until it answers); call after mockServer, which installs the fetch it wraps.
function holdConfig() {
  let release; const held = new Promise((r) => { release = r; });
  const inner = globalThis.fetch;
  vi.stubGlobal('fetch', (path, init) => (path === '/api/config' ? held.then(() => inner(path, init)) : inner(path, init)));
  return { release };
}
const MOCK_CONFIG = (routes) => ({ ...routes, 'GET /api/config': { ...routes['GET /api/config'], issuer: 'https://auth.pingone-mock.invalid/e/as', mode: 'mock' } });

describe('Real-or-mock modal (rule 2)', () => {
  it('has a line for live with the issuer, live not connected, and mock', () => {
    expect(MODE_LINES.live(ISSUER)).toBe(`Every call goes to your PingOne environment at ${ISSUER} and its answers are real. The diagrams and their Simulate walkthrough are illustrations.`);
    expect(MODE_LINES.off).toBe('Live, not connected: set your PingOne environment in Settings, or switch to Mock.');
    expect(MODE_LINES.mock).toBe('A simulated PingOne inside this lab. Nothing leaves this machine.');
  });
  it('shows no modal before /api/config answers, then the Mock line; Got it closes it for the session', async () => {
    mockServer(MOCK_CONFIG(BASE_ROUTES()));
    const { release } = holdConfig();
    const { unmount } = render(<App />);
    expect(screen.queryByTestId('mode-modal')).toBeNull();
    release();
    await waitFor(() => expect(screen.getByTestId('mode-modal')).toHaveTextContent(MODE_LINES.mock));
    expect(screen.getByTestId('mode-modal')).toHaveTextContent('MOCK');
    expect(screen.getByTestId('mode-modal-ok')).toHaveFocus();
    await userEvent.click(screen.getByTestId('mode-modal-ok'));
    expect(screen.queryByTestId('mode-modal')).toBeNull();
    unmount();
    mockServer(MOCK_CONFIG(BASE_ROUTES()));
    render(<App />);
    await screen.findByTestId('mode-select');
    expect(screen.queryByTestId('mode-modal')).toBeNull();
  });
  it('Escape closes the modal', async () => {
    mockServer(BASE_ROUTES());
    render(<App />);
    await screen.findByTestId('mode-select');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByTestId('mode-modal')).toBeNull();
  });
  it('a lab that is already Live shows nothing until /api/config answers, then REAL with the issuer', async () => {
    mockServer(BASE_ROUTES());
    const { release } = holdConfig();
    render(<App />);
    expect(screen.queryByTestId('mode-modal')).toBeNull();
    release();
    await waitFor(() => expect(screen.getByTestId('mode-modal')).toHaveAttribute('data-mode', 'real'));
    expect(screen.getByTestId('mode-modal')).toHaveTextContent('REAL');
    expect(screen.getByTestId('mode-modal')).toHaveTextContent(MODE_LINES.live(ISSUER));
  });
  it('Live with no environment set opens REAL with the not-connected line', async () => {
    mockServer(BASE_ROUTES(null));
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-modal')).toHaveAttribute('data-mode', 'real'));
    expect(screen.getByTestId('mode-modal')).toHaveTextContent(MODE_LINES.off);
  });
  it('shows no modal, neither MOCK nor a Real claim, when the lab server cannot be reached', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('down')));
    render(<App />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/Could not load the lab/);
    expect(screen.queryByTestId('mode-modal')).toBeNull();
  });
  it('there is no simulation banner on any view; the mode badge and toggle stay in presenter mode', async () => {
    mockServer(MOCK_CONFIG(BASE_ROUTES()));
    render(<App />);
    await screen.findByTestId('mode-select');
    await userEvent.click(screen.getByTestId('mode-modal-ok'));
    expect(screen.queryByTestId('banner')).toBeNull();
    expect(document.querySelector('main > .banner')).toBeNull();
    await userEvent.click(screen.getByTestId('presenter'));
    expect(screen.getByTestId('mode-select')).toBeInTheDocument();
    await act(async () => { go('#/playground'); window.dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(screen.getByTestId('mode-badge')).toHaveTextContent('Mock');
    expect(screen.queryByTestId('banner')).toBeNull();
  });
});

describe('routes', () => {
  it('parses the hash routes and refuses odd focus values', () => {
    expect(parseRoute('#/run/jar')).toEqual({ view: 'run', card: 'jar' });
    expect(parseRoute('#/settings/p1.environmentId')).toEqual({ view: 'settings', focus: 'p1.environmentId' });
    expect(parseRoute('#/settings/<img>')).toEqual({ view: 'settings', focus: null });
    expect(parseRoute('#/elsewhere')).toEqual({ view: 'shelf' });
  });
});

describe('shelf', () => {
  it('renders the shared airline brand and no retired airline in the actual story region', async () => {
    mockServer(MOCK_CONFIG(BASE_ROUTES()));
    render(<App />);
    const region = await screen.findByRole('region', { name: 'The catalog' });
    await waitFor(() => expect(region.querySelector('.intro')).toHaveTextContent(AIRLINE.name));
    expect(findRetiredNames(region.textContent)).toEqual([]);
    expect(BASE_ROUTES()['GET /api/stories/airlines'].cast.company).toBe(AIRLINE.name);
  });

  it('shows the cards in the owner\'s order, with readiness and stories; no PingFederate-only card', async () => {
    mockServer(BASE_ROUTES());
    render(<App />);
    await screen.findByText(BASE_ROUTES()['GET /api/stories/airlines'].cards.device);
    const titles = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(titles).toEqual(['Sign in (pi.flow)', 'PKCE', 'PAR', 'Signed request object (JAR)', 'Client credentials', 'Token lifecycle: refresh, introspect, revoke',
      'Userinfo', 'Device authorization (RFC 8628)', 'CIBA (start and poll)', 'Token exchange (RFC 8693)', 'PingOne Protocol Playground']);
    expect(screen.queryByText(/DPoP|Dynamic client registration|RAR/)).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'ciba.clientSecret' })).toHaveAttribute('href', '#/settings/ciba.clientSecret');
    expect(screen.getByText('Not advertised')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Retail'));
    expect(await screen.findByText('Alex signs in at the screen.')).toBeInTheDocument();
    await userEvent.click(screen.getByLabelText('Banking'));
    expect(await screen.findByText('Dana links the TV app.')).toBeInTheDocument();
  });

  it('the page background is the Ping dark blue gradient from the shared box tokens, with no colour literal in app.css', () => {
    const css = fs.readFileSync(path.join(here, 'app.css'), 'utf8');
    expect(css).toMatch(/--bg-lab: linear-gradient\(90deg, var\(--box-dark\) 58%, var\(--box-blue\)\);/);
    expect(css).toMatch(/body \{ background: var\(--bg-lab\)/);
    expect(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/g)).toBeNull();
    expect(css).not.toMatch(/prefers-color-scheme|!important|font-style:\s*italic/);
  });

  it('shell bar first: brand, Mock badge, the current page pill and the TopMenu in header.shell-bar; <main> has no simulation banner', async () => {
    mockServer({ ...BASE_ROUTES(), 'GET /api/config': () => ({ body: { customer: { name: 'PingOne Lab' }, issuer: 'https://auth.pingone-mock.invalid/e/as', mode: 'mock' } }) });
    render(<App />);
    await waitFor(() => expect(screen.getByTestId('mode-badge')).toHaveTextContent('Mock'));
    const bar = document.querySelector('header.shell-bar');
    expect(bar).not.toBeNull();
    expect(document.querySelector('header.top')).toBeNull();
    expect(bar.querySelector('.shell-brand h1')).toHaveTextContent('PingOne Lab');
    expect(bar.querySelector('.shell-nav a[aria-current="page"]')).toHaveTextContent('Catalog');
    expect(bar.querySelector('[data-testid=top-menu]')).toHaveClass('shell-right');
    const main = document.querySelector('main');
    expect(screen.queryByTestId('banner')).toBeNull();
    // The bar comes before <main> in the page.
    expect(bar.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // One primary on the shelf: the first card's Open.
    expect([...main.querySelectorAll('.primary')].map((b) => b.textContent)).toEqual(['Open']);
  });

  it('the vendored shared stylesheet is imported before the lab\'s own', () => {
    const main = fs.readFileSync(path.join(here, 'main.jsx'), 'utf8');
    expect(main.indexOf("import './standalone-ui.css'")).toBeGreaterThan(-1);
    expect(main.indexOf("import './standalone-ui.css'")).toBeLessThan(main.indexOf("import './app.css'"));
    expect(main).toMatch(/@fontsource\/montserrat/);
  });

  it('the Mock/Live toggle shows the mode and switches it through PUT /api/mode', async () => {
    let mode = 'live';
    const server = mockServer({ ...BASE_ROUTES(), 'GET /api/config': () => ({ body: { customer: { name: 'PingOne Lab' }, issuer: mode === 'mock' ? 'https://auth.pingone-mock.invalid/e/as' : ISSUER, mode } }), 'GET /api/info': () => ({ body: { source: mode === 'mock' ? 'mock' : 'real', realAvailable: true, realReason: null, mode } }), 'PUT /api/mode': (body) => { mode = body.mode === 'real' ? 'live' : 'mock'; return { body: { mode, source: body.mode } }; } });
    render(<App />);
    const select = await screen.findByTestId('mode-select');
    await waitFor(() => expect(select).toHaveValue('real'));
    await userEvent.selectOptions(select, 'mock');
    await waitFor(() => expect(screen.getByTestId('mode-modal')).toHaveAttribute('data-mode', 'mock'));
    expect(screen.getByTestId('mode-modal')).toHaveTextContent('A simulated PingOne inside this lab.');
    expect(screen.getByTestId('mode-select')).toHaveValue('mock');
    expect(server.calls.filter((c) => c.path === '/api/mode')).toHaveLength(1);
  });

  it('shows who is signed in from /api/me, and signs out', async () => {
    let signedIn = true;
    const server = mockServer({ ...BASE_ROUTES(), 'GET /api/me': () => ({ body: signedIn ? { signedIn: true, user: { subject: 'user-id-1', username: 'alice' } } : { signedIn: false } }), 'POST /api/signout': () => { signedIn = false; return { body: { signedIn: false } }; } });
    render(<App />);
    expect(await screen.findByTestId('who')).toHaveTextContent('alice');
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('button', { name: 'Sign in' })).toBeInTheDocument();
    expect(server.calls.some((c) => c.method === 'POST' && c.path === '/api/signout')).toBe(true);
  });

  it('the header Sign in opens the sign-in card and starts its flow, without pressing Run', async () => {
    const server = mockServer({ ...BASE_ROUTES(), 'POST /api/signin/start': { state: 'credentials_required', status: 'USERNAME_PASSWORD_REQUIRED', trace: [] } });
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(window.location.hash).toBe('#/run/signin');
    expect(await screen.findByRole('form', { name: 'Sign-in form' })).toBeInTheDocument();
    expect(server.calls.filter((c) => c.path === '/api/signin/start')).toHaveLength(1);
  });

  it('opening the sign-in card any other way waits for Run', async () => {
    const server = mockServer({ ...BASE_ROUTES(), 'POST /api/signin/start': { state: 'credentials_required', status: 'USERNAME_PASSWORD_REQUIRED', trace: [] } });
    go('#/run/signin');
    render(<App />);
    expect(await screen.findByRole('button', { name: 'Run' })).toBeEnabled();
    expect(server.calls.some((c) => c.path === '/api/signin/start')).toBe(false);
  });
});

describe('settings', () => {
  const view = {
    settings: { p1: { environmentId: 'env-1', region: 'com', redirectUri: 'http://127.0.0.1:5500/callback' }, ciba: { clientId: 'c1', clientSecret: { set: true }, scope: 'openid' }, jar: { clientId: '', clientSecret: { set: false }, scope: 'openid profile' } },
    issuer: ISSUER,
    ready: { discovery: true },
  };

  it('never prefills a secret, says set or not set, and saves only what changed', async () => {
    const server = mockServer({ ...BASE_ROUTES(), 'GET /api/settings': view, 'PUT /api/settings': view });
    go('#/settings');
    render(<App />);
    const secrets = await screen.findAllByLabelText(/^Client secret/);
    for (const secret of secrets) { expect(secret).toHaveAttribute('type', 'password'); expect(secret).toHaveValue(''); }
    expect(screen.getByText('set')).toBeInTheDocument();
    expect(screen.getByText('not set')).toBeInTheDocument();
    const cibaScope = within(screen.getByRole('group', { name: 'CIBA' })).getByLabelText('Scopes');
    await userEvent.clear(cibaScope);
    await userEvent.type(cibaScope, 'openid profile');
    await userEvent.type(within(screen.getByRole('group', { name: 'Signed request object (JAR)' })).getByLabelText(/^Client secret/), 'new-secret-1');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved.');
    const put = server.calls.find((c) => c.method === 'PUT');
    expect(put.body).toEqual({ ciba: { scope: 'openid profile' }, jar: { clientSecret: 'new-secret-1' } });
  });

  it('clears a secret only when asked, and shows the server\'s field error', async () => {
    const server = mockServer({ ...BASE_ROUTES(), 'GET /api/settings': view, 'PUT /api/settings': (body) => (body.p1 ? { status: 400, body: { error: 'invalid_setting', field: 'p1.environmentId', message: 'p1.environmentId must be a PingOne environment id (a UUID)' } } : { body: view }) });
    go('#/settings');
    render(<App />);
    await userEvent.click(await screen.findByLabelText('Clear it'));
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    await screen.findByText('Saved.');
    expect(server.calls.find((c) => c.method === 'PUT').body).toEqual({ ciba: { clientSecret: null } });
    await userEvent.clear(screen.getByLabelText('Environment ID'));
    await userEvent.type(screen.getByLabelText('Environment ID'), 'not-a-uuid');
    await userEvent.click(screen.getByRole('button', { name: 'Save' }));
    expect(await screen.findByText('invalid_setting (p1.environmentId): p1.environmentId must be a PingOne environment id (a UUID)')).toBeInTheDocument();
  });

  it('Check PingOne shows the endpoints found, what is not advertised, or the error code and detail', async () => {
    let fail = false;
    mockServer({ ...BASE_ROUTES(), 'GET /api/settings': view, 'POST /api/p1/discovery': () => (fail
      ? { status: 502, body: { error: 'discovery_issuer_mismatch', message: 'The discovery issuer does not match the configured environment' } }
      : { body: { issuer: ISSUER, endpoints: { token: `${ISSUER}/token`, par: null }, features: [{ id: 'dpop', label: 'DPoP', supported: false }], trace: [] } }) });
    go('#/settings');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Check PingOne' }));
    expect(await screen.findByText(`Found at ${ISSUER}`)).toBeInTheDocument();
    expect(screen.getByText(`${ISSUER}/token`)).toBeInTheDocument();
    expect(screen.getByText('not advertised')).toBeInTheDocument();
    fail = true;
    await userEvent.click(screen.getByRole('button', { name: 'Check PingOne' }));
    expect(await screen.findByText('discovery_issuer_mismatch')).toBeInTheDocument();
  });

  it('Check PingOne takes the person to its answer, which renders below every setting', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    mockServer({ ...BASE_ROUTES(), 'GET /api/settings': view, 'POST /api/p1/discovery': { issuer: ISSUER, endpoints: {}, features: [], trace: [] } });
    go('#/settings');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Check PingOne' }));
    const result = await screen.findByRole('region', { name: 'PingOne check' });
    await waitFor(() => expect(result).toHaveFocus());
    expect(scrolled.mock.contexts).toContain(result);
    delete Element.prototype.scrollIntoView;
  });
});

describe('card run', () => {
  // The Real-or-mock modal is itself a dialog: these tests count and close the sign-in dialog, so the modal is dismissed up front.
  beforeEach(() => { sessionStorage.setItem('p1l-mode-seen-mock', '1'); sessionStorage.setItem('p1l-mode-seen-real', '1'); });
  it('lifecycle runs its four steps in order; the refused revoked refresh is a pass, shown in the proof and the live sequence', async () => {
    const t1 = [hop('refresh', 'Refresh: trade the refresh token for new tokens', 'POST', `${ISSUER}/token`, 200)];
    const t2 = [...t1, hop('introspect', 'Introspect the access token', 'POST', `${ISSUER}/introspect`, 200)];
    const t3 = [...t2, hop('revoke', 'Revoke the refresh token', 'POST', `${ISSUER}/revoke`, 200)];
    const t4 = [...t3, hop('refresh-revoked', 'Try the revoked refresh token again', 'POST', `${ISSUER}/token`, 400, { error: 'invalid_grant' })];
    const server = mockServer({ ...BASE_ROUTES(), 'GET /api/me': { signedIn: true, user: { subject: 'u1', username: 'alice' } },
      'POST /api/cards/lifecycle/refresh': { outcome: 'accepted', rotated: true, trace: t1 },
      'POST /api/cards/lifecycle/introspect': { outcome: 'accepted', active: true, trace: t2 },
      'POST /api/cards/lifecycle/revoke': { outcome: 'accepted', revoked: 'refresh_token', trace: t3 },
      'POST /api/cards/lifecycle/refresh-revoked': { outcome: 'refused', reason: 'invalid_grant', trace: t4 } });
    go('#/run/lifecycle');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    const line = await screen.findByText('PingOne refused the revoked refresh token, as it should: 400 invalid_grant');
    expect(line.closest('li')).toHaveClass('pt-expected');
    expect(within(line.closest('li')).getByText('refused as expected')).toBeInTheDocument();
    expect(screen.getByText(/"Refused as expected" lines are passes/)).toBeInTheDocument();
    expect(screen.getByText('400 as expected')).toHaveClass('s-ok');
    expect(server.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/api/cards/lifecycle/refresh', '/api/cards/lifecycle/introspect', '/api/cards/lifecycle/revoke', '/api/cards/lifecycle/refresh-revoked']);
    expect(screen.getByRole('region', { name: 'This run, call by call' })).toBeInTheDocument();
    expect(screen.getByText('Revoke the refresh token', { selector: '.trace-title' })).toBeInTheDocument();
  });

  it('a card that needs your tokens says to sign in first; a card PingOne does not advertise cannot run', async () => {
    mockServer(BASE_ROUTES());
    go('#/run/userinfo');
    render(<App />);
    expect(await screen.findByText(/This card works on your own tokens/)).toBeInTheDocument();
    await act(async () => { go('#/run/device'); window.dispatchEvent(new HashChangeEvent('hashchange')); });
    expect(await screen.findByText(/Not advertised by your PingOne/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Run' })).toBeDisabled();
  });

  it('stops at an error and shows the server code and detail', async () => {
    mockServer({ ...BASE_ROUTES(), 'POST /api/cards/client-credentials/token': { status: 409, body: { error: 'not_configured', message: 'Set clientCredentials.clientId in Settings first' } } });
    go('#/run/clientCredentials');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    expect((await screen.findAllByText('not_configured')).length).toBeGreaterThan(0);
    expect(screen.getByText('The lab stopped: not_configured: Set clientCredentials.clientId in Settings first')).toBeInTheDocument();
  });

  it('a code-flow card asks for credentials in the lab\'s own form, posts them to the lab, and clears the password', async () => {
    let tries = 0;
    const server = mockServer({ ...BASE_ROUTES(),
      'POST /api/cards/pkce/start': { card: 'pkce', state: 'credentials_required', status: 'USERNAME_PASSWORD_REQUIRED', trace: [] },
      'POST /api/cards/pkce/credentials': () => ((tries += 1) === 1
        ? { status: 200, body: { state: 'credentials_required', refused: 'credential_validation_failed', status: 'USERNAME_PASSWORD_REQUIRED', trace: [] } }
        : { status: 200, body: { state: 'done', outcome: 'accepted', identity: { subject: 'alice' }, accessToken: { masked: 'eyJhbG...abcd', length: 300, kind: 'JWT', header: { alg: 'ES256' }, claims: { sub: 'alice' } }, trace: [] } }) });
    go('#/run/pkce');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    const form = await screen.findByRole('form', { name: 'Sign-in form' });
    await userEvent.type(within(form).getByLabelText('Username'), 'alice');
    await userEvent.type(within(form).getByLabelText('Password'), 'wrong');
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Sign in' })).getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/PingOne refused the username or password. Try again./)).toBeInTheDocument();
    expect(within(form).getByLabelText('Password')).toHaveValue('');
    await userEvent.type(within(form).getByLabelText('Password'), 'right');
    await userEvent.click(within(screen.getByRole('dialog', { name: 'Sign in' })).getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText('Done: PingOne issued tokens; the verified ID token names alice.')).toBeInTheDocument();
    expect(screen.getByText('eyJhbG...abcd')).toBeInTheDocument();
    expect(server.calls.filter((c) => c.path === '/api/cards/pkce/credentials').map((c) => c.body)).toEqual([{ username: 'alice', password: 'wrong' }, { username: 'alice', password: 'right' }]);
  });

  it('the sign-in dialog: Sign in waits for both fields; Cancel and Escape close it; Sign in reopens it, the run still waiting', async () => {
    mockServer({ ...BASE_ROUTES(), 'POST /api/cards/pkce/start': { card: 'pkce', state: 'credentials_required', status: 'USERNAME_PASSWORD_REQUIRED', trace: [] } });
    go('#/run/pkce');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    let dialog = await screen.findByRole('dialog', { name: 'Sign in' });
    const submit = within(dialog).getByRole('button', { name: 'Sign in' });
    expect(submit).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Username'), 'alice');
    expect(submit).toBeDisabled();
    await userEvent.type(within(dialog).getByLabelText('Password'), 'x');
    expect(submit).toBeEnabled();
    await userEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    await userEvent.click(within(document.querySelector('.creds-reopen')).getByRole('button', { name: 'Sign in' }));
    dialog = await screen.findByRole('dialog', { name: 'Sign in' });
    expect(within(dialog).getByLabelText('Username')).toHaveValue('alice');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('the sign-in dialog is a FloatingDialog: title bar drag handle, not modal, password never prefilled, Escape closes it', async () => {
    mockServer({ ...BASE_ROUTES(), 'POST /api/cards/pkce/start': { card: 'pkce', state: 'credentials_required', status: 'USERNAME_PASSWORD_REQUIRED', trace: [] } });
    go('#/run/pkce');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in' });
    expect(dialog).toHaveClass('fd-panel');
    expect(dialog).not.toHaveAttribute('aria-modal');
    expect(within(dialog).getByTestId('fd-titlebar')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Pop out to a new window' })).toBeInTheDocument();
    const password = within(dialog).getByLabelText('Password');
    expect(password).toHaveValue('');
    expect(password.getAttribute('value') ?? '').toBe('');
    await userEvent.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('.creds-reopen')).not.toBeNull();
  });

  it('the sign-in dialog does not block the page: Expand all opens every step behind it, Collapse all closes them', async () => {
    mockServer({ ...BASE_ROUTES(), 'POST /api/cards/pkce/start': { card: 'pkce', state: 'credentials_required', status: 'USERNAME_PASSWORD_REQUIRED',
      trace: [hop('discovery', 'Discovery', 'GET', `${ISSUER}/.well-known/openid-configuration`, 200), hop('authorize', 'Open', 'GET', `${ISSUER}/authorize`, 200)] } });
    go('#/run/pkce');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    const dialog = await screen.findByRole('dialog', { name: 'Sign in' });
    expect(dialog).not.toHaveAttribute('aria-modal');
    await userEvent.click(screen.getByRole('button', { name: 'Expand all' }));
    const rows = [...document.querySelectorAll('.proof .trace-list > li > details')];
    expect(rows.length).toBe(2);
    expect(rows.every((d) => d.open)).toBe(true);
    await userEvent.click(screen.getByRole('button', { name: 'Collapse all' }));
    expect(rows.some((d) => d.open)).toBe(false);
    expect(screen.getByRole('dialog', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('a typed user goes to PingOne as login_hint and the sign-in form starts with it', async () => {
    const server = mockServer({ ...BASE_ROUTES(), 'POST /api/cards/pkce/start': { card: 'pkce', loginHint: 'alice', state: 'credentials_required', status: 'USERNAME_PASSWORD_REQUIRED', trace: [] } });
    go('#/run/pkce');
    render(<App />);
    await userEvent.type(await screen.findByLabelText('User (login_hint)'), 'alice');
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    const form = await screen.findByRole('form', { name: 'Sign-in form' });
    expect(within(form).getByLabelText('Username')).toHaveValue('alice');
    expect(server.calls.find((c) => c.path === '/api/cards/pkce/start').body).toEqual({ loginHint: 'alice' });
  });

  it('the password takes a paste, and Show/Hide switches it to plain text and back without losing it (macOS Secure Input)', async () => {
    mockServer({ ...BASE_ROUTES(), 'POST /api/cards/pkce/start': { card: 'pkce', state: 'credentials_required', status: 'USERNAME_PASSWORD_REQUIRED', trace: [] } });
    go('#/run/pkce');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    const form = await screen.findByRole('form', { name: 'Sign-in form' });
    const pass = within(form).getByLabelText('Password');
    pass.focus();
    await userEvent.paste('pasted-secret');
    expect(pass).toHaveValue('pasted-secret');
    expect(pass).toHaveAttribute('type', 'password');
    await userEvent.click(within(form).getByRole('button', { name: 'Show' }));
    expect(pass).toHaveAttribute('type', 'text');
    expect(pass).toHaveValue('pasted-secret');
    expect(pass.getAttribute('value') || '').toBe('');
    await userEvent.click(within(form).getByRole('button', { name: 'Hide' }));
    expect(pass).toHaveAttribute('type', 'password');
  });

  it('CIBA names who will approve, and Run waits until there is someone (typed, or the signed-in user)', async () => {
    const ready = CARDS.map((c) => (c.id === 'ciba' ? { ...c, ready: true, missing: [] } : c));
    let signedIn = false;
    const server = mockServer({ ...BASE_ROUTES(), 'GET /api/cards': { cards: ready },
      'GET /api/me': () => ({ body: signedIn ? { signedIn: true, user: { subject: 'user-id-1', username: 'alice' } } : { signedIn: false } }),
      'POST /api/cards/ciba/start': { state: 'pending', trace: [] }, 'POST /api/cards/ciba/poll': { state: 'approved', trace: [] } });
    go('#/run/ciba');
    const { unmount } = render(<App />);
    const run = await screen.findByRole('button', { name: 'Run' });
    expect(run).toBeDisabled();
    expect(screen.getByText(/Type the user who should approve, or/)).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('User (login_hint)'), 'bob');
    expect(screen.getByText('bob', { selector: 'strong' })).toBeInTheDocument();
    expect(run).toBeEnabled();
    unmount();
    signedIn = true;
    render(<App />);
    expect(await screen.findByText('alice', { selector: '#ciba-who strong' })).toBeInTheDocument();
    expect(screen.getByLabelText('User (login_hint)')).toHaveAttribute('placeholder', 'alice');
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    await waitFor(() => expect(server.calls.some((c) => c.path === '/api/cards/ciba/start')).toBe(true));
  });

  it('CIBA says PingOne asked the user through its own authenticator, offers no approve button, and the poll finishes', async () => {
    const ready = CARDS.map((c) => (c.id === 'ciba' ? { ...c, ready: true, missing: [] } : c));
    let polls = 0;
    const pending = { state: 'pending', loginHint: 'bob', bindingMessage: 'PAY-42', interval: 1, trace: [] };
    mockServer({ ...BASE_ROUTES(), 'GET /api/cards': { cards: ready },
      'POST /api/cards/ciba/start': pending,
      'POST /api/cards/ciba/poll': () => ({ body: (polls += 1) > 1 ? { state: 'approved', identity: { subject: 'bob' }, trace: [] } : pending }) });
    go('#/run/ciba');
    render(<App />);
    await userEvent.type(await screen.findByLabelText('User (login_hint)'), 'bob');
    await userEvent.click(screen.getByRole('button', { name: 'Run' }));
    const panel = await screen.findByRole('region', { name: 'Waiting for approval' });
    expect(within(panel).getByText('PingOne asked bob to approve')).toBeInTheDocument();
    expect(within(panel).getByText('PAY-42')).toBeInTheDocument();
    expect(within(panel).queryByRole('button')).toBeNull();
    expect(await screen.findByText(/The request ended: approved/, {}, { timeout: 4000 })).toBeInTheDocument();
  });

  it('device shows the user code and PingOne\'s verification link while it polls', async () => {
    const ready = CARDS.map((c) => (c.id === 'device' ? { ...c, advertised: true } : c));
    let polls = 0;
    const pending = { state: 'pending', userCode: 'WDJB-MJHT', verificationUri: 'https://auth.pingone.example/env-1/device', verificationUriComplete: 'https://auth.pingone.example/env-1/device?user_code=WDJB-MJHT', interval: 1, trace: [] };
    mockServer({ ...BASE_ROUTES(), 'GET /api/cards': { cards: ready },
      'POST /api/cards/device/start': pending,
      'POST /api/cards/device/poll': () => ({ body: (polls += 1) > 1 ? { state: 'approved', identity: { subject: 'u1' }, trace: [] } : pending }) });
    go('#/run/device');
    render(<App />);
    await userEvent.click(await screen.findByRole('button', { name: 'Run' }));
    const panel = await screen.findByRole('region', { name: 'Enter the code' });
    expect(within(panel).getByTestId('user-code')).toHaveTextContent('WDJB-MJHT');
    const link = within(panel).getByRole('link', { name: 'https://auth.pingone.example/env-1/device' });
    expect(link).toHaveAttribute('href', 'https://auth.pingone.example/env-1/device?user_code=WDJB-MJHT');
    expect(link).toHaveAttribute('rel', 'noreferrer noopener');
    expect(await screen.findByText(/The request ended: approved/, {}, { timeout: 4000 })).toBeInTheDocument();
  });
});

describe('playground', () => {
  it('CIBA takes a typed user when nobody is signed in and sends it as login_hint', async () => {
    const server = mockServer({ ...BASE_ROUTES(), 'GET /api/cards': { cards: CARDS.map((c) => (c.id === 'ciba' ? { ...c, ready: true, missing: [] } : c)) }, 'POST /api/cards/ciba/start': { status: 400, body: { error: 'stop_here' } } });
    go('#/playground');
    render(<App />);
    const nav = await screen.findByRole('navigation', { name: 'Flows' });
    await userEvent.click(within(nav).getByRole('button', { name: /CIBA/ }));
    const runAll = screen.getByRole('button', { name: 'Run all' });
    expect(runAll).toBeDisabled();
    await userEvent.type(screen.getByLabelText('User (login_hint)'), 'bob');
    expect(runAll).toBeEnabled();
    await userEvent.click(runAll);
    await waitFor(() => expect(server.calls.find((c) => c.path === '/api/cards/ciba/start')?.body?.loginHint).toBe('bob'));
  });

  it('lists every flow and executes exactly one step at a time', async () => {
    const server = mockServer({ ...BASE_ROUTES(), 'POST /api/cards/lifecycle/refresh': { outcome: 'accepted', trace: [hop('refresh', 'Refresh', 'POST', `${ISSUER}/token`, 200)] } });
    go('#/playground');
    render(<App />);
    const nav = await screen.findByRole('navigation', { name: 'Flows' });
    expect(within(nav).getAllByRole('button')).toHaveLength(11);
    await userEvent.click(within(nav).getByRole('button', { name: /Token lifecycle/ }));
    await userEvent.click(screen.getByRole('button', { name: 'Execute step 1: Refresh: trade the refresh token for new tokens' }));
    expect(await screen.findByText('PingOne accepted the refresh: 200')).toBeInTheDocument();
    expect(server.calls.filter((c) => c.method === 'POST').map((c) => c.path)).toEqual(['/api/cards/lifecycle/refresh']);
    expect(screen.getByRole('region', { name: 'Step 1 raw' })).toBeInTheDocument();
  });
});

describe('no redirect, no other host', () => {
  it('no source file navigates the window or calls fetch with an absolute URL', () => {
    const files = [];
    const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (/\.(js|jsx)$/.test(e.name) && !/\.test\.|testApi|testSetup/.test(e.name)) files.push(p); } };
    walk(here);
    for (const f of files) {
      const text = fs.readFileSync(f, 'utf8');
      // The vendored FloatingDialog's pop-out is the one window.open, always a blank same-origin window ('' URL), never a page;
      // it navigates nothing and calls fetch nowhere (floating-dialog/floating-dialog.test.jsx proves the pop-out).
      if (f.endsWith(path.join('floating-dialog', 'FloatingDialog.jsx'))) { expect(text).not.toMatch(/window\.open\((?!["']{2}, )/); expect(text).toMatch(/window\.open\("", name, /); expect(text).not.toMatch(/location\.(href|assign|replace)\s*[=(]|location\s*=|fetch\(/); continue; }
      expect([f, /location\.(href|assign|replace)\s*[=(]|window\.open\(|location\s*=/.test(text)]).toEqual([f, false]);
      expect([f, /fetch\(\s*['"`]https?:/.test(text)]).toEqual([f, false]);
    }
  });
});

describe('mock labels', () => {
  it('a mock-issued token and a mock hop say mock', async () => {
    const { TokenView, TraceList } = await import('./Proof.jsx');
    render(<><TokenView label="Access token" token={{ masked: 'eyJhbG...abcd', length: 300, kind: 'JWT', claims: { sub: 'x' }, mock: true }} />
      <TraceList trace={[{ id: 'discovery', title: 'Read PingOne discovery', mock: true, request: { method: 'GET', url: 'https://auth.pingone-mock.invalid/e/as/.well-known/openid-configuration' }, response: { status: 200, body: {} } }]} /></>);
    expect(screen.getAllByText('mock')).toHaveLength(2);
  });

  it('a mock token is shown whole and labelled; a live token stays masked', async () => {
    const { TokenView } = await import('./Proof.jsx');
    // Built at run time: a literal JWT in the source is flagged by gitleaks, even a fake one.
    const whole = [btoa('{"alg":"ES256"}'), btoa('{"sub":"alice"}'), btoa('signature')].join('.');
    const { unmount } = render(<TokenView label="Access token" token={{ value: whole, length: whole.length, kind: 'JWT', claims: { sub: 'alice' }, mock: true }} />);
    // The shared JsonPane shows a token whole, in three coloured segments, so the text is the pane's content, not one text node.
    expect(screen.getByLabelText('Mock token').textContent).toBe(whole);
    expect(screen.getByText('mock token, shown whole')).toBeInTheDocument();
    unmount();
    render(<TokenView label="Access token" token={{ masked: 'eyJhbG...abcd', length: 300, kind: 'JWT', claims: { sub: 'alice' } }} />);
    expect(screen.getByText('eyJhbG...abcd')).toBeInTheDocument();
    expect(screen.queryByLabelText('Mock token')).toBeNull();
    expect(document.body.textContent).not.toContain(whole);
    expect(screen.getByText('masked')).toBeInTheDocument();
  });

  it('request, response and claims JSON go through the shared JsonPane: Form | JSON, this lab\'s hot keys, never a bare pre', async () => {
    const { TraceList } = await import('./Proof.jsx');
    const { setJsonView } = await import('./components/JsonPane.jsx');
    const trace = [{ id: 'authorize', title: 'Open the flow', request: { method: 'POST', url: 'https://auth.pingone-mock.invalid/e/as/authorize', params: { grant_type: 'authorization_code' }, body: { response_mode: 'pi.flow' } }, response: { status: 200, body: { status: 'USERNAME_PASSWORD_REQUIRED' } }, claims: { sub: 'alice', acr: 'Single_Factor' } }];
    setJsonView('raw');
    try {
      const { container } = render(<TraceList trace={trace} />);
      const panes = [...container.querySelectorAll('pre')];
      expect(panes).toHaveLength(4); // parameters, request body, response body, decoded claims
      expect(panes.every((p) => p.classList.contains('json'))).toBe(true);
      expect(screen.getAllByRole('button', { name: 'Form' })).toHaveLength(4);
      expect(screen.getAllByRole('button', { name: 'JSON' })).toHaveLength(4);
      const hot = [...container.querySelectorAll('.jtok--hot')].map((n) => n.textContent);
      expect(hot).toContain('"status"');
      expect(hot).toContain('"acr"');
    } finally { setJsonView('form'); }
  });

  it('in mock mode the sign-in dialog names the mock demo user and fills the username', async () => {
    const Credentials = (await import('./views/Credentials.jsx')).default;
    mockServer({ 'GET /api/config': { mode: 'mock', mockSignin: { allowed: true, username: 'alice', password: 'correct-horse-battery' } } });
    render(<Credentials onSubmit={() => {}} />);
    expect(await screen.findByTestId('mock-user')).toHaveTextContent('alice / correct-horse-battery');
    expect(screen.getByLabelText('Username')).toHaveValue('alice');
  });
});

describe('workspace (rule 13)', () => {
  afterEach(() => { window.history.replaceState(null, '', '/'); });
  it('names the workspace on every call and shows it in the header', async () => {
    window.history.replaceState(null, '', '/?workspace=team-a');
    const { impl } = mockServer(BASE_ROUTES(null));
    render(<App />);
    expect(await screen.findByTestId('workspace')).toHaveValue('team-a');
    expect(impl.mock.calls.length).toBeGreaterThan(0);
    expect(impl.mock.calls.every(([, init]) => init.headers['x-lab-workspace'] === 'team-a')).toBe(true);
  });
  it('uses "default" when none is chosen and refuses a bad name', async () => {
    window.history.replaceState(null, '', '/?workspace=Not%20Valid!');
    const { impl } = mockServer(BASE_ROUTES(null));
    render(<App />);
    expect(await screen.findByTestId('workspace')).toHaveValue('default');
    expect(impl.mock.calls.every(([, init]) => init.headers['x-lab-workspace'] === 'default')).toBe(true);
    await userEvent.clear(screen.getByTestId('workspace'));
    await userEvent.type(screen.getByTestId('workspace'), 'Bad Name');
    expect(screen.getByRole('button', { name: 'Switch' })).toBeDisabled();
  });
});

describe('spec notes, token tab and mock wording', () => {
  it('every flow card shows its spec note under the title: standard badge and link, what it solves, an example, why it matters for agents', async () => {
    mockServer(BASE_ROUTES());
    go('#/run/pkce');
    render(<App />);
    const note = await screen.findByRole('complementary', { name: 'About this flow' });
    expect(within(note).getByRole('link', { name: 'RFC 7636' })).toHaveAttribute('href', 'https://www.rfc-editor.org/rfc/rfc7636');
    for (const label of ['What it solves', 'Real-world example', 'Why it matters for AI agents']) expect(within(note).getByText(label)).toBeInTheDocument();
  });

  it('the Playground shows the note under the flow title, and a Tokens tab with the access and ID tokens of the last settled step', async () => {
    const claims = { sub: 'abc', scope: 'orders:read' };
    mockServer({ ...BASE_ROUTES(), 'POST /api/cards/client-credentials/token': { outcome: 'accepted', accessToken: { masked: 'eyJhbG...abcd', length: 300, kind: 'JWT', claims }, trace: [hop('token', 'Token', 'POST', `${ISSUER}/token`, 200)] } });
    go('#/playground');
    render(<App />);
    const nav = await screen.findByRole('navigation', { name: 'Flows' });
    await userEvent.click(within(nav).getByRole('button', { name: /Client credentials/ }));
    expect(within(screen.getByRole('complementary', { name: 'About this flow' })).getByRole('link', { name: 'RFC 6749 section 4.4' })).toBeInTheDocument();
    const tokensTab = screen.getByRole('tab', { name: 'Tokens' });
    await userEvent.click(tokensTab);
    expect(tokensTab).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByText(/No token yet/)).toBeVisible();
    await userEvent.click(screen.getByRole('tab', { name: 'Run' }));
    await userEvent.click(screen.getByRole('button', { name: 'Run all' }));
    await screen.findByText('PingOne accepted the token request: 200');
    await userEvent.click(tokensTab);
    const panel = screen.getByRole('tabpanel', { name: 'Tokens' });
    expect(within(panel).getByRole('heading', { name: 'Access token' })).toBeVisible();
    expect(within(panel).getByText(/orders:read/)).toBeVisible();
  });

  it('the Playground intro says which PingOne it calls, by mode', async () => {
    mockServer({ ...BASE_ROUTES(null), 'GET /api/config': { ...BASE_ROUTES(null)['GET /api/config'], mode: 'mock' } });
    go('#/playground');
    const { unmount } = render(<App />);
    expect(await screen.findByText(/the lab calls the in-lab mock PingOne\./)).toBeInTheDocument();
    unmount();
    mockServer({ ...BASE_ROUTES(), 'GET /api/config': { ...BASE_ROUTES()['GET /api/config'], mode: 'live' } });
    render(<App />);
    expect(await screen.findByText(/the lab calls your PingOne\./)).toBeInTheDocument();
  });

  it('the Playground intro stays neutral until the config has loaded, then names the mode', async () => {
    const { impl } = mockServer({ ...BASE_ROUTES(null), 'GET /api/config': { ...BASE_ROUTES(null)['GET /api/config'], mode: 'mock' } });
    const real = impl.getMockImplementation();
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    impl.mockImplementation(async (path, init) => { if (path === '/api/config') await gate; return real(path, init); });
    go('#/playground');
    render(<App />);
    expect(await screen.findByText(/the lab calls PingOne\./)).toBeInTheDocument();
    expect(screen.queryByText(/the lab calls your PingOne/)).not.toBeInTheDocument();
    release();
    expect(await screen.findByText(/the lab calls the in-lab mock PingOne\./)).toBeInTheDocument();
  });
});
