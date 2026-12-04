// The vendored shared/shelf-link file (ShelfLink.jsx) matches its pin file byte for byte, and the pin is the canonical hash.
// It comes from curtismu7/AI-DEMO-Standalone shared/shelf-link (main, last changed in 8ac8f9c0): change it there, re-pin, re-vendor; never edit it here.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';

const CANONICAL = { 'ShelfLink.jsx': '061921418812b339ad1321bbe0108f4119dec7f144ba6363e16b15a8bf7296d0' };

describe('vendored shelf-link', () => {
  it('matches ShelfLink.sha256, which is the canonical hash', () => {
    const dir = path.join(process.cwd(), 'src', 'components');
    const [hash, name] = fs.readFileSync(path.join(dir, 'ShelfLink.sha256'), 'utf8').trim().split(/\s+/);
    expect(name).toBe('ShelfLink.jsx');
    expect(hash, 'ShelfLink.sha256 is the canonical hash').toBe(CANONICAL['ShelfLink.jsx']);
    expect(createHash('sha256').update(fs.readFileSync(path.join(dir, 'ShelfLink.jsx'))).digest('hex')).toBe(hash);
  });
});
