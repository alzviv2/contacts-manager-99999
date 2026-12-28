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
define(['./workbox-7e5eb42b'], (function (workbox) { 'use strict';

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
    "revision": "a715fb0214e34b9f922a0a6d4c20af47"
  }, {
    "url": "icon.svg",
    "revision": "503de9a51504b57e4da9fe56ce37496e"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "bbe8f74a04277437c6dff4c88412abcc"
  }, {
    "url": "assets/xlsx-DFCGu4-A.js",
    "revision": null
  }, {
    "url": "assets/web-CpC-67xE.js",
    "revision": null
  }, {
    "url": "assets/sqliteAdapter-D21lg8ca.js",
    "revision": null
  }, {
    "url": "assets/index-D-XW0COC.js",
    "revision": null
  }, {
    "url": "assets/index-Cc5bZIp2.css",
    "revision": null
  }, {
    "url": "assets/firebase-dloibCF7.js",
    "revision": null
  }, {
    "url": "assets/esm-d6zWUXTb.js",
    "revision": null
  }, {
    "url": "assets/TrashModal-DSwVYM3-.js",
    "revision": null
  }, {
    "url": "assets/ImportModal-C3cRuwKP.js",
    "revision": null
  }, {
    "url": "assets/GlobalDuplicatesModal-IXU5fMZg.js",
    "revision": null
  }, {
    "url": "assets/ForgotPasswordModal-BvctPHvM.js",
    "revision": null
  }, {
    "url": "assets/FindReplaceModal-DsIP4C0a.js",
    "revision": null
  }, {
    "url": "assets/ExportModal-_8sML8_G.js",
    "revision": null
  }, {
    "url": "assets/DuplicateAddressesModal-BMQ8PGHg.js",
    "revision": null
  }, {
    "url": "assets/ContactFormModal-d6JJGWuI.js",
    "revision": null
  }, {
    "url": "assets/ContactCardMenuModal-C0VVORdK.js",
    "revision": null
  }, {
    "url": "assets/ChangeRequestsModal-C77rFXcv.js",
    "revision": null
  }, {
    "url": "assets/BackupsModal-BVEXp9DV.js",
    "revision": null
  }, {
    "url": "assets/AuditLogsModal-0lrvvH3w.js",
    "revision": null
  }, {
    "url": "assets/AppUpdateNoticeModal-C6ci_n2q.js",
    "revision": null
  }, {
    "url": "assets/AppUpdateAdminModal-CWknG8sD.js",
    "revision": null
  }, {
    "url": "assets/AccountsModal-Cw7pbb41.js",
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
    "revision": "5e0bd1c281a62a380d7a948085bfe2d1"
  }, {
    "url": "manifest.webmanifest",
    "revision": "27537ef10e79a89e1d24076085e39bf1"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html")));

}));
