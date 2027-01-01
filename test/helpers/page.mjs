// Runs the real src/main.js against a minimal stand-in for the browser, so a
// test can read the markup the page draws and drive it through the same
// delegated listeners the athlete's taps reach. Not a DOM: elements are plain
// objects, and #app's innerHTML is a string. Each openPage() imports a fresh
// copy of main.js; pass the same `storage` to reopen a workout the way a
// reload would.
//
// For press(), the controls inside #app are parsed back out of that string:
// enough to find one by id or data-* hook, focus it, and get it again after a
// re-render. The stub also models what Chromium does when #app is rebuilt
// while a control inside it has focus: the node goes, and scroll anchoring
// drops the page to the top (scrollY 0). A render that blurs first avoids it.

let runs = 0;

const b64url = s => Buffer.from(s, 'utf8').toString('base64')
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function element(id) {
  const listeners = {};
  return {
    id, innerHTML: '', textContent: '', value: '', hidden: false, dataset: {}, childNodes: [],
    classList: { toggle() {}, add() {}, remove() {} },
    listeners,
    addEventListener(type, fn) { (listeners[type] ||= []).push(fn); },
    querySelector: () => null,
    focus() {}, setAttribute() {}, click() {}
  };
}

const define = (name, value) =>
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });

const settle = () => new Promise(r => setTimeout(r, 0));

const unesc = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<')
  .replace(/&gt;/g, '>').replace(/&amp;/g, '&');

const camel = s => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

// "#id", "[attr]", '[attr="v"]' and compounds of them; anything else never matches.
function matches(n, sel) {
  const re = /#([\w-]+)|\[([\w-]+)(?:="([^"]*)")?\]/g;
  let m, used = 0;
  while ((m = re.exec(sel))) {
    if (m.index !== used) return false;
    used = re.lastIndex;
    if (m[1] != null ? n.attrs.id !== m[1]
      : m[3] != null ? n.attrs[m[2]] !== m[3] : !(m[2] in n.attrs)) return false;
  }
  return used > 0 && used === sel.length;
}

export async function openPage(wod, { storage = new Map() } = {}) {
  const els = new Map();
  const el = id => { if (!els.has(id)) els.set(id, element(id)); return els.get(id); };
  const matchMedia = () => ({ matches: false });

  const app = el('app');
  const body = element('body');
  const doc = {
    body, activeElement: body,
    getElementById: id => (id !== 'app' && parsed().find(n => n.id === id)) || el(id),
    addEventListener() {}, querySelectorAll: () => [],
    visibilityState: 'visible', createElement: () => element('a')
  };
  const win = {
    addEventListener() {}, matchMedia, scrollX: 0, scrollY: 0, innerHeight: 780, scrolls: [],
    scrollTo(x, y) { this.scrollX = x; this.scrollY = y; this.scrolls.push(['to', x, y]); },
    scrollBy(dx, dy) { this.scrollX += dx; this.scrollY += dy; this.scrolls.push(['by', dx, dy]); }
  };
  const focusCalls = [];
  let saves = 0, renders = 0;
  // Where each control sits on screen, as getBoundingClientRect reports it.
  // In view by default; a test can move things.
  let layout = () => ({ top: 300, bottom: 340 });

  let html = '', owner = 0, nodes = null;
  const contains = n => !!n && n.owner === owner;
  function node(tag, attrs) {
    const dataset = {};
    for (const [k, v] of Object.entries(attrs)) if (k.startsWith('data-')) dataset[camel(k.slice(5))] = v;
    const n = {
      tag, attrs, owner, dataset, id: attrs.id || '', type: attrs.type || '',
      hidden: 'hidden' in attrs, disabled: 'disabled' in attrs, checked: 'checked' in attrs,
      value: attrs.value ?? '', textContent: '', classList: { toggle() {}, add() {}, remove() {} },
      getAttribute: a => a in attrs ? attrs[a] : null,
      setAttribute(a, v) { attrs[a] = String(v); },
      closest: s => matches(n, s) ? n : null,
      // A detached node cannot take focus, as in a browser.
      focus(opts) { focusCalls.push({ node: n, opts }); if (contains(n)) doc.activeElement = n; },
      blur() { if (doc.activeElement === n) doc.activeElement = body; },
      getBoundingClientRect: () => layout(n)
    };
    return n;
  }
  function parsed() {
    if (nodes) return nodes;
    nodes = [];
    const tag = /<([a-zA-Z][\w-]*)((?:\s+[^\s=>]+(?:="[^"]*")?)*)\s*\/?>/g;
    let m;
    while ((m = tag.exec(html))) {
      const attrs = {};
      for (const a of m[2].matchAll(/([^\s=]+)(?:="([^"]*)")?/g)) attrs[a[1]] = a[2] == null ? '' : unesc(a[2]);
      nodes.push(node(m[1].toLowerCase(), attrs));
    }
    return nodes;
  }
  Object.defineProperty(app, 'innerHTML', {
    get: () => html,
    set(v) {
      if (contains(doc.activeElement)) { win.scrollY = 0; doc.activeElement = body; }
      html = String(v); owner++; nodes = null; renders++;
    }
  });
  app.contains = contains;
  app.querySelectorAll = s => parsed().filter(n => matches(n, s));
  app.querySelector = s => app.querySelectorAll(s)[0] || null;

  define('document', doc);
  define('window', win);
  define('matchMedia', matchMedia);
  define('localStorage', {
    getItem: k => storage.has(k) ? storage.get(k) : null,
    setItem: (k, v) => { saves++; storage.set(k, String(v)); },
    removeItem: k => storage.delete(k)
  });
  define('location', { hash: '#wj=' + b64url(JSON.stringify(wod)), search: '', origin: 'http://localhost', pathname: '/' });

  await import(`../../src/main.js?page=${++runs}`);
  await settle();

  const fire = (node, type, target) => (node.listeners[type] || []).forEach(fn => fn({ target, preventDefault() {} }));

  return {
    storage,
    html: () => app.innerHTML,
    window: win,
    focusCalls,
    saves: () => saves,
    /** How many times #app has been rebuilt. */
    renders: () => renders,
    active: () => doc.activeElement,
    contains,
    find: s => app.querySelector(s),
    findAll: s => app.querySelectorAll(s),
    setLayout(fn) { layout = fn; },
    /** A real tap on the control `selector` finds in #app: it takes focus,
     *  then the click (a button) or change (a checkbox or select) the page
     *  sees. `opts.checked` / `opts.value` set the control first. */
    press(selector, { checked, value } = {}) {
      const n = app.querySelector(selector);
      if (!n) throw new Error('nothing in #app matches ' + selector);
      doc.activeElement = n;
      if (checked !== undefined) n.checked = checked;
      if (value !== undefined) n.value = value;
      fire(app, n.tag === 'select' || n.type === 'checkbox' ? 'change' : 'click', n);
      return n;
    },
    /** A checkbox change, as the page's change delegate sees it. `extra` adds
     *  to the target. */
    tick(data, checked, extra = {}) {
      fire(app, 'change', { id: '', value: '', checked, dataset: data, classList: { toggle() {} }, ...extra });
    },
    /** A click, as the page's click delegate sees it. `id` is the target's id;
     *  `hooks` maps a data-* selector ("[data-sw]") to the dataset that
     *  element carries, so target.closest(selector) finds it. */
    click({ id = '', hooks = {} } = {}) {
      fire(app, 'click', { id, closest: s => hooks[s] ? { dataset: hooks[s] } : null });
    },
    /** Opens the submit sheet and returns the digest it shows. */
    digest() {
      fire(app, 'click', { id: 'log', closest: () => null });
      return el('digest').textContent;
    },
    /** The result JSON the Download button would save. */
    async result() {
      this.digest();
      let blob = null;
      const { createObjectURL, revokeObjectURL } = URL;
      URL.createObjectURL = b => { blob = b; return 'blob:test'; };
      URL.revokeObjectURL = () => {};
      try {
        await Promise.all((el('scrim').listeners.click || []).map(fn =>
          fn({ target: { id: '', closest: () => ({ dataset: { sink: 'download' } }) } })));
      } finally {
        URL.createObjectURL = createObjectURL;
        URL.revokeObjectURL = revokeObjectURL;
      }
      return JSON.parse(await blob.text());
    }
  };
}
