// Captain details dialog (docs/captains.md#captain-details). Links marked data-captain-details
// open GET /account/captains/{id} in the page's <dialog>; without this script they open the same
// details as a page. One request per click, read-only: nothing here changes the default captain.

const dialog = document.getElementById('captain-dialog');
const body = dialog?.querySelector('[data-dialog-body]');

let opener = null;
let pending = null;

function message(text, href) {
  body.replaceChildren();
  const article = document.createElement('article');
  article.className = 'captain-detail';
  const heading = document.createElement('h2');
  heading.id = 'captain-detail-title';
  heading.tabIndex = -1;
  heading.textContent = 'Captain details';
  const notice = document.createElement('p');
  notice.className = 'notice error';
  notice.setAttribute('role', 'alert');
  notice.textContent = text;
  article.append(heading, notice);
  if (href) {
    const link = document.createElement('a');
    link.href = href;
    link.textContent = 'Open the details as a page';
    article.append(link);
  }
  body.append(article);
  return heading;
}

function loading(name) {
  body.replaceChildren();
  const p = document.createElement('p');
  p.className = 'captain-dialog-loading';
  p.setAttribute('role', 'status');
  p.textContent = name ? `Reading ${name}’s particulars…` : 'Reading the captain’s particulars…';
  body.append(p);
}

async function open(link) {
  pending?.abort();
  const controller = new AbortController();
  pending = controller;
  opener = link;
  // SVG chart anchors expose .href as an SVGAnimatedString.
  const href = link.getAttribute('href');
  const name = link.dataset.captainName || link.closest('[data-captain-id], li')?.querySelector('.captain-roll-name, h3 a')?.textContent?.trim();
  dialog.setAttribute('aria-labelledby', 'captain-dialog-label');
  body.setAttribute('aria-busy', 'true');
  loading(name);
  if (!dialog.open) dialog.showModal();
  dialog.querySelector('[data-dialog-close]').focus();

  let heading;
  try {
    const response = await fetch(href, {
      headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'text/html' },
      credentials: 'same-origin',
      signal: controller.signal,
    });
    if (pending !== controller || !dialog.open) return;
    const type = response.headers.get('Content-Type') || '';
    if (response.redirected || !type.startsWith('text/html')) {
      heading = message('Your session has ended. Sign in again to see this captain.', href);
    } else if (response.status === 404) {
      heading = message('This captain is not on your account.');
    } else if (!response.ok && response.status !== 429) {
      heading = message('The details could not be read. Try again in a moment.', href);
    } else {
      const html = await response.text();
      if (pending !== controller || !dialog.open) return;
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const article = doc.querySelector('article.captain-detail');
      if (!article) {
        heading = message('The details could not be read. Try again in a moment.', href);
      } else {
        body.replaceChildren(document.importNode(article, true));
        heading = body.querySelector('#captain-detail-title');
      }
    }
  } catch (error) {
    if (pending !== controller || !dialog.open || error.name === 'AbortError') return;
    heading = message('The details could not be read. Check your connection and try again.', href);
  }
  if (pending !== controller) return;
  pending = null;
  body.setAttribute('aria-busy', 'false');
  if (heading) {
    dialog.setAttribute('aria-labelledby', heading.id);
    heading.focus({ preventScroll: true });
  }
  body.scrollTop = 0;
}

if (dialog && body && typeof dialog.showModal === 'function') {
  document.addEventListener('click', (event) => {
    const link = event.target.closest?.('a[data-captain-details]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    open(link);
  });

  dialog.querySelector('[data-dialog-close]').addEventListener('click', () => dialog.close());

  // A click on the backdrop (outside the dialog box) closes it, like Escape.
  dialog.addEventListener('click', (event) => {
    if (event.target !== dialog) return;
    const box = dialog.getBoundingClientRect();
    const inside = event.clientX >= box.left && event.clientX <= box.right && event.clientY >= box.top && event.clientY <= box.bottom;
    if (!inside) dialog.close();
  });

  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    pending?.abort();
    pending = null;
    body.replaceChildren();
    if (opener?.isConnected) opener.focus();
    opener = null;
  });
}
