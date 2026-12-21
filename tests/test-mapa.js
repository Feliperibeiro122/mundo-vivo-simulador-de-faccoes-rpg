// Testes do módulo de mapa e regiões: node tests/test-mapa.js
const fs = require('fs');
const os = require('os');
const nodePath = require('path');
const { chromium } = require('playwright');
const FILE = 'file://' + nodePath.resolve(__dirname, '..', 'mundo-vivo.html');
const TMP = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'mundo-vivo-mapa-'));
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FALHA', m); } }
const near = (a, b, tol = 2) => Math.abs(a - b) <= tol;

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  const S = () => page.evaluate(() => MundoVivo.getState());
  const job = () => page.evaluate(() => MundoVivo.lastJob());
  await page.goto(FILE);

  // Gera um PNG de 6000×3000 px (maior que o limite de 4096)
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas'); c.width = 6000; c.height = 3000;
    const g = c.getContext('2d');
    g.fillStyle = '#2b4a3a'; g.fillRect(0, 0, 6000, 3000);
    g.fillStyle = '#3e6b8a'; g.beginPath(); g.ellipse(3000, 1500, 2200, 1000, 0, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#d9ad52'; g.lineWidth = 12;
    for (let x = 0; x <= 6000; x += 500) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 3000); g.stroke(); }
    for (let y = 0; y <= 3000; y += 500) { g.beginPath(); g.moveTo(0, y); g.lineTo(6000, y); g.stroke(); }
    return c.toDataURL('image/png').split(',')[1];
  });
  const bigPng = nodePath.join(TMP, 'mapa-grande.png');
  fs.writeFileSync(bigPng, Buffer.from(b64, 'base64'));
  console.log(`   (imagem de teste: 6000×3000 px, ${(fs.statSync(bigPng).size / 1024).toFixed(0)} KB)`);

  console.log('1. Sem mapa: regiões em lista; região dos NPCs convertida');
  await page.click('#btnExample');
  await page.click('#tabs [data-tab=map]');
  let s = await S();
  ok((await page.textContent('#mapArea')).includes('Nenhum mapa enviado'), 'aviso de "nenhum mapa"');
  ok(await page.locator('.region-row').count() === 8, '8 regiões do exemplo na lista');
  ok(s.npcs.every(n => s.regions.some(r => r.id === n.regionId)), 'todos os NPCs do exemplo ligados a uma região');
  await page.click('.region-row >> text=Catacumbas da Cidade Imortal');
  ok((await page.textContent('.modal')).includes('Corvo') && (await page.textContent('.modal')).includes('Controlada por A Rosa Negra'), 'ficha da região mostra NPCs e controle');
  await page.click('.modal button[type=submit]');

  console.log('2. Backup antigo com região em texto livre');
  const v2 = { version: 2, week: 1, factions: [{ id: 'f1', name: 'Guilda', color: '#aa3344', strength: 3, clockSize: 6, progress: 2 }],
    chronicle: [], npcs: [{ id: 'n1', name: 'Oswin', factionId: 'f1', region: 'Porto Velho', role: 'Tesoureiro' },
      { id: 'n2', name: 'Mara', region: 'porto velho' }, { id: 'n3', name: 'Sem região' }] };
  const conv = await page.evaluate(t => MundoVivo.importText(t), JSON.stringify(v2));
  ok(conv.regions.length === 1 && conv.regions[0].name === 'Porto Velho', 'texto "Porto Velho" virou uma região (sem duplicar por maiúsculas)');
  ok(conv.npcs[0].regionId === conv.regions[0].id && conv.npcs[1].regionId === conv.regions[0].id && conv.npcs[2].regionId === '', 'NPCs ligados à região; NPC sem região continua sem');
  ok(conv.npcs[0].role === 'Tesoureiro' && conv.factions[0].progress === 2, 'demais dados preservados');

  console.log('3. Enviar imagem grande');
  await page.click('[data-act=mapnew]');
  await page.fill('.modal [name=mapname]', 'Runeterra');
  await page.setInputFiles('.modal input[name=file]', bigPng);
  await page.click('.modal button[type=submit]');
  await page.waitForFunction(() => MundoVivo.getState().maps.length === 1, null, { timeout: 30000 });
  await job();
  s = await S();
  ok(s.maps[0].w === 4096 && s.maps[0].h === 2048, 'reduzida para ' + s.maps[0].w + '×' + s.maps[0].h);
  ok((await page.textContent('#toast')).includes('reduzida de 6000×3000'), 'aviso: ' + await page.textContent('#toast'));
  await page.waitForFunction(() => { const i = document.querySelector('.map-stage img'); return i && i.complete && i.naturalWidth > 0; });
  ok(await page.evaluate(() => document.querySelector('.map-stage img').naturalWidth) === 4096, 'imagem exibida com 4096 px de largura');
  const stored = await page.evaluate(() => new Promise(res => {
    const rq = indexedDB.open('mundoVivo.imagens'); rq.onsuccess = () => {
      const g = rq.result.transaction('imagens').objectStore('imagens').getAll(); g.onsuccess = () => res(g.result.map(r => ({ type: r.type, bytes: r.data.byteLength, w: r.w })));
    };
  }));
  ok(stored.length === 1 && stored[0].w === 4096, 'imagem guardada no IndexedDB (' + stored[0].type + ', ' + (stored[0].bytes / 1024).toFixed(0) + ' KB)');
  ok(!(await page.evaluate(() => localStorage.getItem('mundoVivo.v1'))).includes('base64'), 'imagem não vai para o localStorage');

  console.log('4. Formato não suportado é recusado');
  const gif = nodePath.join(TMP, 'x.gif');
  fs.writeFileSync(gif, Buffer.from('R0lGODlhAQABAAAAACw=', 'base64'));
  await page.click('[data-act=mapnew]');
  await page.setInputFiles('.modal input[name=file]', gif);
  await page.click('.modal button[type=submit]');
  await job();
  ok((await page.textContent('#toast')).includes('Formato não suportado') && (await S()).maps.length === 1, 'GIF recusado');

  console.log('5. Adicionar marcador');
  const vpBox = await page.locator('.map-viewport').boundingBox();
  await page.click('#mapAdd');
  ok(await page.locator('.map-viewport.adding').count() === 1, 'modo marcador ligado');
  const cx = vpBox.x + vpBox.width / 2, cy = vpBox.y + vpBox.height / 2;
  await page.mouse.click(cx, cy);
  ok(await page.isVisible('.modal') && (await page.textContent('.modal h2')) === 'Nova região', 'clicar no mapa abre "Nova região"');
  await page.fill('.modal [name=name]', 'Ilha do Farol');
  await page.fill('.modal [name=description]', 'Uma ilha com um farol abandonado.');
  await page.click('.modal button[type=submit]');
  await page.click('#mapAdd');
  s = await S();
  let ilha = s.regions.find(r => r.name === 'Ilha do Farol');
  ok(ilha && near(ilha.x, 0.5, 0.01) && near(ilha.y, 0.5, 0.01) && ilha.factionId === '', `região criada em x=${ilha.x.toFixed(3)} y=${ilha.y.toFixed(3)}, sem controle`);
  const markerColor = await page.locator('.marker[data-region="' + ilha.id + '"]').evaluate(el => el.style.getPropertyValue('--c'));
  ok(markerColor === '#8a8f99', 'marcador cinza sem controle');

  // ponta do marcador deve coincidir com o ponto da imagem
  async function tipCheck(label) {
    const r = await page.evaluate(id => {
      const st = document.querySelector('.map-stage').getBoundingClientRect();
      const mk = document.querySelector('.marker[data-region="' + id + '"]').getBoundingClientRect();
      const reg = MundoVivo.getState().regions.find(x => x.id === id);
      return { ex: st.left + reg.x * st.width, ey: st.top + reg.y * st.height, tx: mk.left + mk.width / 2, ty: mk.bottom, h: mk.height };
    }, ilha.id);
    ok(near(r.ex, r.tx, 1.5) && near(r.ey, r.ty, 1.5) && r.h > 40 && r.h < 70, `${label}: ponta em (${r.tx.toFixed(1)}, ${r.ty.toFixed(1)}), esperado (${r.ex.toFixed(1)}, ${r.ey.toFixed(1)}), altura ${r.h.toFixed(0)}px`);
  }
  await tipCheck('zoom inicial');
  ok(near(cx, (await page.locator('.marker[data-region="' + ilha.id + '"]').boundingBox()).x + 0, 200), 'marcador visível perto do clique');

  console.log('6. Zoom e arrastar (mouse)');
  const v0 = await page.evaluate(() => MundoVivo.view());
  await page.mouse.move(cx - 200, cy - 100);
  await page.mouse.wheel(0, -600);
  const v1 = await page.evaluate(() => MundoVivo.view());
  ok(v1.s > v0.s * 2, `roda do mouse aproxima (${v0.s.toFixed(3)} → ${v1.s.toFixed(3)})`);
  await tipCheck('depois do zoom');
  await page.mouse.move(cx + 150, cy + 150);
  await page.mouse.down(); await page.mouse.move(cx + 50, cy + 80, { steps: 5 }); await page.mouse.up();
  const v2v = await page.evaluate(() => MundoVivo.view());
  ok(near(v2v.tx - v1.tx, -100, 1) && near(v2v.ty - v1.ty, -70, 1), 'arrastar move o mapa');
  ok((await S()).regions.length === 9, 'arrastar o mapa não cria região');
  await tipCheck('depois de arrastar');
  await page.click('[data-act=zoomin]');
  ok((await page.evaluate(() => MundoVivo.view())).s > v2v.s, 'botão ＋ aproxima');
  await page.click('[data-act=zoomfit]');
  ok(near((await page.evaluate(() => MundoVivo.view())).s, v0.s, 0.0001), 'botão ⤢ volta a ajustar');

  console.log('7. Zoom por toque (pinça)');
  const sBefore = (await page.evaluate(() => MundoVivo.view())).s;
  await page.evaluate(({ cx, cy }) => {
    const vp = document.querySelector('.map-viewport');
    const ev = (type, id, x, y) => vp.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, isPrimary: id === 11, button: 0 }));
    ev('pointerdown', 11, cx - 40, cy); ev('pointerdown', 12, cx + 40, cy);
    for (let i = 1; i <= 10; i++) { ev('pointermove', 11, cx - 40 - i * 12, cy); ev('pointermove', 12, cx + 40 + i * 12, cy); }
    ev('pointerup', 11, cx - 160, cy); ev('pointerup', 12, cx + 160, cy);
  }, { cx, cy });
  const sAfter = (await page.evaluate(() => MundoVivo.view())).s;
  ok(sAfter > sBefore * 2.5, `pinça aproxima (${sBefore.toFixed(3)} → ${sAfter.toFixed(3)})`);
  ok((await S()).regions.length === 9, 'pinça não cria região nem abre ficha');
  await tipCheck('depois da pinça');
  await page.click('[data-act=zoomfit]');

  console.log('8. Mover marcador');
  let mk = await page.locator('.marker[data-region="' + ilha.id + '"]').boundingBox();
  await page.mouse.move(mk.x + mk.width / 2, mk.y + mk.height - 10);
  await page.mouse.down(); await page.mouse.move(mk.x + mk.width / 2 + 120, mk.y + mk.height + 60, { steps: 8 }); await page.mouse.up();
  s = await S(); ilha = s.regions.find(r => r.name === 'Ilha do Farol');
  ok(ilha.x > 0.55 && ilha.y > 0.52 && !(await page.isVisible('.modal')), `marcador movido para x=${ilha.x.toFixed(3)} y=${ilha.y.toFixed(3)}, sem abrir a ficha`);
  await tipCheck('depois de mover');

  console.log('9. Clicar no marcador mostra descrição e NPCs');
  await page.evaluate(id => { const st = MundoVivo.getState(); st.npcs[0].regionId = id; MundoVivo.setState(st); }, ilha.id);
  mk = await page.locator('.marker[data-region="' + ilha.id + '"]').boundingBox();
  await page.mouse.click(mk.x + mk.width / 2, mk.y + mk.height - 12);
  const sheet = await page.textContent('.modal');
  ok(sheet.includes('farol abandonado') && sheet.includes('NPCs nesta região (1)') && sheet.includes(s.npcs[0].name), 'ficha da região com descrição e NPC');
  await page.click('.modal [data-ed]');
  await page.selectOption('.modal [name=factionId]', { label: 'A Rosa Negra' });
  await page.click('.modal button[type=submit]');
  s = await S();
  const rosa = s.factions.find(f => f.name === 'A Rosa Negra');
  ok(s.regions.find(r => r.id === ilha.id).factionId === rosa.id, 'controle alterado pela edição');
  ok(s.chronicle.some(w => w.entries.some(e => e.type === 'controle' && e.text.includes('A Rosa Negra toma o controle de Ilha do Farol'))), 'mudança de controle na crônica');
  ok(await page.locator('.marker[data-region="' + ilha.id + '"]').evaluate(el => el.style.getPropertyValue('--c')) === rosa.color, 'marcador ganha a cor da facção');

  console.log('10. Posição certa em outro tamanho de tela');
  await page.setViewportSize({ width: 760, height: 700 });
  await page.waitForTimeout(100);
  await tipCheck('janela 760×700');
  await page.setViewportSize({ width: 1280, height: 900 });

  console.log('11. Posicionar região da lista no mapa');
  await page.click('.region-row >> text=Elevadores de Zaun');
  await page.click('.modal [data-place]');
  ok((await page.textContent('.map-hint')).includes('Elevadores de Zaun'), 'aviso de posicionamento');
  await page.mouse.click(vpBox.x + vpBox.width * 0.3, vpBox.y + vpBox.height * 0.4);
  s = await S();
  ok(s.regions.find(r => r.name === 'Elevadores de Zaun').mapId === s.maps[0].id, 'região posicionada');

  console.log('12. Recarregar a página');
  const snap = JSON.stringify(await S());
  await page.reload();
  await page.click('#tabs [data-tab=map]');
  await page.waitForFunction(() => { const i = document.querySelector('.map-stage img'); return i && i.complete && i.naturalWidth === 4096; });
  ok(JSON.stringify(await S()) === snap, 'estado idêntico');
  ok(await page.locator('.marker').count() === 2, 'imagem e 2 marcadores de volta');
  await tipCheck('depois de recarregar');

  console.log('13. Desfazer semana desfaz a conquista');
  await page.evaluate(() => { const st = MundoVivo.getState(); st.factions.find(f => f.name.startsWith('Barões')).progress = 3; MundoVivo.setState(st); });
  await page.click('#tabs [data-tab=factions]');
  await page.evaluate(() => MundoVivo.passWeek(() => 6));
  await page.waitForSelector('.modal');
  ok((await page.textContent('.modal h2')).includes('Barões Químicos de Zaun concluiu'), 'pergunta se tomou região ao concluir');
  await page.check('.modal label:has-text("Elevadores de Zaun") input');
  await page.click('.modal button[type=submit]');
  s = await S();
  const baroes = s.factions.find(f => f.name.startsWith('Barões'));
  const elev = () => s.regions.find(r => r.name === 'Elevadores de Zaun');
  ok(elev().factionId === baroes.id, 'Elevadores agora dos Barões');
  const wk = s.chronicle.find(w => w.week === s.week);
  ok(wk.entries.some(e => e.type === 'controle' && e.text.includes('Barões Químicos de Zaun toma o controle de Elevadores de Zaun')), 'conquista registrada na semana ' + s.week);
  const weekBefore = s.week;
  await page.click('#btnUndo');
  s = await S();
  ok(s.week === weekBefore - 1 && elev().factionId === '' && s.factions.find(f => f.name.startsWith('Barões')).progress === 3, 'desfazer devolveu o controle, a semana e o relógio');
  ok(!s.chronicle.some(w => w.entries.some(e => e.text.includes('toma o controle de Elevadores'))), 'registro da conquista removido da crônica');
  ok(s.regions.find(r => r.name === 'Ilha do Farol').factionId === rosa.id, 'mudança de controle anterior à semana foi mantida');
  ok(!(await page.isVisible('.modal')), 'nenhuma pergunta pendente depois de desfazer');

  console.log('14. Exportar e importar com mapa');
  const before = JSON.stringify(await S());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
  const out = nodePath.join(TMP, 'backup-com-mapa.json');
  await dl.saveAs(out);
  const exported = JSON.parse(fs.readFileSync(out, 'utf8'));
  const imgKey = exported.maps[0].imageId;
  ok(exported.maps.length === 1 && exported.regions.length === 9 && /^data:image\/(webp|png);base64,/.test(exported.images[imgKey]), `JSON com mapa, 9 regiões e imagem (${(fs.statSync(out).size / 1024).toFixed(0)} KB)`);
  await page.click('#btnReset');
  await job();
  ok((await S()).maps.length === 0 && (await page.evaluate(() => new Promise(res => {
    const rq = indexedDB.open('mundoVivo.imagens'); rq.onsuccess = () => { const c = rq.result.transaction('imagens').objectStore('imagens').count(); c.onsuccess = () => res(c.result); };
  }))) === 0, '"Novo mundo" apagou mapas e imagens');
  await page.setInputFiles('#fileImport', out);
  await page.waitForFunction(() => MundoVivo.getState().maps.length === 1);
  await job();
  ok(JSON.stringify(await S()) === before, 'estado idêntico depois de importar');
  await page.click('#tabs [data-tab=map]');
  await page.waitForFunction(() => { const i = document.querySelector('.map-stage img'); return i && i.complete && i.naturalWidth === 4096; });
  ok(await page.locator('.marker').count() === 2, 'imagem e marcadores restaurados');
  await tipCheck('depois de importar');
  const noImg = JSON.parse(JSON.stringify(exported)); delete noImg.images;
  const noImgFile = nodePath.join(TMP, 'sem-imagem.json'); fs.writeFileSync(noImgFile, JSON.stringify(noImg));
  await page.setInputFiles('#fileImport', noImgFile);
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('sem imagem'));
  ok(true, 'backup sem imagem abre com aviso: ' + await page.textContent('#toast'));
  await page.setInputFiles('#fileImport', out);
  await page.waitForFunction(() => document.querySelector('#toast').textContent.startsWith('Mundo importado') && !document.querySelector('#toast').textContent.includes('sem imagem'));
  await job();

  console.log('15. Excluir facção deixa regiões sem controle');
  s = await S();
  const rosaRegions = s.regions.filter(r => r.factionId === rosa.id).map(r => r.name);
  let msg = '';
  page.removeAllListeners('dialog'); page.on('dialog', d => { msg = d.message(); d.accept(); });
  await page.click('#tabs [data-tab=factions]');
  await page.locator('.card', { hasText: 'A Rosa Negra' }).locator('[data-act=delete]').click();
  s = await S();
  ok(msg.includes('2 região(ões)') && msg.includes('sem controle'), 'confirmação avisa das regiões');
  ok(rosaRegions.every(n => s.regions.find(r => r.name === n).factionId === ''), 'regiões ' + rosaRegions.join(', ') + ' sem controle');
  ok(rosaRegions.every(n => s.chronicle.some(w => w.entries.some(e => e.type === 'controle' && e.text.startsWith(n + ' fica sem controle')))), 'mudanças registradas na crônica');

  console.log('16. Vários mapas: trocar imagem, renomear, excluir');
  await page.click('#tabs [data-tab=map]');
  const small = nodePath.join(TMP, 'pequeno.jpg');
  fs.writeFileSync(small, Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 800; c.height = 600; const g = c.getContext('2d'); g.fillStyle = '#553'; g.fillRect(0, 0, 800, 600); return c.toDataURL('image/jpeg').split(',')[1]; }), 'base64'));
  await page.click('[data-act=mapnew]');
  await page.fill('.modal [name=mapname]', 'Cidade');
  await page.setInputFiles('.modal input[name=file]', small);
  await page.click('.modal button[type=submit]');
  await page.waitForFunction(() => MundoVivo.getState().maps.length === 2); await job();
  s = await S();
  ok(s.maps[1].w === 800 && (await page.inputValue('#mapSelect')) === s.maps[1].id && await page.locator('.marker').count() === 0, 'segundo mapa (800×600, sem redução) selecionado');
  await page.selectOption('#mapSelect', s.maps[0].id);
  ok(await page.locator('.marker').count() === 2, 'trocar de mapa mostra os marcadores dele');
  const oldImg = s.maps[0].imageId;
  const [fc] = await Promise.all([page.waitForEvent('filechooser'), page.click('#mapImage')]);
  await fc.setFiles(small); await page.waitForFunction(id => MundoVivo.getState().maps[0].imageId !== id, oldImg); await job();
  s = await S();
  ok(s.maps[0].w === 800 && s.regions.filter(r => r.mapId === s.maps[0].id).length === 2, 'imagem trocada, marcadores mantidos');
  await page.click('#mapRename'); await page.fill('.modal [name=mapname]', 'Runeterra 2'); await page.click('.modal button[type=submit]');
  ok((await S()).maps[0].name === 'Runeterra 2', 'mapa renomeado');
  msg = '';
  await page.click('#mapDelete');
  s = await S();
  ok(msg.includes('Excluir o mapa "Runeterra 2"') && s.maps.length === 1 && s.regions.length === 9 && s.regions.every(r => r.mapId === '' || r.mapId === s.maps[0].id), 'mapa excluído com confirmação; regiões mantidas fora do mapa');

  console.log('17. Celular');
  await page.screenshot({ path: nodePath.join(TMP, 'mapa-desktop.png') });
  const m = await ctx.newPage(); // mesma sessão: mesmo localStorage e IndexedDB
  await m.setViewportSize({ width: 390, height: 844 });
  m.on('pageerror', e => errors.push(e.message));
  m.on('dialog', d => d.accept());
  await m.goto(FILE);
  await m.click('#tabs [data-tab=map]');
  await m.waitForFunction(() => { const i = document.querySelector('.map-stage img'); return i && i.complete && i.naturalWidth > 0; });
  ok(await m.evaluate(() => document.documentElement.scrollWidth) <= 390, 'sem rolagem horizontal no celular');
  await m.screenshot({ path: nodePath.join(TMP, 'mapa-mobile.png') });

  ok(errors.length === 0, 'nenhum erro de JavaScript ' + errors.join(' | '));
  console.log('\nCapturas em ' + TMP);
  console.log(`${pass} ok, ${fail} falhas`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
