// Recorrido de punta a punta en un navegador real (Puppeteer) contra el servidor local. Requiere: npm i puppeteer-core @sparticuz/chromium
// Uso: arrancar el servidor en el puerto 3200 y ejecutar node e2e-navegador.js
const puppeteer = require('puppeteer-core'); const BASE = 'http://127.0.0.1:3200/';
(async () => {
  const chromium = (await import('@sparticuz/chromium')).default;
  const browser = await puppeteer.launch({ args: chromium.args, executablePath: await chromium.executablePath(), headless: 'shell' });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const page = await browser.newPage(); await page.setViewport({ width: 1440, height: 900 });
  page.on('dialog', d => d.accept());
  const errs = []; page.on('pageerror', e => errs.push(e.message)); page.on('console', m => { if (m.type() === 'error') errs.push('console: ' + m.text()); });
  const go = async (p) => { await page.goto(BASE + p, { waitUntil: 'networkidle0' }); await wait(500); };
  const submit = sel => page.$eval(sel, f => f.requestSubmit());
  const typeIn = async (sel, txt) => { await page.focus(sel); await page.keyboard.type(txt); };
  const log = (k, v) => console.log(k.padEnd(34), v);

  await go('Sign%20In.html?plain#signup');
  await typeIn('#signup-form input[name=username]', 'E2EUser'); await typeIn('#signup-form input[name=email]', 'e2e@example.com'); await typeIn('#signup-form input[name=password]', 'longenough1');
  await submit('#signup-form'); await wait(1500);
  log('signup -> page', page.url().replace(BASE, ''));
  log('header shows user', await page.$eval('.auth .user', e => e.textContent));

  // CREATE post
  await go('New%20Post.html?plain'); await typeIn('input[name=title]', 'E2E thread title'); await typeIn('textarea[name=body]', 'Body written by the browser test.');
  await submit('form[data-form=post]'); await wait(1500);
  const threadUrl = page.url(); log('create post -> page', threadUrl.replace(BASE, ''));
  // EDIT post
  const actions = await page.$$eval('#op .item-actions button', b => b.map(x => x.textContent)); log('post action buttons', actions.join(', '));
  await page.evaluate(() => [...document.querySelectorAll('#op .item-actions button')].find(b => b.textContent === 'Edit').click()); await wait(300);
  await page.$eval('#op textarea', t => { t.value = 'Edited body text from the test.'; }); await page.evaluate(() => [...document.querySelectorAll('#op button')].find(b => b.textContent === 'Save').click()); await wait(1000);
  log('after edit, body', await page.$eval('#op p:not(.form-msg)', p => p.textContent));
  // comment create / edit / delete
  await typeIn('#reply-text', 'First comment from test'); await submit('#reply-form'); await wait(1000);
  log('comments after add', await page.$$eval('#replies .reply', n => n.length));
  await page.evaluate(() => [...document.querySelectorAll('#replies .item-actions button')].find(b => b.textContent === 'Edit').click()); await wait(300);
  await page.$eval('#replies textarea', t => { t.value = 'Comment edited by test'; }); await page.evaluate(() => [...document.querySelectorAll('#replies button')].find(b => b.textContent === 'Save').click()); await wait(1000);
  log('comment text after edit', await page.$eval('#replies .reply p', p => p.textContent));
  await page.evaluate(() => [...document.querySelectorAll('#replies .item-actions button')].find(b => b.textContent === 'Delete').click()); await wait(1000);
  log('comments after delete', await page.$$eval('#replies .reply', n => n.length));
  // reload: persistence from the database
  await page.reload({ waitUntil: 'networkidle0' }); await wait(500);
  log('after reload, still signed in', await page.$eval('.auth .user', e => e.textContent));
  log('after reload, body persisted', await page.$eval('#op p:not(.form-msg)', p => p.textContent));
  // DELETE post
  await page.evaluate(() => [...document.querySelectorAll('#op .item-actions button')].find(b => b.textContent === 'Delete').click()); await wait(1500);
  log('delete post -> page', page.url().replace(BASE, ''));
  await go('Thread.html?post=' + threadUrl.split('=')[1]); log('deleted thread page title', await page.$eval('#t-title', e => e.textContent));

  // LISTINGS
  await go('Sell.html?plain'); log('sell form fields', (await page.$$eval('form[data-form=listing] [name]', n => n.map(x => x.name))).join(','));
  await typeIn('input[name=title]', 'Test Game Deluxe'); await typeIn('input[name=platform]', 'PlayStation 5'); await typeIn('input[name=price]', '29.5');
  await page.select('select[name=condition]', 'Like new'); await typeIn('textarea[name=description]', 'Listing created by the browser test.');
  await submit('form[data-form=listing]'); await wait(1500);
  const itemUrl = page.url(); log('create listing -> page', itemUrl.replace(BASE, ''));
  log('manage panel visible', await page.$$eval('.form h3', h => h.map(x => x.textContent).join(' | ')));
  await page.$eval('input[type=number]', i => { i.value = '24.99'; }); await page.$eval('input[type=checkbox]', c => { c.checked = true; });
  await submit('form.card.form'); await wait(1200); log('price after update', await page.$eval('#p-price', e => e.textContent));
  await go('Profile.html?plain'); log('profile listings row', await page.$eval('#pf-listings', e => e.innerText.replace(/\s+/g, ' ')));
  await go(itemUrl.replace(BASE, '')); await page.evaluate(() => [...document.querySelectorAll('button')].find(b => b.textContent === 'Delete listing').click()); await wait(1500);
  log('delete listing -> page', page.url().replace(BASE, ''));
  // sign out
  await go('Index.html?plain'); await page.evaluate(() => [...document.querySelectorAll('.auth button')].find(b => b.textContent === 'Sign out').click()); await wait(1200);
  log('after sign out header', await page.$eval('.auth', e => e.innerText.replace(/\s+/g, ' ')));
  log('static pages still load (Forums)', await page.goto(BASE + 'Forums.html').then(r => r.status()));
  console.log('errors:', errs.join(' | ') || 'none'); await browser.close();
})().catch(e => { console.error('FAILED', e.message); process.exit(1); });
