import assert from 'node:assert/strict';
import {
  computeModalViewportLayout,
  ensureElementVisibleInsideModal,
  syncModalOverlayLayout,
} from '../src/services/modalKeyboardController';

// Minimal mock DOM environment for testing DOM style mutations & scroll containment
interface MockStyle {
  [key: string]: string;
}

class MockElement {
  tagName: string;
  style: MockStyle = {};
  scrollTop = 0;
  scrollHeight = 0;
  clientHeight = 0;
  parentElement: MockElement | null = null;
  firstElementChild: MockElement | null = null;
  private children: MockElement[] = [];
  private attrs: Record<string, string> = {};
  private rect: { top: number; bottom: number; left: number; width: number };
  private overflowY: string;

  constructor(
    tagName: string,
    opts?: {
      overflowY?: string;
      scrollHeight?: number;
      clientHeight?: number;
      rect?: { top: number; bottom: number; left?: number; width?: number };
      attrs?: Record<string, string>;
    }
  ) {
    this.tagName = tagName.toUpperCase();
    this.overflowY = opts?.overflowY ?? 'visible';
    this.scrollHeight = opts?.scrollHeight ?? 0;
    this.clientHeight = opts?.clientHeight ?? 0;
    this.rect = {
      top: opts?.rect?.top ?? 0,
      bottom: opts?.rect?.bottom ?? 0,
      left: opts?.rect?.left ?? 0,
      width: opts?.rect?.width ?? 300,
    };
    this.attrs = opts?.attrs ?? {};
  }

  append(child: MockElement): MockElement {
    child.parentElement = this;
    this.children.push(child);
    if (!this.firstElementChild) {
      this.firstElementChild = child;
    }
    return child;
  }

  getBoundingClientRect() {
    return {
      top: this.rect.top,
      bottom: this.rect.bottom,
      left: this.rect.left,
      right: this.rect.left + this.rect.width,
      width: this.rect.width,
      height: this.rect.bottom - this.rect.top,
    };
  }

  querySelectorAll(selector: string): MockElement[] {
    const results: MockElement[] = [];
    const visit = (node: MockElement) => {
      for (const ch of node.children) {
        if (selector === '[data-modal-controls="true"]' && ch.attrs['data-modal-controls'] === 'true') {
          results.push(ch);
        }
        visit(ch);
      }
    };
    visit(this);
    return results;
  }

  getOverflowY(): string {
    return this.overflowY;
  }
}

// Install minimal window + HTMLElement shim for pure unit test
(globalThis as Record<string, unknown>).HTMLElement = MockElement;
(globalThis as Record<string, unknown>).window = {
  getComputedStyle: (el: MockElement) => ({
    overflowY: el.getOverflowY(),
  }),
};

// 1. All mobile screen presets x Arabic/English virtual keyboards stay cleanly above keyboard
const mobileScreens = [
  { name: '320x568 SE1', w: 320, h: 568 },
  { name: '360x640 Android Small', w: 360, h: 640 },
  { name: '375x667 iPhone SE', w: 375, h: 667 },
  { name: '390x844 iPhone 14', w: 390, h: 844 },
  { name: '412x915 Android Large', w: 412, h: 915 },
];

for (const screen of mobileScreens) {
  for (const kb of [
    { label: 'English', height: 260 },
    { label: 'Arabic+Suggestions', height: 318 },
  ]) {
    const visibleHeight = screen.h - kb.height;
    const layout = computeModalViewportLayout({
      width: screen.w,
      height: visibleHeight,
      offsetTop: 0,
      offsetLeft: 0,
      innerWidth: screen.w,
      innerHeight: screen.h,
    });

    assert.equal(layout.useVisualViewportBox, true, `${screen.name} ${kb.label}`);
    assert.equal(layout.keyboardLikelyOpen, true, `${screen.name} ${kb.label}`);
    assert.ok(layout.modalMaxHeight !== null);
    assert.ok(
      layout.modalMaxHeight! <= visibleHeight - 8,
      `${screen.name} ${kb.label}: modalMaxHeight (${layout.modalMaxHeight}) exceeds visible viewport (${visibleHeight})`
    );
  }
}

// 2. syncModalOverlayLayout syncs overlay box, modal maxHeight, AND controls maxHeight
{
  const overlay = new MockElement('div');
  const card = overlay.append(new MockElement('div'));
  const header = card.append(new MockElement('div'));
  const controls = card.append(
    new MockElement('div', { attrs: { 'data-modal-controls': 'true' } })
  );
  const body = card.append(new MockElement('div'));
  assert.ok(header && body);

  const mobileArabicKbLayout = computeModalViewportLayout({
    width: 390,
    height: 510,
    offsetTop: 12,
    offsetLeft: 0,
    innerWidth: 390,
    innerHeight: 844,
  });

  syncModalOverlayLayout(
    overlay as unknown as HTMLElement,
    mobileArabicKbLayout
  );

  assert.equal(overlay.style.top, '12px');
  assert.equal(overlay.style.left, '0px');
  assert.equal(overlay.style.width, '390px');
  assert.equal(overlay.style.height, '510px');
  assert.equal(overlay.style.right, 'auto');
  assert.equal(overlay.style.bottom, 'auto');
  assert.equal(card.style.maxHeight, `${mobileArabicKbLayout.modalMaxHeight}px`);
  assert.equal(controls.style.maxHeight, `${mobileArabicKbLayout.controlsMaxHeight}px`);

  // Keyboard hides -> styles cleanly reset so CSS inset-0 + 90dvh takes over again
  const desktopRestoredLayout = computeModalViewportLayout({
    width: 390,
    height: 844,
    offsetTop: 0,
    offsetLeft: 0,
    innerWidth: 390,
    innerHeight: 844,
  });

  syncModalOverlayLayout(
    overlay as unknown as HTMLElement,
    desktopRestoredLayout
  );

  assert.equal(overlay.style.top, '');
  assert.equal(overlay.style.height, '');
  assert.equal(card.style.maxHeight, '');
  assert.equal(controls.style.maxHeight, '');
}

// 3. ensureElementVisibleInsideModal ONLY scrolls ancestor containers inside boundaryRoot (never outer page)
{
  const outerPage = new MockElement('div', {
    overflowY: 'auto',
    scrollHeight: 3000,
    clientHeight: 800,
    rect: { top: 0, bottom: 800 },
  });
  const modalOverlay = outerPage.append(
    new MockElement('div', {
      overflowY: 'hidden',
      rect: { top: 0, bottom: 500 },
    })
  );
  const modalCard = modalOverlay.append(
    new MockElement('div', { overflowY: 'hidden', rect: { top: 16, bottom: 484 } })
  );
  const modalBody = modalCard.append(
    new MockElement('div', {
      overflowY: 'auto',
      scrollHeight: 900,
      clientHeight: 320,
      rect: { top: 80, bottom: 400 },
    })
  );
  // Focused input partially below visible modalBody bottom (440 > 400 - 10 = 390)
  const phoneInput = modalBody.append(
    new MockElement('input', {
      rect: { top: 400, bottom: 440 },
    })
  );

  ensureElementVisibleInsideModal(
    phoneInput as unknown as HTMLElement,
    modalOverlay as unknown as HTMLElement
  );

  // Inner modal body scrolled down by 440 - 390 = 50px; outer page untouched!
  assert.equal(modalBody.scrollTop, 50);
  assert.equal(outerPage.scrollTop, 0);

  // Now simulate input above top of modalBody (top=60 < 80 + 10 = 90)
  modalBody.scrollTop = 100;
  const nameInput = modalBody.append(
    new MockElement('input', {
      rect: { top: 60, bottom: 100 },
    })
  );
  ensureElementVisibleInsideModal(
    nameInput as unknown as HTMLElement,
    modalOverlay as unknown as HTMLElement
  );
  assert.equal(modalBody.scrollTop, 70);
  assert.equal(outerPage.scrollTop, 0);
}

console.log('MODAL_KEYBOARD_CONTROLLER_ALL_TESTS_PASSED');
