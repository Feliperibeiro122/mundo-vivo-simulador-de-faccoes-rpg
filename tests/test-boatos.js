// Testes do módulo de boatos: node tests/test-boatos.js
const fs = require('fs');
const os = require('os');
const nodePath = require('path');
const { chromium } = require('playwright');
const HTML = nodePath.resolve(__dirname, '..', 'mundo-vivo.html');
const FILE = 'file://' + HTML;
const TMP = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'mundo-vivo-boatos-'));
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FALHA', m); } }

// conta os modelos direto no código
const src = fs.readFileSync(HTML, 'utf8');
const block = src.slice(src.indexOf('var RUMOR_TEMPLATES = {') + 'var RUMOR_TEMPLATES = '.length, src.indexOf('var BRIEF_END'));
const TPL = new Function('return ' + block.trim().replace(/;\s*$/, ''))();

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  const S = () => page.evaluate(() => MundoVivo.getState());
  const filled = t => t && !/[{}]/.test(t);
  await page.goto(FILE);

  console.log('0. Modelos');
  const counts = [];
  for (const k of ['avanco', 'reves', 'conclusao']) for (const g of ['verdadeiro', 'exagerado', 'falso']) counts.push(TPL[k][g].length);
  ok(counts.every(c => c >= 8), '8 modelos para cada grau em avanço, revés e objetivo concluído (' + counts.join(',') + ')');
  ok(!/segredo|secret/i.test(JSON.stringify(TPL)), 'nenhum modelo usa segredo');

  console.log('1. Backup antigo (sem boatos) e mundo sem NPCs/regiões');
  const OLD = { version: 5, week: 1, factions: [{ id: 'f1', name: 'Guilda dos Ladrões', color: '#aa3344', objective: 'Dominar o porto', strength: 3, clockSize: 6, progress: 2, phrases: { avanco: ['A guilda compra um capitão.'] } }],
    chronicle: [{ week: 1, rolled: true, date: '2026-12-01T00:00:00.000Z', note: '', entries: [{ id: 'e1', type: 'roll', factionId: 'f1', name: 'Guilda dos Ladrões', color: '#aa3344', roll: 6, bonus: 3, total: 9, result: 'avanca1', delta: 1, before: 1, after: 2, size: 6, text: 'A guilda compra um capitão.' }] }],
    npcs: [], maps: [], regions: [], hooks: [], hookTemplates: [], threads: [], settings: { staleWeeks: 4 } };
  await page.evaluate(b => localStorage.setItem('mundoVivo.v1', JSON.stringify(b)), OLD);
  await page.reload();
  let s = await S();
  ok(s.week === 1 && s.rumors.length === 0 && JSON.stringify(s.factions[0].phraseRumors) === '{}' && !('phrase' in s.chronicle[0].entries[0]), 'dados salvos antigos abrem sem boatos');
  await page.click('#btnReset');
  const oldFile = nodePath.join(TMP, 'antigo.json'); fs.writeFileSync(oldFile, JSON.stringify(OLD));
  await page.setInputFiles('#fileImport', oldFile);
  await page.waitForFunction(() => MundoVivo.getState().factions.length === 1); await page.evaluate(() => MundoVivo.lastJob());
  ok((await S()).rumors.length === 0 && (await S()).chronicle[0].entries[0].text === 'A guilda compra um capitão.', 'backup JSON antigo importado');
  await page.click('#tabs [data-tab=rumors]');
  ok(await page.isVisible('#colRumors') && !(await page.isVisible('#colFactions')), 'aba Boatos aberta');
  await page.click('[data-act=rumorgen]');
  s = await S();
  ok(s.rumors.length === 3 && s.rumors.every(r => !r.approved && filled(r.text) && r.npcId === '' && r.regionId === ''), '3 boatos gerados sem NPCs nem regiões, todos pendentes');
  ok(new Set(s.rumors.map(r => r.tplKey)).size === 3, 'sem repetir modelo: ' + s.rumors.map(r => r.tplKey).join(', '));
  console.log('      ex.: ' + s.rumors[0].text + '  [' + s.rumors[0].grade + ']');

  console.log('2. Gerar com NPCs (exemplo de Runeterra)');
  await page.click('#btnExample');
  await page.evaluate(() => { const st = MundoVivo.getState(); st.factions[3].progress = 3; MundoVivo.setState(st); });
  await page.evaluate(() => MundoVivo.passWeek((() => { const r = [6, 1, 3, 6]; let i = 0; return () => r[i++ % 4]; })()));
  if (await page.isVisible('.modal')) await page.click('.modal [data-close]');
  s = await S();
  await page.evaluate(() => { const st = MundoVivo.getState(); st.npcs.find(n => n.name === 'Tito Ferrolha').status = 'morto'; MundoVivo.setState(st); });
  s = await S();
  const secrets = s.npcs.map(n => n.secret).filter(Boolean);
  const notFree = s.npcs.filter(n => n.status !== 'vivo').map(n => n.id);
  let leak = 0, bad = 0, unfilled = 0, repeated = 0, kinds = new Set(), grades = new Set(), total = 0;
  for (let i = 0; i < 30; i++) {
    const rs = (await page.evaluate(n => MundoVivo.generateRumors(n), s.week)).filter(r => r.week === s.week && !r.approved);
    if (new Set(rs.map(r => r.tplKey)).size !== rs.length) repeated++;
    rs.forEach(r => { total++; if (secrets.some(sc => r.text.includes(sc) || r.text.includes(sc.slice(0, 25)))) leak++; if (notFree.includes(r.npcId)) bad++; if (!filled(r.text)) unfilled++; kinds.add(r.kind); grades.add(r.grade); });
  }
  ok(leak === 0, `em ${total} boatos, nenhum trecho de segredo de NPC`);
  ok(bad === 0 && unfilled === 0 && repeated === 0, 'sem NPC morto ou preso, sem lacuna vazia, sem modelo repetido na mesma geração');
  ok(kinds.has('avanco') && kinds.has('reves') && kinds.has('conclusao'), 'avanço, revés e objetivo concluído viram boatos');
  ok(grades.size === 3, 'os três graus aparecem');
  ok((await S()).rumors.filter(r => r.week === s.week).length <= 6, 'gerar de novo substitui os pendentes da semana (não acumula)');

  console.log('3. Boatos próprios das frases');
  await page.click('#tabs [data-tab=factions]');
  const nox = s.factions.find(f => f.name === 'Alto Comando Noxiano');
  await page.locator('.card', { hasText: 'Alto Comando Noxiano' }).locator('summary').click();
  await page.locator('.card', { hasText: 'Alto Comando Noxiano' }).locator('[data-act=rumorphrases]').click();
  ok((await page.inputValue('.modal [data-fac]')) === nox.id && await page.locator('.modal .phr-block').count() === 6, 'formulário com as 6 frases de avanço e revés da facção');
  for (let i = 0; i < 3; i++) {
    await page.fill(`.modal [name=p${i}_verdadeiro]`, `MEU VERDADEIRO ${i}: {faccao} avança em {regiao}.`);
    await page.fill(`.modal [name=p${i}_falso]`, `MEU FALSO ${i}: {faccao} foi derrotado.`);
  }
  await page.click('.modal button[type=submit]');
  s = await S();
  const pr = s.factions.find(f => f.id === nox.id).phraseRumors;
  ok(Object.keys(pr).length === 3 && Object.values(pr).every(v => v.verdadeiro && v.falso && !v.exagerado), 'boatos das frases salvos (só os preenchidos)');
  await page.evaluate(() => MundoVivo.passWeek(() => 6));
  if (await page.isVisible('.modal')) await page.click('.modal [data-close]');
  s = await S();
  const noxEntry = s.chronicle.find(w => w.week === s.week).entries.find(e => e.factionId === nox.id && e.type === 'roll');
  ok(noxEntry.phrase && s.factions.find(f => f.id === nox.id).phrases.avanco.includes(noxEntry.phrase), 'a crônica lembra qual frase própria foi sorteada');
  const gen = (await page.evaluate(n => MundoVivo.generateRumors(n), s.week)).filter(r => r.week === s.week && r.entryId === noxEntry.id);
  ok(gen.length >= 1 && gen.every(r => r.source === 'faccao' && /^MEU (VERDADEIRO|FALSO) \d: Alto Comando Noxiano/.test(r.text) && filled(r.text)), 'o boato da frase substitui o modelo: ' + (gen[0] && gen[0].text));
  ok(gen.every(r => (r.text.startsWith('MEU VERDADEIRO') && r.grade === 'verdadeiro') || (r.text.startsWith('MEU FALSO') && r.grade === 'falso')), 'com o grau certo');

  console.log('4. Editar, mudar grau, sortear outro, aprovar, descartar');
  await page.click('#tabs [data-tab=rumors]');
  await page.selectOption('#rumorWeek', String(s.week));
  s = await S();
  let mine = s.rumors.filter(r => r.week === s.week);
  const model = mine.find(r => r.source === 'modelo');
  const card = id => '[data-rumor-card="' + id + '"]';
  await page.click(card(model.id) + ' [data-act=rumoredit]');
  await page.fill('.modal [name=text]', 'Dizem que o porto vai fechar amanhã.');
  await page.selectOption('.modal [name=grade]', 'exagerado');
  await page.click('.modal button[type=submit]');
  let r1 = (await S()).rumors.find(r => r.id === model.id);
  ok(r1.text === 'Dizem que o porto vai fechar amanhã.' && r1.grade === 'exagerado', 'texto e grau editados');
  await page.selectOption('[data-rumor-grade="' + model.id + '"]', 'falso');
  ok((await S()).rumors.find(r => r.id === model.id).grade === 'falso', 'grau mudado direto no card');
  const before = (await S()).rumors.find(r => r.id === model.id);
  await page.click(card(model.id) + ' [data-act=rumorreroll]');
  r1 = (await S()).rumors.find(r => r.id === model.id);
  ok(r1.text !== before.text && r1.tplKey !== before.tplKey && filled(r1.text), 'sortear outro troca o texto: ' + r1.text);
  const others = (await S()).rumors.filter(r => r.week === s.week && r.id !== r1.id).map(r => r.tplKey);
  ok(!others.includes(r1.tplKey), 'sem repetir modelo de outro boato da semana');
  mine = (await S()).rumors.filter(r => r.week === s.week);
  await page.click(card(mine[0].id) + ' [data-act=rumorapprove]');
  await page.click(card(mine[1].id) + ' [data-act=rumorapprove]');
  await page.click(card(mine[2].id) + ' [data-act=rumorapprove]');
  await page.click(card(mine[2].id) + ' [data-act=rumorapprove]');
  s = await S();
  ok(s.rumors.find(r => r.id === mine[0].id).approved && s.rumors.find(r => r.id === mine[1].id).approved && !s.rumors.find(r => r.id === mine[2].id).approved, 'aprovar e desaprovar');
  const n0 = s.rumors.length;
  await page.click(card(mine[2].id) + ' [data-act=rumordrop]');
  ok((await S()).rumors.length === n0 - 1, 'descartar remove o boato');
  await page.evaluate(n => MundoVivo.generateRumors(n), s.week);
  s = await S();
  ok(s.rumors.find(r => r.id === mine[0].id) && s.rumors.find(r => r.id === mine[1].id), 'gerar de novo mantém os aprovados');

  console.log('5. Colar boatos');
  await page.click('[data-act=rumorpaste]');
  await page.fill('.modal [name=lines]', [
    '[verdadeiro] A ponte velha caiu com a chuva.',
    '- [EXAGERADO] Um dragão foi visto sobre a Cidade Imortal.',
    '2) [falso]: O rei de Demacia abdicou.',
    '',
    'Um mercador jura que viu luzes na torre.',
    '• Os elevadores de Zaun vão parar por uma semana.'
  ].join('\n'));
  await page.click('.modal button[type=submit]');
  await page.waitForSelector('.modal .paste-row');
  ok(await page.locator('.modal .paste-row').count() === 2, 'pergunta o grau das 2 linhas sem marcação');
  await page.click('.modal button[type=submit]');
  ok((await page.textContent('#toast')).includes('Escolha o grau'), 'exige o grau de todas');
  await page.selectOption('.modal [data-all]', 'exagerado');
  await page.selectOption('.modal [name=g1]', 'falso');
  await page.click('.modal button[type=submit]');
  s = await S();
  const pasted = s.rumors.filter(r => r.source === 'colado');
  const byText = t => pasted.find(r => r.text === t);
  ok(pasted.length === 5 && pasted.every(r => !r.approved && r.week === s.week), '5 boatos colados, todos não aprovados');
  ok(byText('A ponte velha caiu com a chuva.').grade === 'verdadeiro' && byText('Um dragão foi visto sobre a Cidade Imortal.').grade === 'exagerado' &&
    byText('O rei de Demacia abdicou.').grade === 'falso', 'marcações lidas (maiúsculas, marcadores e numeração ignorados)');
  ok(byText('Um mercador jura que viu luzes na torre.').grade === 'exagerado' && byText('Os elevadores de Zaun vão parar por uma semana.').grade === 'falso', 'graus escolhidos para as linhas sem marcação');
  const parsed = await page.evaluate(() => MundoVivo.parseRumorLines('[falso]\n[verdadeiro]   Texto  \n\n   '));
  ok(parsed.length === 1 && parsed[0].text === 'Texto', 'linhas vazias e marcações sem texto são ignoradas');

  console.log('6. Copiar resumo da semana (pedido de boatos)');
  await page.click('[data-act=rumorbrief]');
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Resumo copiado!');
  const brief = await page.evaluate(() => navigator.clipboard.readText());
  ok(brief.startsWith('MUNDO VIVO — RESUMO DA SEMANA ' + s.week) && brief.includes('ACONTECIMENTOS') && brief.includes('FACÇÕES'), 'resumo da semana completo');
  ok(brief.includes('BOATOS JÁ EM CIRCULAÇÃO') && s.rumors.filter(r => r.approved).every(r => brief.includes('- ' + r.text)), 'lista os boatos aprovados para não repetir');
  ok(/começando cada linha com \[verdadeiro\], \[exagerado\] ou \[falso\]/.test(brief) && brief.trim().endsWith('nem citar o que está marcado como segredo acima.'), 'termina pedindo boatos no formato de colagem, sem segredos');
  fs.writeFileSync(nodePath.join(TMP, 'resumo-boatos.txt'), brief);
  await page.click('#tabs [data-tab=hooks]');
  await page.click('#briefCopyHooks');
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Resumo copiado!');
  ok((await page.evaluate(() => navigator.clipboard.readText())).trim().endsWith('consequência se os jogadores ignorarem.'), 'o resumo da aba Ganchos continua com o pedido de cenas');
  await page.click('#tabs [data-tab=rumors]');

  console.log('7. Tela dos jogadores');
  s = await S();
  const approved = s.rumors.filter(r => r.approved && r.week === s.week).map(r => r.text);
  const pending = s.rumors.filter(r => !r.approved).map(r => r.text);
  const [pop] = await Promise.all([page.waitForEvent('popup'), page.click('[data-act=rumorplayers]')]);
  await pop.waitForLoadState();
  const notes = await pop.locator('.note p').allTextContents();
  ok(notes.length === approved.length && approved.every(t => notes.includes(t)), 'mostra só os ' + approved.length + ' boatos aprovados');
  const body = await pop.textContent('body');
  const shown = pending.filter(t => body.includes(t) && !approved.includes(t));
  ok(shown.length === 0, 'nenhum boato pendente ' + JSON.stringify(shown));
  ok(new Set(s.rumors.filter(r => r.week === s.week && r.tplKey).map(r => r.tplKey)).size === s.rumors.filter(r => r.week === s.week && r.tplKey).length, 'nenhum modelo repetido na semana, nem com os aprovados');
  ok(!/Verdadeiro|Exagerado|Falso|Pendente|Aprovar|Descartar|Semana \d/.test(body) && !secrets.some(sc => body.includes(sc)), 'sem grau, origem, segredos ou controles do mestre');
  ok(await pop.locator('button').count() === 1 && (await pop.textContent('button')) === 'Copiar boatos', 'único botão: "Copiar boatos"');
  await pop.click('#copy');
  await pop.waitForFunction(() => document.getElementById('msg').textContent === 'Boatos copiados!');
  ok((await page.evaluate(() => navigator.clipboard.readText())) === approved.join('\n'), '"Copiar boatos" copia só os textos aprovados');
  await pop.setViewportSize({ width: 1280, height: 800 });
  await pop.screenshot({ path: nodePath.join(TMP, 'tela-jogadores.png') });
  await pop.close();

  console.log('8. Boato vira fio solto');
  const rr = s.rumors.find(r => r.approved && r.factionId);
  await page.click(card(rr.id) + ' [data-act=rumor2thread]');
  ok((await page.inputValue('.modal [name=title]')) === rr.text && (await page.inputValue('.modal [name=type]')) === 'pista', 'formulário do fio preenchido com o boato (tipo pista)');
  await page.click('.modal button[type=submit]');
  s = await S();
  const th = s.threads.find(t => t.title === rr.text);
  ok(th && th.factionId === rr.factionId && s.rumors.find(r => r.id === rr.id).threadId === th.id, 'fio criado e ligado ao boato');
  ok(await page.locator(card(rr.id) + ' [data-act=rumor2thread]', { hasText: 'Ver fio' }).count() === 1, 'boato passa a mostrar "Ver fio"');

  console.log('9. Exportar e importar');
  const snap = JSON.stringify(await S());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
  const out = nodePath.join(TMP, 'com-boatos.json'); await dl.saveAs(out);
  const exp = JSON.parse(fs.readFileSync(out, 'utf8'));
  ok(exp.rumors.length === s.rumors.length && Object.keys(exp.factions.find(f => f.id === nox.id).phraseRumors).length === 3, 'JSON tem os boatos e os boatos das frases');
  await page.click('#btnReset'); await page.evaluate(() => MundoVivo.lastJob());
  await page.setInputFiles('#fileImport', out);
  await page.waitForFunction(() => MundoVivo.getState().rumors.length > 0); await page.evaluate(() => MundoVivo.lastJob());
  ok(JSON.stringify(await S()) === snap, 'estado idêntico depois de importar');
  await page.reload();
  ok(JSON.stringify(await S()) === snap, 'estado idêntico depois de recarregar');
  const badf = nodePath.join(TMP, 'boato-vazio.json'); fs.writeFileSync(badf, JSON.stringify({ factions: [], rumors: [{ grade: 'falso' }] }));
  await page.setInputFiles('#fileImport', badf);
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('recusada'));
  ok((await page.textContent('#toast')).includes('boato sem texto'), 'backup com boato vazio recusado');

  console.log('10. Celular');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#tabs [data-tab=rumors]');
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'sem rolagem horizontal');
  await page.screenshot({ path: nodePath.join(TMP, 'boatos-celular.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: nodePath.join(TMP, 'boatos-pc.png') });

  ok(errors.length === 0, 'nenhum erro de JavaScript ' + errors.join(' | '));
  console.log('\nCapturas e resumo em ' + TMP);
  console.log(`${pass} ok, ${fail} falhas`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
