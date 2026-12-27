/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "registerSW.js",
    "revision": "1872c500de691dce40960bb85481de07"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "ffcdfc82aec0fcc4939075fa00537840"
  }, {
    "url": "pwa-512x512.png",
    "revision": "4e0aff8ee7eb41fbc93187cd9bd3afe0"
  }, {
    "url": "pwa-192x192.png",
    "revision": "1e33f5b4e1df1879271c5197b58fd7dc"
  }, {
    "url": "index.html",
    "revision": "48495a13de09a30965f8476500f2abbe"
  }, {
    "url": "icon.svg",
    "revision": "503de9a51504b57e4da9fe56ce37496e"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "bbe8f74a04277437c6dff4c88412abcc"
  }, {
    "url": "assets/xlsx-DILO5d-A.js",
    "revision": null
  }, {
    "url": "assets/web-7JZctdB8.js",
    "revision": null
  }, {
    "url": "assets/sqliteAdapter-DxiVhxjA.js",
    "revision": null
  }, {
    "url": "assets/index-LO-uTLlH.js",
    "revision": null
  }, {
    "url": "assets/index-DpS5PFsM.css",
    "revision": null
  }, {
    "url": "assets/firebase-DgWpj8IQ.js",
    "revision": null
  }, {
    "url": "assets/esm-opvDSZK_.js",
    "revision": null
  }, {
    "url": "assets/aistudio/icons8-sms-48_fb7afaf6.png",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_20261215-161946_1ddc8135.png",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "bbe8f74a04277437c6dff4c88412abcc"
  }, {
    "url": "icon.svg",
    "revision": "503de9a51504b57e4da9fe56ce37496e"
  }, {
    "url": "pwa-192x192.png",
    "revision": "1e33f5b4e1df1879271c5197b58fd7dc"
  }, {
    "url": "pwa-512x512.png",
    "revision": "4e0aff8ee7eb41fbc93187cd9bd3afe0"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "ffcdfc82aec0fcc4939075fa00537840"
  }, {
    "url": "robots.txt",
    "revision": "f71d20196d4caf35b6a670db8c70b03d"
  }, {
    "url": "manifest.webmanifest",
    "revision": "27537ef10e79a89e1d24076085e39bf1"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));
