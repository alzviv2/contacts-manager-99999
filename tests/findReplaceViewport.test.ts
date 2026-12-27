import assert from 'node:assert/strict';
import { computeFindReplaceViewportLayout } from '../src/services/findReplaceViewport';

// 1. Desktop (no virtual keyboard) -> uses CSS inset-0 & 90dvh without inline clamping
{
  const layout = computeFindReplaceViewportLayout({
    width: 1280,
    height: 800,
    offsetTop: 0,
    offsetLeft: 0,
    innerWidth: 1280,
    innerHeight: 800,
  });
  assert.equal(layout.useVisualViewportBox, false);
  assert.equal(layout.keyboardLikelyOpen, false);
  assert.equal(layout.modalMaxHeight, null);
  assert.equal(layout.controlsMaxHeight, null);
}

// 2. Mobile sizes with English (~260px) and Arabic (~315px) virtual keyboards (resizes-visual)
const mobileScreens = [
  { name: '320x568 SE1', w: 320, h: 568 },
  { name: '360x640 Android Small', w: 360, h: 640 },
  { name: '375x667 iPhone SE', w: 375, h: 667 },
  { name: '390x844 iPhone 14', w: 390, h: 844 },
  { name: '412x915 Android Large', w: 412, h: 915 },
];

for (const screen of mobileScreens) {
  for (const kbHeight of [260, 315]) {
    const visibleHeight = screen.h - kbHeight;
    const layout = computeFindReplaceViewportLayout({
      width: screen.w,
      height: visibleHeight,
      offsetTop: 24,
      offsetLeft: 0,
      innerWidth: screen.w,
      innerHeight: screen.h,
    });

    assert.equal(layout.useVisualViewportBox, true, `${screen.name} kb=${kbHeight}`);
    assert.equal(layout.keyboardLikelyOpen, true, `${screen.name} kb=${kbHeight}`);
    assert.equal(layout.overlayTop, 24);
    assert.equal(layout.overlayHeight, visibleHeight);
    assert.ok(layout.modalMaxHeight !== null);
    assert.ok(
      layout.modalMaxHeight! <= visibleHeight - 8,
      `Modal maxHeight ${layout.modalMaxHeight} must stay strictly above keyboard (visible=${visibleHeight})`
    );
    if (visibleHeight < 540) {
      assert.ok(layout.controlsMaxHeight !== null);
      // Fixed header (~52px) + footer (~44px) + controlsMaxHeight must still leave positive height for results
      assert.ok(
        layout.modalMaxHeight! - layout.controlsMaxHeight! >= 96,
        `Remaining space for results + chrome on ${screen.name} kb=${kbHeight} too small`
      );
    }
  }
}

// 3. Android WebView adjustResize (resizes-content: window.innerHeight shrinks together with visualViewport)
{
  const layout = computeFindReplaceViewportLayout({
    width: 360,
    height: 330,
    offsetTop: 0,
    offsetLeft: 0,
    innerWidth: 360,
    innerHeight: 330,
  });
  assert.equal(layout.keyboardLikelyOpen, true);
  assert.ok(layout.modalMaxHeight !== null && layout.modalMaxHeight <= 314);
  assert.ok(layout.controlsMaxHeight !== null && layout.controlsMaxHeight <= 170);
}

// 4. Mobile Landscape with keyboard open (very short visible height e.g. 180px)
{
  const layout = computeFindReplaceViewportLayout({
    width: 667,
    height: 180,
    offsetTop: 0,
    offsetLeft: 0,
    innerWidth: 667,
    innerHeight: 375,
  });
  assert.equal(layout.useVisualViewportBox, true);
  assert.equal(layout.keyboardLikelyOpen, true);
  assert.ok(layout.modalMaxHeight !== null && layout.modalMaxHeight <= 172);
  assert.ok(layout.controlsMaxHeight !== null && layout.controlsMaxHeight < layout.modalMaxHeight!);
}

console.log('FIND_REPLACE_VIEWPORT_ALL_TESTS_PASSED');
