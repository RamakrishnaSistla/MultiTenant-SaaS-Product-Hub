// Renders docs/technical-flow/diagrams/*.mmd to PNG (needs: npm i playwright mermaid). Run from docs/technical-flow.
const { chromium } = require('playwright');
const fs = require('fs'); const path = require('path');
(async () => {
  const b = await chromium.launch();
  const p = await b.newPage({ deviceScaleFactor: 2, viewport: { width: 1400, height: 1000 } });
  const lib = fs.readFileSync(require.resolve('mermaid/dist/mermaid.min.js'), 'utf8');
  for (const f of fs.readdirSync('diagrams').filter(x => x.endsWith('.mmd')).sort()) {
    const src = fs.readFileSync(path.join('diagrams', f), 'utf8');
    await p.setContent(`<html><body style="margin:0;background:#fff"><div id="d" class="mermaid"></div></body></html>`);
    await p.addScriptTag({ content: lib });
    await p.evaluate(async (s) => {
      mermaid.initialize({ startOnLoad: false, theme: 'default', securityLevel: 'loose', fontFamily: 'Segoe UI, Arial', sequence: { useMaxWidth: false, mirrorActors: false, wrap: true, width: 170, actorMargin: 40, messageMargin: 28, boxMargin: 6, noteMargin: 8 }, flowchart: { useMaxWidth: false } });
      const { svg } = await mermaid.render('g', s);
      document.getElementById('d').innerHTML = svg;
    }, src);
    const el = await p.$('#d svg');
    await el.screenshot({ path: path.join('diagrams', f.replace('.mmd', '.png')) });
    console.log('rendered', f);
  }
  await b.close();
})().catch(e => { console.error('FAIL', e.message); process.exit(1); });


