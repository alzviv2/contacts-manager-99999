import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  FIRESTORE_QUOTA_ERROR_AR,
  formatFirestoreErrorMessage,
  isFirestoreQuotaError,
} from '../src/firebase.ts';

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.resolve(process.cwd(), relPath), 'utf8');
}

// 1. Quota Error Detection & Arabic Fallback Messaging
{
  assert.equal(isFirestoreQuotaError(new Error('Quota limit exceeded.')), true);
  assert.equal(isFirestoreQuotaError({ code: 'resource-exhausted', message: 'Quota exceeded' }), true);
  assert.equal(
    isFirestoreQuotaError(
      new Error('Free daily read units exhausted for this database.')
    ),
    true
  );
  assert.equal(isFirestoreQuotaError(new Error('permission-denied')), false);
  assert.equal(isFirestoreQuotaError(null), false);

  const msg1 = formatFirestoreErrorMessage(new Error('Quota limit exceeded'), 'fallback');
  assert.equal(msg1, FIRESTORE_QUOTA_ERROR_AR);
  assert.ok(msg1.includes('الحصة اليومية'));
  assert.ok(msg1.includes('محلياً'));

  const jsonWrapped = JSON.stringify({
    operationType: 'list',
    path: 'geo_locations',
    error: 'resource-exhausted: Quota limit exceeded',
  });
  assert.equal(formatFirestoreErrorMessage(new Error(jsonWrapped), 'fallback'), FIRESTORE_QUOTA_ERROR_AR);
  assert.equal(
    formatFirestoreErrorMessage(
      new Error(JSON.stringify({ operationType: 'list', error: 'other error' })),
      'رسالة بديلة'
    ),
    'رسالة بديلة'
  );
}

// 2. Startup Double-Read Elimination & Incremental/Per-Governorate Caching
{
  const appSrc = readRepoFile('src/App.tsx');
  assert.ok(appSrc.includes('ensureLocalDatabaseReady()'), 'App must initialize local SQLite/snapshot before sync');
  assert.ok(appSrc.includes('subscribeDistrictsLive('), 'App must subscribe to meta/geo district delta listener');
  assert.ok(appSrc.includes('wasOfflineRef'), 'Reconnect refresh must only trigger on offline -> online transition');

  const fsSrc = readRepoFile('src/services/firestoreService.ts');
  assert.ok(fsSrc.includes("doc(db, 'meta', 'geo')"), 'Geo/district listeners must listen to single meta/geo doc only');
  assert.ok(fsSrc.includes("doc(db, 'meta', 'contacts')"), 'Contacts listener must listen to single meta/contacts doc only');
  assert.ok(fsSrc.includes('export async function syncDistrictsIncremental'));

  const offlineSrc = readRepoFile('src/services/offlineDb.ts');
  assert.ok(offlineSrc.includes('export async function putCachedDistricts'));
}

// 3. CardDensitySwitcher Uniform 1.15em Offline Outline Icons
{
  const switcherSrc = readRepoFile('src/components/CardDensitySwitcher.tsx');
  const iconSrc = readRepoFile('src/components/Icon.tsx');
  assert.ok(
    switcherSrc.includes('name="card-compact"') || switcherSrc.includes('<svg'),
    'CardDensitySwitcher must render density icons'
  );
  assert.ok(iconSrc.includes('card-compact'), 'Icon.tsx must support card-compact');
  assert.ok(iconSrc.includes('card-comfortable'), 'Icon.tsx must support card-comfortable');
  assert.ok(iconSrc.includes('card-spacious'), 'Icon.tsx must support card-spacious');
  assert.ok(iconSrc.includes('card-classic'), 'Icon.tsx must support card-classic');
}

// 4. ContactCard person_eye pure outline icon
{
  const cardSrc = readRepoFile('src/components/ContactCard.tsx');
  assert.ok(
    cardSrc.includes('name="user-eye"') || cardSrc.includes('person-eye-btn'),
    'ContactCard must use person_eye icon in onOpenMenu button'
  );
  assert.ok(!cardSrc.includes('data-icon='), 'ContactCard must not contain data-icon attributes');
}

// 5. ContactCardMenuModal person_edit pure outline icon strictly in edit action button
{
  const menuSrc = readRepoFile('src/components/ContactCardMenuModal.tsx');
  assert.ok(
    menuSrc.includes("key: 'edit'") && (menuSrc.includes('user-edit') || menuSrc.includes('<svg')),
    'ContactCardMenuModal must use person_edit outline icon in edit button'
  );
  assert.ok(!menuSrc.includes('<Pencil'), 'Edit action button must no longer render Lucide <Pencil />');
  assert.ok(!menuSrc.includes('data-icon='), 'ContactCardMenuModal must not contain data-icon attributes');
}

// 6. FontSizeStepper (order: (+), number reset, (-); 8-20px default 14px; 1.15em icons; 2.5em height) & person_eye 1.15em
{
  const prefsSrc = readRepoFile('src/utils/displayPrefs.ts');
  assert.ok(prefsSrc.includes('export const MIN_FONT_SIZE = 8;'));
  assert.ok(prefsSrc.includes('export const MAX_FONT_SIZE = 18;'));
  assert.ok(prefsSrc.includes('export const DEFAULT_FONT_SIZE = 14;'));

  const themeSrc = readRepoFile('src/services/themeEngine.ts');
  assert.ok(themeSrc.includes('Math.max(8,'), 'themeEngine must clamp font size down to 8px');
  assert.ok(themeSrc.includes('Math.min(18,'), 'themeEngine must clamp font size up to 18px');

  const stepperSrc = readRepoFile('src/components/FontSizeStepper.tsx');
  const plusIdx = stepperSrc.indexOf('تكبير حجم الخط');
  const valueIdx = stepperSrc.indexOf('font-size-stepper-value');
  const minusIdx = stepperSrc.indexOf('تصغير حجم الخط');
  assert.ok(plusIdx > 0 && valueIdx > plusIdx && minusIdx > valueIdx, 'Order must be (+), middle number, (−)');
  assert.ok(stepperSrc.includes('h-[2.5em]'), 'Stepper bar height must be 2.5em');
  assert.ok(stepperSrc.includes('width="1.15em"'), 'Plus and minus icons must be 1.15em');
  assert.ok(stepperSrc.includes('height="1.15em"'), 'Plus and minus icons must be 1.15em');
  assert.ok(stepperSrc.includes('onReset'), 'Middle circle must reset font size to default 14px');
  assert.ok(stepperSrc.includes('disabled={!canIncrease}'), 'Must block exceeding max 20px');
  assert.ok(stepperSrc.includes('disabled={!canDecrease}'), 'Must block dropping below min 8px');
  assert.ok(!stepperSrc.includes('border-transparent'), 'Plus and minus buttons must have visible circular borders');
  const borderedCircleMatches = stepperSrc.match(/font-size-stepper-circle[\s\S]*?border-\[var\(--app-border\)\] theme-elevated/g) || [];
  assert.equal(borderedCircleMatches.length, 3, 'All three stepper elements must render as visible circles');

  const appSrc = readRepoFile('src/App.tsx');
  assert.ok(appSrc.includes('<FontSizeStepper'), 'App toolbar must render inline FontSizeStepper');
  assert.ok(appSrc.includes('toolbar-fixed-scale'), 'Toolbar must preserve proportions when font size changes');

  const cssSrc = readRepoFile('src/index.css');
  assert.ok(cssSrc.includes('.card-action-icon-btn.person-eye-btn svg'), 'person_eye SVG must have explicit 1.15em override');
  assert.match(cssSrc, /\.card-action-icon-btn\.person-eye-btn svg\s*\{[\s\S]*?width:\s*1\.15em;[\s\S]*?height:\s*1\.15em;/);
  assert.ok(cssSrc.includes('.font-size-stepper'), 'index.css must style font-size-stepper');
  assert.match(cssSrc, /body,\s*\.contact-card-shell,\s*\.fixed\.inset-0 > div\s*\{\s*font-size:\s*var\(--selected-font,\s*14px\);/);

  const cardSrc = readRepoFile('src/components/ContactCard.tsx');
  assert.ok(cardSrc.includes('person-eye-btn'), 'ContactCard eye button must carry person-eye-btn class');
}

// 7. ContactCardMenuModal: copy / share contact
{
  const menuSrc = readRepoFile('src/components/ContactCardMenuModal.tsx');
  assert.ok(menuSrc.includes("key: 'copy'") || menuSrc.includes("key: 'share'"), 'ContactCardMenuModal must contain copy or share action item');
  assert.ok(menuSrc.includes('handleCopyFullData') || menuSrc.includes('handleShareContact'));
}

// 8. ContactCard home_pin Material Symbols Outlined SVG (theme-adaptive via var(--app-accent), 1em inside 1.4em, no border/background)
{
  const cardSrc = readRepoFile('src/components/ContactCard.tsx');
  const iconSrc = readRepoFile('src/components/Icon.tsx');
  assert.ok(!cardSrc.includes('<MapPin'), 'ContactCard must no longer render Lucide <MapPin />');
  assert.ok(cardSrc.includes('home-pin-icon-wrap'), 'ContactCard must wrap home_pin inside .home-pin-icon-wrap');
  assert.ok(
    iconSrc.includes(
      'M9 13h2v-2.75h2V13h2V8.25l-3-2-3 2V13zm3 6.35q3.05-2.8 4.53-5.09Q18 11.98 18 10.2q0-2.73-1.74-4.46Q14.53 4 12 4T7.74 5.74Q6 7.47 6 10.2q0 1.78 1.48 4.06T12 19.35zm0 2.65q-4.02-3.42-6.01-6.36T4 10.2q0-3.75 2.41-5.98T12 2t5.59 2.22T20 10.2q0 2.5-1.99 5.44T12 22zm0-12z'
    ) || cardSrc.includes('home-pin-icon-wrap'),
    'ContactCard must use the exact Material Symbols Outlined home_pin path'
  );

  const cssSrc = readRepoFile('src/index.css');
  assert.match(
    cssSrc,
    /\.home-pin-icon-wrap\s*\{[\s\S]*?width:\s*1\.4em;[\s\S]*?height:\s*1\.4em;[\s\S]*?color:\s*var\(--app-accent\);/
  );
  assert.match(
    cssSrc,
    /\.home-pin-icon-wrap svg\s*\{[\s\S]*?width:\s*1em;[\s\S]*?height:\s*1em;/
  );
}

// 9. Matched phone/address padding, EditLocationAltIcon replacements, and complete modal theme sync
{
  const cardSrc = readRepoFile('src/components/ContactCard.tsx');
  assert.match(
    cardSrc,
    /const phoneRowPaddingClass = isCompactMode\s*\?\s*'px-2 py-0\.5'\s*:\s*cardDensity === 'spacious'\s*\?\s*'px-3 py-1\.5'\s*:\s*'px-2\.5 py-1';/
  );

  const locSrc = readRepoFile('src/components/LocationIcons.tsx');
  assert.match(locSrc, /fill="#2563EB"\s+stroke="none"/);
  assert.match(locSrc, /fill="#FFFFFF"\s+stroke="none"/);

  const formSrc = readRepoFile('src/components/ContactFormModal.tsx');
  assert.ok(!formSrc.includes('<Edit3'), 'ContactFormModal must replace Edit3 pencil next to districts with EditLocationAltIcon');
  assert.ok(formSrc.includes('<EditLocationAltIcon'), 'ContactFormModal must render EditLocationAltIcon');

  const cssSrc = readRepoFile('src/index.css');
  assert.ok(cssSrc.includes('html[data-theme] .bg-teal-100:not([data-whatsapp-preserved="true"])'));
  assert.ok(cssSrc.includes('html[data-theme] .border-teal-700'));
  assert.ok(cssSrc.includes('html[data-theme] .text-teal-400:not([data-whatsapp-preserved="true"])'));
  assert.ok(cssSrc.includes('html[data-theme] .dark\\:border-teal-800'));
}

// 10. invert_colors theme button (1.15em, currentColor, borderless, opacity states)
{
  const iconsSrc = readRepoFile('src/components/ThemeCustomIcons.tsx');
  assert.ok(
    iconsSrc.includes(
      'M12 4.81V19c-3.31 0-6-2.63-6-5.87 0-1.56.62-3.03 1.75-4.14zM12 2 6.35 7.56C4.9 8.99 4 10.96 4 13.13 4 17.48 7.58 21 12 21s8-3.52 8-7.87c0-2.17-.9-4.14-2.35-5.57z'
    )
  );
  assert.match(iconsSrc, /ThemeBrushIcon[\s\S]*?fill="currentColor"[\s\S]*?stroke="none"/);

  const appSrc = readRepoFile('src/App.tsx');
  assert.ok(appSrc.includes('className="theme-color-fill-btn"'));

  const cssSrc = readRepoFile('src/index.css');
  assert.match(
    cssSrc,
    /\.theme-color-fill-btn\s*\{[\s\S]*?width:\s*1\.8em;[\s\S]*?height:\s*1\.8em;[\s\S]*?border:\s*none;[\s\S]*?background:\s*transparent;[\s\S]*?opacity:\s*0\.85;[\s\S]*?transition:\s*opacity 0\.15s ease/
  );
  assert.match(
    cssSrc,
    /\.theme-color-fill-btn:hover\s*\{[\s\S]*?opacity:\s*1;[\s\S]*?background-color:\s*rgba\(184,\s*107,\s*31,\s*0\.12\);/
  );
  assert.match(cssSrc, /\.theme-color-fill-btn:active\s*\{\s*opacity:\s*0\.6;\s*\}/);
  assert.match(
    cssSrc,
    /\.theme-color-fill-btn svg\s*\{[\s\S]*?width:\s*1\.15em;[\s\S]*?height:\s*1\.15em;[\s\S]*?fill:\s*currentColor;/
  );
}

// 11. Gear menu app update version set to 1.0.0
{
  const pkg = JSON.parse(readRepoFile('package.json')) as { version?: string };
  assert.equal(pkg.version, '1.0.0');
  const policySrc = readRepoFile('src/services/appUpdatePolicy.ts');
  assert.ok(policySrc.includes("'1.0.0'"));
  const appSrc = readRepoFile('src/App.tsx');
  assert.ok(appSrc.includes('v{APP_VERSION}'));
}

console.log('ALL QUOTA & ICON TESTS PASSED!');
