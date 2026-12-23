// The "Apply theme" buttons on admin/styles/. They talk to the small server started by admin.cmd
// (node scripts/admin.mjs) on this computer; opened any other way, the buttons stay off.
const status = document.getElementById('styleStatus');
const buttons = [...document.querySelectorAll('[data-apply]')];
const nameOf = (style) => buttons.find((b) => b.dataset.apply === style)?.dataset.name ?? style;

function show(style) {
  for (const b of buttons) {
    const on = b.dataset.apply === style;
    const card = b.closest('.style-card');
    card.classList.toggle('is-picked', on);
    card.querySelector('.tag')?.remove();
    if (on) card.querySelector('h2').insertAdjacentHTML('beforeend', '<span class="tag">Site style</span>');
    b.disabled = on;
    b.textContent = on ? 'In use' : 'Apply theme';
  }
}

async function call(options) {
  const res = await fetch('/api/style', options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `The admin server answered ${res.status}.`);
  return body;
}

async function apply(button) {
  const style = button.dataset.apply;
  for (const b of buttons) b.disabled = true;
  status.textContent = `Applying ${nameOf(style)}…`;
  try {
    await call({ method: 'POST', headers: { 'content-type': 'application/json', 'x-admin': '1' }, body: JSON.stringify({ style }) });
    show(style);
    status.innerHTML = `Applied: the Résumé page now uses <strong></strong>. <a href="../../resume/index.html">Look at it</a>, then publish with <code>node scripts/deploy.mjs</code>.`;
    status.querySelector('strong').textContent = nameOf(style);
  } catch (e) {
    status.textContent = `Not applied: ${e.message}`;
    try { show((await call()).style); } catch { for (const b of buttons) b.disabled = false; }
  }
}

for (const b of buttons) b.addEventListener('click', () => apply(b));

const howToStart = status.innerHTML;
try {
  status.textContent = 'Checking which style is in use…';
  const { style } = await call();
  show(style);
  status.textContent = style ? `In use now: ${nameOf(style)}.` : 'The Résumé page uses a style this page does not know.';
} catch {
  // Not opened through the admin server: put back the page's own text, which says how to start it.
  status.innerHTML = howToStart;
}
