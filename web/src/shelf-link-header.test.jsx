import { describe, it, expect, vi, afterEach, beforeEach } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import App from './App.jsx';
import { mockServer, BASE_ROUTES } from './testApi.js';

// The header's Shelf link back to the Demo Shelf (owner, 2026-12-03): <ShelfLink/> in the TopMenu asks this lab's GET /api/shelf, which answers
// from SHELF_URL. The lab's own home view (#/), which it used to call "Shelf" too, is now "Catalog" everywhere a visitor reads it (owner decision),
// so the one link named Shelf on the page is the way back to the Demo Shelf.
beforeEach(() => { window.location.hash = '#/'; });
afterEach(() => { vi.unstubAllGlobals(); window.history.replaceState(null, '', '/'); });

const shelfApp = (shelf) => mockServer({ ...BASE_ROUTES(), 'GET /api/shelf': shelf });

describe('Shelf link in the header', () => {
  it('shows exactly one Shelf link, to the URL /api/shelf answers, in a new tab, and asks with the workspace header', async () => {
    window.history.replaceState(null, '', '/?workspace=team-a');
    const { impl } = shelfApp({ shelfUrl: 'https://shelf.example:8443/demo-shelf' });
    render(<App />);
    const bar = within(await screen.findByTestId('top-menu'));
    const link = await bar.findByRole('link', { name: 'Shelf' });
    expect(link).toHaveAttribute('href', 'https://shelf.example:8443/demo-shelf');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getAllByRole('link', { name: 'Shelf' })).toHaveLength(1);
    const shelfCalls = impl.mock.calls.filter(([u]) => u === '/api/shelf');
    expect(shelfCalls.length).toBeGreaterThan(0);
    expect(shelfCalls.every(([, init]) => init.headers['x-lab-workspace'] === 'team-a')).toBe(true);
  });

  it('shows no Shelf link when /api/shelf has no URL (never a broken link)', async () => {
    const { calls } = shelfApp({ shelfUrl: null });
    render(<App />);
    await screen.findByTestId('top-menu');
    await vi.waitFor(() => expect(calls.some((c) => c.path === '/api/shelf')).toBe(true));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('link', { name: 'Shelf' })).toBeNull();
  });
});

describe('the lab\'s own home view is called Catalog', () => {
  it('the nav pill, the page heading and the tab title say Catalog, and no other text says shelf', async () => {
    shelfApp({ shelfUrl: null });
    render(<App />);
    const nav = within(screen.getByRole('navigation', { name: 'Main' }));
    expect(nav.getByRole('link', { name: 'Catalog' })).toHaveAttribute('href', '#/');
    expect(await screen.findByRole('heading', { level: 2, name: 'The catalog' })).toBeInTheDocument();
    expect(document.title).toMatch(/^Catalog - /);
    expect(document.body.textContent).not.toMatch(/shelf/i);
  });

  for (const [hash, crumb] of [['#/run/pkce', 'PKCE'], ['#/playground', 'Playground']]) {
    it(`the breadcrumb on ${hash} starts with Catalog`, async () => {
      window.location.hash = hash;
      shelfApp({ shelfUrl: null });
      render(<App />);
      await vi.waitFor(() => expect(document.querySelector('.crumbs')).not.toBeNull());
      const crumbs = document.querySelector('.crumbs');
      expect(within(crumbs).getByRole('link', { name: 'Catalog' })).toHaveAttribute('href', '#/');
      expect(crumbs).toHaveTextContent(`Catalog / ${crumb}`);
      expect(document.body.textContent).not.toMatch(/shelf/i);
    });
  }

  it('the settings page links back to the catalog', async () => {
    window.location.hash = '#/settings';
    mockServer({ ...BASE_ROUTES(), 'GET /api/shelf': { shelfUrl: null }, 'GET /api/settings': { settings: { p1: { environmentId: 'env-1', region: 'com', redirectUri: 'http://127.0.0.1:5500/callback' } }, ready: { discovery: true } } });
    render(<App />);
    expect(await screen.findByRole('link', { name: 'Back to the catalog' })).toHaveAttribute('href', '#/');
  });
});
