const $ = (s, r = document) => r.querySelector(s);
// Builds elements with text only, so nothing read from a page can run as code.
function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'style') el.style.cssText = v;
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}
async function op(name, args) {
  const r = await chrome.runtime.sendMessage({ type: 'op', op: name, args });
  if (!r?.ok) throw new Error(r?.error || 'That did not save. Try again.');
  return r.result;
}
// Shows the PIN box in `box` while BankGlance is locked, and answers once it's open.
async function gate(box) {
  const ask = async (type) => (await chrome.runtime.sendMessage({ type }))?.result;
  let g = await ask('gate');
  while (g.locked) {
    await new Promise((open) => {
      const pin = h('input', { type: 'password', inputmode: 'numeric', autocomplete: 'off', maxlength: '8', name: 'pin', autofocus: true }), said = h('p', { class: 'small bad', role: 'alert' });
      const form = h('form', { onsubmit: async (e) => { e.preventDefault(); const typed = pin.value; pin.value = ''; try { await op('unlock', { pin: typed }); open(); } catch (x) { said.textContent = x.message; pin.focus(); } } }, h('label', {}, 'Your PIN', pin), h('button', { class: 'primary' }, 'Unlock'));
      const forgot = () => (g.resetAt ? `The PIN comes off at ${new Date(g.resetAt).toLocaleString('en-GB', { weekday: 'long', hour: '2-digit', minute: '2-digit' })}. Your data stays.` : null);
      const reset = h('p', { class: 'muted small' }, forgot() || h('button', { class: 'link', type: 'button', onclick: async () => { await op('resetPin', {}); g = await ask('gate'); reset.textContent = forgot(); } }, 'Forgot it? Take it off in 24 hours'));
      box.replaceChildren(h('h2', {}, 'BankGlance is locked'), form, said, reset);
      pin.focus();
    });
    g = await ask('gate');
  }
  return g;
}
