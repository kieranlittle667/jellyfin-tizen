import fs from 'fs';
import gulp from 'gulp';
import { deleteAsync as del } from 'del';
import { JSDOM } from 'jsdom';
import path from 'path';

// Allow overriding of jellyfin-web directory
let WEB_DIR = process.env.JELLYFIN_WEB_DIR || 'node_modules/jellyfin-web/dist';
WEB_DIR = path.resolve(WEB_DIR);
console.info('Using jellyfin-web from', WEB_DIR);

const DISCARD_UNUSED_FONTS = !!process.env.DISCARD_UNUSED_FONTS;

const paths = {
    assets: {
        src: [
            WEB_DIR + '/**/*',
            '!' + WEB_DIR + '/index.html'
        ],
        dest: 'www/'
    },
    index: {
        src: WEB_DIR + '/index.html',
        dest: 'www/'
    }
};

// Clean the www directory
function clean() {
    return del([
        'www'
    ]);
}

// Search for used fonts and add them to assets
async function searchFonts() {
    if (!DISCARD_UNUSED_FONTS) return;

    const files = await fs.promises.readdir(WEB_DIR);
    const used = new Set();
    for (const file of files) {
        if (!file.startsWith('main') || !file.endsWith('.js')) continue;

        const script = await fs.promises.readFile(path.join(WEB_DIR, file), 'utf8');
        for (const match of script.match(/[a-z0-9._-]*\.woff2/gi) || []) {
            used.add(match);
        }
    }

    // Gulp applies exclusions even to files explicitly added afterwards.
    for (const file of files) {
        if (file.endsWith('.woff2') && !used.has(file)) {
            paths.assets.src.push('!' + WEB_DIR + '/' + file);
        }
    }
}

// Copy unmodified assets
function copy() {
    return gulp.src(paths.assets.src, { encoding: false })
        .pipe(gulp.dest(paths.assets.dest));
}

// Add required tags to index.html
async function modifyIndex() {
    const dom = new JSDOM(await fs.promises.readFile(paths.index.src, 'utf8'));
    const { document } = dom.window;

    // inject CSP meta tag
    const meta = document.createElement('meta');
    meta.setAttribute('http-equiv', 'Content-Security-Policy');
    meta.setAttribute('content', 'default-src * \'self\' \'unsafe-inline\' \'unsafe-eval\' data: gap: file: filesystem: ws: wss:;');
    document.head.appendChild(meta);

    // Search for injected main.bundle
    let apploader = document.querySelector('script[src^=main]');

    if (apploader) {
        console.debug('Found injected main.bundle');
        apploader.setAttribute('defer', '');
    } else {
        // Search for injected apploader
        apploader = document.body.querySelector('script[src*="apploader"]');

        if (apploader) {
            console.debug('Found injected apploader');
            apploader.setAttribute('defer', '');
        } else {
            console.debug('Inject apploader');

            // inject apploader.js
            apploader = document.createElement('script');
            apploader.setAttribute('src', 'scripts/apploader.js');
            apploader.setAttribute('defer', '');
            document.body.appendChild(apploader);
        }
    }

    const injectTarget = apploader.parentNode;

    // inject webapis.js
    const webapis = document.createElement('script');
    webapis.setAttribute('src', '$WEBAPIS/webapis/webapis.js');
    injectTarget.insertBefore(webapis, apploader);

    // inject appMode script
    const appMode = document.createElement('script');
    appMode.text = 'window.appMode=\'cordova\';';
    injectTarget.insertBefore(appMode, apploader);

    // inject tizen.js
    const tizen = document.createElement('script');
    tizen.setAttribute('src', '../tizen.js');
    tizen.setAttribute('defer', '');
    injectTarget.insertBefore(tizen, apploader);

    await fs.promises.mkdir(paths.index.dest, { recursive: true });
    await fs.promises.writeFile(path.join(paths.index.dest, 'index.html'), dom.serialize());
}

// Default build task
const build = gulp.series(
    clean,
    searchFonts,
    gulp.parallel(copy, modifyIndex)
);

// Export tasks so they can be run individually
export {
    clean,
    copy,
    modifyIndex
};
// Export default task
export default build;
