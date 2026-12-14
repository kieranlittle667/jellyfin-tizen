const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');

test('build keeps used fonts and injects the Tizen scripts before the loader', async (t) => {
    const root = await fs.mkdtemp(path.join(os.tmpdir(), 'tizen-build-'));
    const cwd = process.cwd();
    const env = { ...process.env };
    t.after(async () => {
        process.chdir(cwd);
        for (const key of ['JELLYFIN_WEB_DIR', 'DISCARD_UNUSED_FONTS']) {
            if (env[key] === undefined) delete process.env[key];
            else process.env[key] = env[key];
        }
        await fs.rm(root, { recursive: true, force: true });
    });
    process.chdir(root);
    await fs.mkdir('dist');
    process.env.JELLYFIN_WEB_DIR = path.resolve('dist');
    process.env.DISCARD_UNUSED_FONTS = '1';
    await fs.writeFile('dist/index.html', '<!DOCTYPE html><html><head></head><body></body></html>');
    await fs.writeFile('dist/main.js', 'const font = "used.woff2";');
    await fs.writeFile('dist/used.woff2', 'keep');
    await fs.writeFile('dist/unused.woff2', 'discard');

    const { default: build, modifyIndex } = await import('../gulpfile.js');
    await new Promise((resolve, reject) => build(error => error ? reject(error) : resolve()));
    assert.deepEqual((await fs.readdir('www')).sort(), ['index.html', 'main.js', 'used.woff2']);
    const html = await fs.readFile('www/index.html', 'utf8');
    assert.match(html, /webapis\.js.*tizen\.js.*scripts\/apploader\.js/);
    assert.match(html, /Content-Security-Policy/);

    await fs.writeFile('dist/index.html', '<body><script src="old-apploader.js"></script></body>');
    await modifyIndex();
    const existing = await fs.readFile('www/index.html', 'utf8');
    assert.match(existing, /tizen\.js.*old-apploader\.js/);
    assert.equal(existing.match(/apploader/g).length, 1);
});
