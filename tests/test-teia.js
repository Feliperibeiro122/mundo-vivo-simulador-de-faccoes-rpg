// Testes da aba Teia: node tests/test-teia.js
const fs = require('fs');
const os = require('os');
const nodePath = require('path');
const { chromium } = require('playwright');
const FILE = 'file://' + nodePath.resolve(__dirname, '..', 'mundo-vivo.html');
const TMP = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'mundo-vivo-teia-'));
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FALHA', m); } }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  const page = await ctx.newPage();
  // imagem por link: responde localmente, sem acessar a internet
  const tinyPng = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
  await ctx.route('https://imagens.teste/**', r => r.fulfill({ status: 200, contentType: 'image/png', body: tinyPng }));
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  const S = () => page.evaluate(() => MundoVivo.getState());
  const I = () => page.evaluate(() => MundoVivo.webInfo());
  const fin = () => page.evaluate(() => MundoVivo.webFinish());
  const nodeBy = async name => (await S()).web.nodes.find(n => n.name === name);
  // centro da forma do nó na tela
  const center = async id => page.evaluate(id => {
    const g = document.querySelector('#webSvg [data-node="' + id + '"]'); if (!g) return null;
    const sh = g.querySelector('[stroke-width="3"]').getBoundingClientRect();
    return { x: sh.left + sh.width / 2, y: sh.top + sh.height / 2 };
  }, id);
  // caixas desenhadas (forma + nome) que se sobrepõem
  const overlaps = () => page.evaluate(() => {
    const boxes = [...document.querySelectorAll('#webSvg .wnode')].map(g => {
      const a = g.querySelector('[stroke-width="3"]').getBoundingClientRect(), t = g.querySelector('text:last-of-type').getBoundingClientRect();
      return { id: g.dataset.node, l: Math.min(a.left, t.left), r: Math.max(a.right, t.right), t: Math.min(a.top, t.top), b: Math.max(a.bottom, t.bottom) };
    });
    const bad = [];
    for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
      const A = boxes[i], B = boxes[j];
      if (A.l < B.r - 1 && B.l < A.r - 1 && A.t < B.b - 1 && B.t < A.b - 1) bad.push(A.id + '/' + B.id);
    }
    return { n: boxes.length, bad };
  });
  // centraliza um nó pela busca e toca nele (como uma pessoa faria)
  const tap = async id => {
    const n = (await S()).web.nodes.find(x => x.id === id);
    await page.fill('#webSearch', n.name + (n.removed ? ' (removido)' : '')); await page.press('#webSearch', 'Enter');
    await page.locator('#webViewport').scrollIntoViewIfNeeded();
    const c = await center(id);
    await page.mouse.click(c.x, c.y);
  };
  const toastGone = () => page.waitForSelector('#toast.hidden', { state: 'attached', timeout: 6000 }).catch(() => {});
  await page.goto(FILE);

  console.log('1. Backup antigo (sem teia)');
  const OLD = { version: 4, week: 1, factions: [{ id: 'f1', name: 'Guilda', color: '#aa3344', strength: 3, clockSize: 6, progress: 2 }], chronicle: [],
    npcs: [{ id: 'n1', name: 'Oswin', factionId: 'f1', secret: 'Rouba a guilda' }], music: { tracks: [{ url: 'https://x.y/z', name: 'Tema' }] } };
  await page.evaluate(b => localStorage.setItem('mundoVivo.v1', JSON.stringify(b)), OLD);
  await page.reload();
  let s = await S();
  ok(s.week === 1 && s.music.tracks.length === 1 && s.web && s.web.nodes.length === 0 && s.web.links.length === 0, 'dados salvos antigos abrem com teia vazia');
  await page.click('#btnReset');
  const oldFile = nodePath.join(TMP, 'antigo.json'); fs.writeFileSync(oldFile, JSON.stringify(OLD));
  await page.setInputFiles('#fileImport', oldFile);
  await page.waitForFunction(() => MundoVivo.getState().factions.length === 1); await page.evaluate(() => MundoVivo.lastJob());
  ok((await S()).npcs[0].name === 'Oswin' && (await S()).web.nodes.length === 0, 'backup JSON antigo importado');

  console.log('2. Importar do Mundo Vivo');
  await page.click('#btnExample');
  await page.click('#tabs [data-tab=web]');
  ok(await page.isVisible('#colWeb') && !(await page.isVisible('#colFactions')), 'aba Teia aberta');
  await page.click('[data-act=webimport]'); await fin();
  s = await S();
  ok(s.web.nodes.length === 20 && s.web.nodes.every(n => n.refKind && n.refId), '20 nós importados (4 facções, 8 regiões, 8 NPCs), ligados por id');
  ok(s.web.nodes.filter(n => n.type === 'personagem').length === 8 && s.web.nodes.filter(n => n.type === 'faccao').length === 4 && s.web.nodes.filter(n => n.type === 'regiao').length === 8, 'tipos certos (personagem, facção, região)');
  const secrets = s.npcs.map(n => n.secret).filter(Boolean);
  ok(!s.web.nodes.some(n => secrets.some(sc => n.description.includes(sc) || n.notes.includes(sc))), 'nenhum segredo de NPC copiado para os nós');
  await page.click('[data-act=webimport]');
  ok((await S()).web.nodes.length === 20 && (await page.textContent('#toast')).includes('nada foi duplicado'), 'importar de novo não duplica');
  ok(await page.locator('#webSvg .wnode').count() === 20, '20 nós desenhados em SVG');
  let ov = await overlaps();
  ok(ov.bad.length === 0, 'teia livre: nenhum nó (com o nome) se sobrepõe a outro ' + JSON.stringify(ov.bad.slice(0, 3)));
  const shapes = await page.evaluate(() => { const o = {}; document.querySelectorAll('#webSvg .wnode').forEach(g => { const sh = g.querySelector('[stroke-width="3"]'); o[sh.tagName + ':' + sh.getAttribute('stroke')] = 1; }); return Object.keys(o).sort(); });
  ok(shapes.join() === ['circle:#6aa5e8', 'polygon:#d9ad52', 'rect:#5fbf77'].sort().join(), 'cada tipo com forma e cor próprias: ' + shapes.join(', '));

  console.log('3. Renomear no módulo original');
  const corvo = s.npcs.find(n => n.name === 'Corvo');
  await page.evaluate(id => { const st = MundoVivo.getState(); st.npcs.find(n => n.id === id).name = 'Corvo Sombrio'; MundoVivo.setState(st); }, corvo.id);
  await page.click('#tabs [data-tab=web]');
  ok((await S()).web.nodes.find(n => n.refId === corvo.id).name === 'Corvo Sombrio' && (await page.textContent('#webSvg')).includes('Corvo Sombrio'), 'renomear o NPC atualiza o nó');

  console.log('4. Nós manuais');
  await page.click('[data-act=webnode]');
  await page.click('.modal button[type=submit]');
  ok((await page.textContent('#toast')).includes('Dê um nome'), 'nome obrigatório');
  await page.fill('.modal [name=wname]', 'Adaga de Obsidiana');
  await page.selectOption('.modal [name=wtype]', 'objeto');
  await page.fill('.modal [name=wdesc]', 'Uma adaga negra vista no baile.');
  await page.fill('.modal [name=wnotes]', 'NOTA SECRETA: pertence ao Corvo.');
  const png = nodePath.join(TMP, 'adaga.png');
  fs.writeFileSync(png, Buffer.from(await page.evaluate(() => { const c = document.createElement('canvas'); c.width = 400; c.height = 300; const g = c.getContext('2d'); g.fillStyle = '#802'; g.fillRect(0, 0, 400, 300); return c.toDataURL('image/png').split(',')[1]; }), 'base64'));
  await page.setInputFiles('.modal [name=wfile]', png);
  await page.click('.modal button[type=submit]');
  await page.waitForFunction(() => MundoVivo.getState().web.nodes.some(n => n.name === 'Adaga de Obsidiana' && n.image));
  let adaga = await nodeBy('Adaga de Obsidiana');
  ok(adaga.type === 'objeto' && adaga.refKind === '' && /^data:image\/jpeg/.test(adaga.image) && adaga.notes.startsWith('NOTA SECRETA'), 'nó manual com tipo, descrição, imagem enviada (reduzida) e notas');
  ok(await page.locator('#webSvg [data-node="' + adaga.id + '"] image').count() === 1, 'imagem aparece no nó');
  await page.click('[data-act=webnode]');
  await page.fill('.modal [name=wname]', 'O Selo Partido'); await page.selectOption('.modal [name=wtype]', 'misterio');
  await page.click('.modal button[type=submit]');
  await page.click('[data-act=webnode]');
  await page.fill('.modal [name=wname]', 'Capitão Draven'); await page.selectOption('.modal [name=wtype]', 'personagem');
  await page.fill('.modal [name=wimg]', 'https://imagens.teste/capitao.png');
  await page.click('.modal button[type=submit]');
  await fin();
  const selo = await nodeBy('O Selo Partido'), capitao = await nodeBy('Capitão Draven');
  ok(selo.type === 'misterio' && capitao.image === 'https://imagens.teste/capitao.png', 'mistério e personagem com imagem por link');
  ov = await overlaps();
  ok(ov.n === 23 && ov.bad.length === 0, 'nós novos entram sem sobrepor');

  console.log('5. Criar fios: dois toques e arrastando');
  s = await S();
  const lady = s.web.nodes.find(n => n.name === 'Lady Ysolde Valtiere'), corvoN = s.web.nodes.find(n => n.refId === corvo.id);
  await page.click('[data-act=weblinkmode]');
  ok(await page.locator('#webLinkBtn.on').count() === 1 && (await page.textContent('#webHint')).includes('Modo ligar'), 'modo ligar');
  let p1, p2;
  await tap(lady.id);
  ok((await page.textContent('#webHint')).includes('destino'), 'primeiro toque escolhe a origem');
  await tap(corvoN.id);
  await page.waitForSelector('.modal [name=llabel]');
  await page.fill('.modal [name=llabel]', 'chantageia');
  await page.selectOption('.modal [name=ltype]', 'segredo');
  await page.selectOption('.modal [name=ldir]', 'seta');
  await page.click('.modal label:has(input[name=lvis][value=secreto])');
  await page.click('.modal button[type=submit]');
  s = await S();
  const lk1 = s.web.links.find(l => l.label === 'chantageia');
  ok(lk1 && lk1.from === lady.id && lk1.to === corvoN.id && lk1.type === 'segredo' && lk1.visibility === 'secreto' && lk1.direction === 'seta', 'fio por dois toques: rótulo, tipo, direção e secreto');
  await page.click('[data-act=webfit]');
  await page.locator('#webViewport').scrollIntoViewIfNeeded();
  await toastGone();
  p1 = await center(corvoN.id); p2 = await center(capitao.id);
  await page.mouse.move(p1.x, p1.y); await page.mouse.down(); await page.mouse.move((p1.x + p2.x) / 2, (p1.y + p2.y) / 2, { steps: 5 });
  ok(await page.locator('#webSvg line[stroke-dasharray="6 4"]').count() === 1, 'linha provisória enquanto arrasta');
  await page.mouse.move(p2.x, p2.y, { steps: 5 }); await page.mouse.up();
  await page.waitForSelector('.modal [name=llabel]');
  await page.fill('.modal [name=llabel]', 'deve favor a'); await page.selectOption('.modal [name=ltype]', 'divida');
  await page.click('.modal button[type=submit]');
  s = await S();
  const lk2 = s.web.links.find(l => l.label === 'deve favor a');
  ok(lk2 && lk2.from === corvoN.id && lk2.to === capitao.id && lk2.visibility === 'publico', 'fio criado arrastando de um nó a outro');
  // mais fios pelo formulário (dois toques)
  const mk = async (a, b, label, type, dir, vis) => {
    await tap(a); await tap(b);
    await page.waitForSelector('.modal [name=llabel]');
    await page.fill('.modal [name=llabel]', label); await page.selectOption('.modal [name=ltype]', type); await page.selectOption('.modal [name=ldir]', dir);
    if (vis === 'secreto') await page.click('.modal label:has(input[name=lvis][value=secreto])');
    await page.click('.modal button[type=submit]');
  };
  await mk(capitao.id, adaga.id, 'procura', 'rivalidade', 'sem', 'publico');
  await mk(lady.id, capitao.id, 'apaixonados', 'romance', 'mutua', 'publico');
  await mk(selo.id, adaga.id, 'esconde', 'segredo', 'seta', 'secreto');
  await page.click('[data-act=weblinkmode]');
  await fin();
  const styleOf = await page.evaluate(() => { const o = {}; MundoVivo.getState().web.links.forEach(l => { const p = document.querySelector('#webSvg [data-link="' + l.id + '"] path:last-child'); o[l.type] = { c: p.getAttribute('stroke'), d: p.getAttribute('stroke-dasharray') || '', ms: !!p.getAttribute('marker-start'), me: !!p.getAttribute('marker-end') }; }); return o; });
  ok(styleOf.segredo.c === '#b082e6' && styleOf.segredo.d === '2 6' && styleOf.divida.d === '9 6' && styleOf.romance.d === '', 'cada tipo de fio com cor e linha (pontilhada, tracejada, contínua)');
  ok(styleOf.rivalidade.ms === false && styleOf.rivalidade.me === false && styleOf.romance.ms && styleOf.romance.me && (styleOf.divida.ms !== styleOf.divida.me), 'sem seta, mútua (duas setas) e com seta');

  console.log('6. Sugerir fios');
  await page.click('[data-act=websuggest]');
  const nSug = await page.locator('.modal input[name^=sg]').count();
  ok(nSug === 21, '21 sugestões: NPC→facção (8), NPC→região (8), facção→região controlada (5)');
  await page.locator('.modal input[name=sg0]').uncheck();
  await page.click('.modal button[type=submit]');
  s = await S();
  ok(s.web.links.length === 5 + 20 && s.web.links.filter(l => l.label === 'membro de' || l.label === 'atua em' || l.label === 'controla').every(l => l.visibility === 'publico'), 'só as marcadas viram fios (20)');
  await page.click('[data-act=websuggest]');
  ok(await page.locator('.modal input[name^=sg]').count() === 1, 'sugerir de novo mostra só a que ficou de fora (sem duplicar)');
  await page.click('.modal button[type=submit]');
  await page.click('[data-act=websuggest]');
  ok((await page.textContent('#toast')).includes('Nenhuma ligação nova'), 'nada mais para sugerir');
  await fin();
  ov = await overlaps();
  ok(ov.bad.length === 0, 'depois dos fios, continua sem sobreposição');

  console.log('7. Arrastar e fixar posição');
  await page.fill('#webSearch', 'O Selo Partido'); await page.press('#webSearch', 'Enter');
  await page.locator('#webViewport').scrollIntoViewIfNeeded(); await toastGone();
  p1 = await center(selo.id);
  await page.mouse.move(p1.x, p1.y); await page.mouse.down(); await page.mouse.move(p1.x + 160, p1.y + 40, { steps: 8 }); await page.mouse.up();
  await fin();
  const seloA = await nodeBy('O Selo Partido');
  ok(seloA.pinned && seloA.x !== selo.x, 'nó arrastado fica fixado');
  ov = await overlaps();
  ok(ov.bad.length === 0, 'os outros se acomodam sem sobrepor');
  await page.reload(); await page.click('#tabs [data-tab=web]'); await fin();
  const seloB = await nodeBy('O Selo Partido');
  ok(seloB.pinned && seloB.x === seloA.x && seloB.y === seloA.y, 'posição fixada salva (sobrevive a recarregar)');

  console.log('8. Seleção destaca os fios');
  await tap(capitao.id);
  const op = await page.evaluate(id => [...document.querySelectorAll('#webSvg .wlink')].map(g => { const l = MundoVivo.getState().web.links.find(x => x.id === g.dataset.link); return { mine: l.from === id || l.to === id, op: +g.getAttribute('opacity') }; }), capitao.id);
  ok(op.filter(x => x.mine).every(x => x.op === 1) && op.filter(x => !x.mine).every(x => x.op < 0.2) && op.some(x => x.mine), 'fios do nó destacados e o resto escurecido');
  ok((await page.textContent('#webDetail')).includes('Capitão Draven') && (await page.locator('#webDetail .link-row').count()) === 3, 'painel mostra o nó e seus 3 fios');

  console.log('9. Modo teia');
  await page.click('[data-act=webmode]');
  await fin();
  let info = await I();
  s = await S();
  const adjOf = id => s.web.links.filter(l => l.from === id || l.to === id).map(l => l.from === id ? l.to : l.from);
  const dist = (p) => Math.hypot(p.x, p.y);
  ok(info.mode === 'teia' && info.center === capitao.id && dist(info.pos[capitao.id]) < 0.5, 'o nó escolhido vai ao centro');
  const ring1 = adjOf(capitao.id);
  ok(ring1.every(id => Math.abs(dist(info.pos[id]) - info.radii[1]) < 1), '1º anel: os ligados diretamente (' + ring1.length + ')');
  const ring2 = [...new Set(ring1.flatMap(adjOf))].filter(id => id !== capitao.id && !ring1.includes(id));
  ok(ring2.length > 0 && ring2.every(id => Math.abs(dist(info.pos[id]) - info.radii[2]) < 1), '2º anel: ligados aos do 1º (' + ring2.length + ')');
  ok(await page.locator('#webSvg circle[fill="none"]').count() >= info.radii.length - 1, 'anéis finos de fundo desenhados');
  ov = await overlaps();
  ok(ov.bad.length === 0, 'modo teia: sem sobreposição');
  // animação suave ao trazer outro nó ao centro
  const target = ring1[0];
  await page.locator('#webViewport').scrollIntoViewIfNeeded(); await toastGone();
  p1 = await center(target);
  await page.mouse.click(p1.x, p1.y);
  await page.waitForTimeout(120);
  const mid = await I();
  ok(dist(mid.pos[target]) > 1 && dist(mid.pos[target]) < info.radii[1] - 1, 'animação: no meio do caminho até o centro (' + Math.round(dist(mid.pos[target])) + ')');
  await page.waitForTimeout(700);
  info = await I();
  ok(info.center === target && dist(info.pos[target]) < 0.5, 'clicar em outro nó o traz ao centro');
  ov = await overlaps();
  ok(ov.bad.length === 0, 'novo centro também sem sobreposição');

  console.log('10. Zoom, arrastar e toque');
  const s0 = (await I()).s;
  const vb = await page.locator('#webViewport').boundingBox();
  await page.mouse.move(vb.x + 40, vb.y + 40); await page.mouse.wheel(0, -400);
  ok((await I()).s > s0 * 1.5, 'zoom com a roda do mouse');
  const t0 = await I();
  // ponto vazio do quadro (sem nó nem fio), dentro da janela
  const empty = await page.evaluate(() => { const r = document.getElementById('webViewport').getBoundingClientRect(); for (let y = r.top + 20; y < Math.min(r.bottom, innerHeight) - 20; y += 15) for (let x = r.left + 20; x < r.right - 70; x += 15) { const el = document.elementFromPoint(x, y); if (el && el.id === 'webSvg') return { x, y }; } return null; });
  await page.mouse.move(empty.x, empty.y); await page.mouse.down(); await page.mouse.move(empty.x + 100, empty.y - 30, { steps: 5 }); await page.mouse.up();
  const t1 = await I();
  ok(Math.abs(t1.tx - t0.tx - 100) < 2 && Math.abs(t1.ty - t0.ty + 30) < 2, 'arrastar o quadro');
  await page.click('[data-act=webfit]');
  const sb = (await I()).s;
  await page.evaluate(({ cx, cy }) => {
    const vp = document.getElementById('webViewport');
    const ev = (type, id, x, y) => vp.dispatchEvent(new PointerEvent(type, { pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, button: 0 }));
    ev('pointerdown', 21, cx - 30, cy); ev('pointerdown', 22, cx + 30, cy);
    for (let i = 1; i <= 8; i++) { ev('pointermove', 21, cx - 30 - i * 10, cy); ev('pointermove', 22, cx + 30 + i * 10, cy); }
    ev('pointerup', 21, cx - 110, cy); ev('pointerup', 22, cx + 110, cy);
  }, { cx: vb.x + 60, cy: vb.y + vb.height - 50 });
  ok((await I()).s > sb * 2, 'zoom com dois dedos');
  await page.click('[data-act=webmode]'); // volta à teia livre
  await page.click('[data-act=webfit]');

  console.log('11. Busca e filtros');
  await page.fill('#webSearch', 'adaga');
  await page.press('#webSearch', 'Enter');
  info = await I();
  const pc = await center(adaga.id);
  ok(info.selected === adaga.id && Math.abs(pc.x - (vb.x + vb.width / 2)) < 3 && Math.abs(pc.y - (vb.y + vb.height / 2)) < 3, 'busca seleciona e centraliza o nó');
  await page.click('[data-act=webfilternode][data-type=regiao]');
  info = await I();
  s = await S();
  ok(info.visibleNodes.length === 23 - 8 && !info.visibleNodes.some(id => s.web.nodes.find(n => n.id === id).type === 'regiao'), 'filtro por tipo de nó esconde as regiões');
  ok(!info.visibleLinks.some(id => { const l = s.web.links.find(x => x.id === id); return s.web.nodes.find(n => n.id === l.to).type === 'regiao' || s.web.nodes.find(n => n.id === l.from).type === 'regiao'; }), 'e os fios delas');
  await page.click('[data-act=webfilternode][data-type=regiao]');
  await page.click('[data-act=webfilterlink][data-type=segredo]');
  info = await I();
  ok(!info.visibleLinks.some(id => s.web.links.find(x => x.id === id).type === 'segredo') && info.visibleNodes.length === 23, 'filtro por tipo de fio');
  await page.click('[data-act=webfilterlink][data-type=segredo]');

  console.log('12. Caminho entre dois nós');
  const helka = s.web.nodes.find(n => n.name === 'Inquisidora Helka Pedraforte');
  await page.selectOption('#pathFrom', helka.id);
  await page.selectOption('#pathTo', capitao.id);
  await page.click('[data-act=webpath]');
  ok((await I()).path === null && (await page.textContent('#pathText')).includes('Não há caminho'), 'sem ligação entre eles: avisa que não há caminho');
  const tito = s.web.nodes.find(n => n.name === 'Tito Ferrolha');
  await page.selectOption('#pathFrom', tito.id);
  await page.click('[data-act=webpath]');
  info = await I();
  ok(info.path && info.path.nodes[0] === tito.id && info.path.nodes[info.path.nodes.length - 1] === capitao.id, 'caminho encontrado (Tito Ferrolha → Capitão Draven)');
  // confere que é o menor: BFS independente no teste
  const bfs = (a, b) => { const seen = { [a]: 0 }, q = [a]; while (q.length) { const c = q.shift(); for (const nb of adjOf(c)) if (seen[nb] == null) { seen[nb] = seen[c] + 1; q.push(nb); } } return seen[b]; };
  ok(info.path.links.length === bfs(tito.id, capitao.id), 'é o menor trajeto (' + info.path.links.length + ' passos)');
  const pt = await page.textContent('#pathText');
  ok(pt.includes('Tito Ferrolha') && pt.includes('Capitão Draven') && pt.includes('passo'), 'mostra o caminho em texto: ' + pt.slice(0, 120));
  const pop = await page.evaluate(() => [...document.querySelectorAll('#webSvg .wlink')].filter(g => +g.getAttribute('opacity') === 1).length);
  ok(pop === info.path.links.length, 'só os fios do caminho ficam destacados');
  await page.click('[data-act=webpathclear]');

  console.log('13. Fio secreto vira fio solto');
  await page.evaluate(() => MundoVivo.webFinish());
  await page.fill('#webSearch', 'Lady Ysolde'); await page.press('#webSearch', 'Enter');
  await page.click('[data-act=webzoomin]');
  await page.locator('#webViewport').scrollIntoViewIfNeeded(); await toastGone();
  // ponto do fio que está por cima de tudo (sem outro fio ou nó na frente)
  const lp = await page.evaluate(id => {
    const p = document.querySelector('#webSvg [data-link="' + id + '"] path'), len = p.getTotalLength(), m = p.getScreenCTM();
    for (let f = 0.5; f > 0.1; f -= 0.04) for (const g of [f, 1 - f]) {
      const pt = p.getPointAtLength(len * g), x = pt.x * m.a + m.e, y = pt.y * m.d + m.f;
      const el = document.elementFromPoint(x, y);
      if (el && el.closest('[data-link]') && el.closest('[data-link]').dataset.link === id) return { x, y };
    }
    return null;
  }, lk1.id);
  if (lp) await page.mouse.click(lp.x, lp.y);
  else await page.evaluate(id => { // fio curto todo coberto pelos nós: entrega o toque direto ao fio
    const p = document.querySelector('#webSvg [data-link="' + id + '"] path');
    ['pointerdown', 'pointerup'].forEach(t => p.dispatchEvent(new PointerEvent(t, { pointerId: 9, bubbles: true, button: 0, clientX: 0, clientY: 0 })));
  }, lk1.id);
  ok((await page.textContent('#webDetail')).includes('chantageia') && (await page.textContent('#webDetail')).includes('Secreto'), 'clicar no fio mostra o fio');
  await page.click('#webDetail [data-act=weblink2thread]');
  ok((await page.inputValue('.modal [name=title]')) === 'Lady Ysolde Valtiere chantageia Corvo Sombrio' && (await page.inputValue('.modal [name=npcId]')) !== '', 'formulário do fio solto preenchido');
  await page.click('.modal button[type=submit]');
  s = await S();
  ok(s.threads.some(t => t.title === 'Lady Ysolde Valtiere chantageia Corvo Sombrio') && s.web.links.find(l => l.id === lk1.id).threadId, 'fio solto criado e ligado ao fio da teia');

  console.log('14. Excluir o NPC original');
  await page.click('#tabs [data-tab=npcs]');
  await page.click('.npc-card >> text=Corvo Sombrio');
  await page.click('.modal [data-del]');
  s = await S();
  const orphan = s.web.nodes.find(n => n.id === corvoN.id);
  ok(!s.npcs.some(n => n.id === corvo.id) && orphan && orphan.refKind === '' && orphan.removed && orphan.name === 'Corvo Sombrio', 'nó continua como manual, marcado como removido');
  ok(s.web.links.filter(l => l.from === corvoN.id || l.to === corvoN.id).length >= 2, 'os fios dele continuam');
  await page.click('#tabs [data-tab=web]');
  ok((await page.textContent('#webSvg')).includes('Corvo Sombrio (removido)'), 'aparece "(removido)"');
  await page.click('[data-act=webimport]');
  ok((await S()).web.nodes.filter(n => n.name === 'Corvo Sombrio').length === 1, 'importar de novo não recria o NPC excluído');

  console.log('15. Ver na teia');
  await page.click('#tabs [data-tab=npcs]');
  await page.click('[data-act=npcnew] >> nth=0');
  await page.fill('.modal [name=name]', 'Mira');
  await page.click('.modal button[type=submit]');
  await page.click('.npc-card >> text=Mira');
  await page.click('.modal [data-webview]');
  s = await S();
  const mira = s.web.nodes.find(n => n.name === 'Mira');
  ok(await page.isVisible('#colWeb') && mira && mira.refKind === 'npc' && (await I()).selected === mira.id, '"Ver na teia" na ficha do NPC abre a teia com ele (e o cria, se faltava)');
  await page.click('#tabs [data-tab=npcs]');
  await page.click('.npc-card >> text=Mira');
  await page.click('.modal [data-webview]');
  ok((await S()).web.nodes.filter(n => n.name === 'Mira').length === 1, 'sem duplicar');
  await page.click('#tabs [data-tab=factions]');
  await page.locator('.card', { hasText: 'A Rosa Negra' }).locator('summary').click();
  await page.locator('.card', { hasText: 'A Rosa Negra' }).locator('[data-act=webview]').click();
  ok((await I()).selected === s.web.nodes.find(n => n.name === 'A Rosa Negra').id, '"Ver na teia" no card da facção');
  await page.click('#tabs [data-tab=map]');
  await page.click('.region-row >> text=Elevadores de Zaun');
  await page.click('.modal [data-webview]');
  ok((await I()).selected === s.web.nodes.find(n => n.name === 'Elevadores de Zaun').id, '"Ver na teia" na ficha da região');
  // caminho "como Mira se liga ao capitão?"
  await page.click('[data-act=weblinkmode]');
  await mk(mira.id, lady.id, 'irmã de', 'familia', 'mutua', 'publico');
  await page.click('[data-act=weblinkmode]');
  await page.selectOption('#pathFrom', mira.id); await page.selectOption('#pathTo', capitao.id);
  await page.click('[data-act=webpath]');
  ok((await page.textContent('#pathText')).includes('1 passo') === false && (await I()).path.nodes.join() === [mira.id, lady.id, capitao.id].join(), 'Mira → Lady Ysolde → Capitão (menor trajeto)');
  await page.click('[data-act=webpathclear]');

  console.log('16. Excluir nó e fio');
  await page.click('#tabs [data-tab=web]');
  await page.fill('#webSearch', 'O Selo Partido'); await page.press('#webSearch', 'Enter');
  let msg = '';
  page.removeAllListeners('dialog'); page.on('dialog', d => { msg = d.message(); d.accept(); });
  await page.click('#webDetail [data-act=webdelnode]');
  s = await S();
  ok(msg.includes('1 fio(s)') && !s.web.nodes.some(n => n.name === 'O Selo Partido') && !s.web.links.some(l => l.from === selo.id || l.to === selo.id), 'excluir nó pede confirmação e remove os fios dele');

  console.log('17. Modo jogadores');
  // nó só com fios secretos: Adaga tem "procura" (público), então criamos um
  await page.click('[data-act=webnode]');
  await page.fill('.modal [name=wname]', 'Cofre Oculto'); await page.selectOption('.modal [name=wtype]', 'objeto'); await page.click('.modal button[type=submit]');
  await page.click('[data-act=webnode]');
  await page.fill('.modal [name=wname]', 'Pedra Solta'); await page.selectOption('.modal [name=wtype]', 'objeto'); await page.click('.modal button[type=submit]');
  await fin();
  const cofre = await nodeBy('Cofre Oculto'), pedra = await nodeBy('Pedra Solta');
  await page.click('[data-act=weblinkmode]');
  await mk(cofre.id, adaga.id, 'guarda', 'segredo', 'seta', 'secreto');
  await page.click('[data-act=weblinkmode]');
  s = await S();
  const secretLinks = s.web.links.filter(l => l.visibility === 'secreto');
  await page.click('[data-act=webplayers]');
  info = await I();
  ok(info.players && !info.visibleLinks.some(id => secretLinks.some(l => l.id === id)), 'fios secretos escondidos');
  ok(!info.visibleNodes.includes(cofre.id) && info.visibleNodes.includes(pedra.id) && info.visibleNodes.includes(adaga.id), 'some o nó só com fios secretos; nó sem fios e nó com fio público ficam');
  ok(!(await page.isVisible('#webMasterTools')), 'controles do mestre escondidos');
  await page.fill('#webSearch', 'adaga'); await page.press('#webSearch', 'Enter');
  const side = await page.textContent('#webDetail');
  ok(side.includes('Uma adaga negra vista no baile.') && !side.includes('NOTA SECRETA') && !side.includes('Editar'), 'painel mostra só a descrição pública');
  const svgTxt = await page.textContent('#webSvg');
  ok(!svgTxt.includes('chantageia') && !svgTxt.includes('🔒') && !secrets.some(sc => svgTxt.includes(sc)), 'nada secreto no quadro');
  const [popup] = await Promise.all([page.waitForEvent('popup'), page.click('[data-act=webscreen]')]);
  await popup.waitForLoadState();
  const ph = await popup.content();
  ok(!ph.includes('chantageia') && !ph.includes('guarda') && !ph.includes('Cofre Oculto') && !ph.includes('NOTA SECRETA') && !ph.includes('🔒') && !secrets.some(sc => ph.includes(sc)), 'tela dos jogadores sem segredos');
  ok(await popup.locator('button, input, select').count() === 0 && ph.includes('Adaga de Obsidiana') && ph.includes('procura'), 'tela limpa, sem controles, com o que é público');
  await popup.setViewportSize({ width: 1280, height: 800 });
  await popup.screenshot({ path: nodePath.join(TMP, 'teia-jogadores.png') });
  await popup.close();
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('[data-act=webpng]')]);
  const pngOut = nodePath.join(TMP, 'teia-exportada.png'); await dl.saveAs(pngOut);
  const buf = fs.readFileSync(pngOut);
  const cw = await page.evaluate(() => document.getElementById('webViewport').clientWidth);
  ok(buf.slice(1, 4).toString() === 'PNG' && buf.readUInt32BE(16) === cw * 2 && dl.suggestedFilename() === 'teia-jogadores.png', 'PNG exportado da visão atual (' + buf.readUInt32BE(16) + '×' + buf.readUInt32BE(20) + ')');
  await page.click('[data-act=webplayers]');
  ok((await I()).visibleNodes.includes(cofre.id) && await page.isVisible('#webMasterTools'), 'desligar o modo jogadores volta tudo');

  console.log('18. Exportar e importar');
  // fixa um nó arrastando, para conferir que a posição fixada vai no backup
  await page.fill('#webSearch', 'Pedra Solta'); await page.press('#webSearch', 'Enter');
  await page.locator('#webViewport').scrollIntoViewIfNeeded(); await toastGone();
  const pp = await center(pedra.id);
  await page.mouse.move(pp.x, pp.y); await page.mouse.down(); await page.mouse.move(pp.x + 60, pp.y + 30, { steps: 6 }); await page.mouse.up();
  await fin();
  const snap = JSON.stringify(await S());
  const [dl2] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
  const out = nodePath.join(TMP, 'com-teia.json'); await dl2.saveAs(out);
  const exp = JSON.parse(fs.readFileSync(out, 'utf8'));
  ok(exp.web.nodes.length === (await S()).web.nodes.length && exp.web.links.length > 20 && exp.web.nodes.every(n => n.x != null) && exp.web.nodes.some(n => n.pinned), 'JSON com nós, fios e posições');
  await page.click('#btnReset'); await page.evaluate(() => MundoVivo.lastJob());
  await page.setInputFiles('#fileImport', out);
  await page.waitForFunction(() => MundoVivo.getState().web.nodes.length > 0); await page.evaluate(() => MundoVivo.lastJob());
  ok(JSON.stringify(await S()) === snap, 'estado idêntico depois de importar');
  await page.reload();
  ok(JSON.stringify(await S()) === snap, 'estado idêntico depois de recarregar');
  const dup = JSON.parse(snap); dup.web.nodes.push(Object.assign({}, dup.web.nodes.find(n => n.refKind), { id: 'dupe' })); dup.web.links.push({ id: 'ld', from: 'dupe', to: dup.web.nodes[1].id, label: 'x' });
  const fixed = await page.evaluate(t => MundoVivo.importText(t), JSON.stringify(dup));
  ok(fixed.web.nodes.length === dup.web.nodes.length - 1 && fixed.web.links.find(l => l.id === 'ld').from !== 'dupe', 'backup com nó importado repetido: fica um só e os fios são religados');
  const bad = nodePath.join(TMP, 'no-sem-nome.json'); fs.writeFileSync(bad, JSON.stringify({ factions: [], web: { nodes: [{ type: 'objeto' }] } }));
  await page.setInputFiles('#fileImport', bad);
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('recusada'));
  ok((await page.textContent('#toast')).includes('nó da teia sem nome'), 'backup com nó sem nome recusado');

  console.log('19. Celular');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#tabs [data-tab=web]');
  await page.click('[data-act=webfit]');
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'sem rolagem horizontal');
  await page.click('[data-act=weblinkmode]');
  s = await S();
  const a1 = s.web.nodes.find(n => n.name === 'Pedra Solta'), a2 = s.web.nodes.find(n => n.name === 'Cofre Oculto');
  await page.fill('#webSearch', 'Pedra Solta'); await page.press('#webSearch', 'Enter');
  await page.locator('#webViewport').scrollIntoViewIfNeeded();
  let q1 = await center(a1.id);
  await page.mouse.click(q1.x, q1.y);
  await page.fill('#webSearch', 'Cofre Oculto'); await page.press('#webSearch', 'Enter');
  await page.locator('#webViewport').scrollIntoViewIfNeeded();
  let q2 = await center(a2.id);
  await page.mouse.click(q2.x, q2.y);
  ok(await page.isVisible('.modal [name=llabel]'), 'no celular, dois toques criam o fio');
  await page.click('.modal [data-close]');
  await page.click('[data-act=weblinkmode]');
  await page.locator('#webViewport').screenshot({ path: nodePath.join(TMP, 'teia-celular.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.click('[data-act=webmode]'); await fin();
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: nodePath.join(TMP, 'teia-modo-teia.png') });

  ok(errors.length === 0, 'nenhum erro de JavaScript ' + errors.join(' | '));
  console.log('\nCapturas em ' + TMP);
  console.log(`${pass} ok, ${fail} falhas`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
