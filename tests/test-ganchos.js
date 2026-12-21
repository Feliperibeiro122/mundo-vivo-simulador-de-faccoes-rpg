// Testes do módulo de ganchos de sessão: node tests/test-ganchos.js
const fs = require('fs');
const os = require('os');
const nodePath = require('path');
const { chromium } = require('playwright');
const FILE = 'file://' + nodePath.resolve(__dirname, '..', 'mundo-vivo.html');
const TMP = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'mundo-vivo-ganchos-'));
const END = 'Com base nisso, sugira 3 cenas para a próxima sessão, cada uma com gancho, complicação e consequência se os jogadores ignorarem.';
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FALHA', m); } }

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write']);
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  const S = () => page.evaluate(() => MundoVivo.getState());
  const clip = () => page.evaluate(() => navigator.clipboard.readText());
  const filled = sg => ['hook', 'complication', 'consequence'].every(k => sg[k] && !/[{}]/.test(sg[k]));
  await page.goto(FILE);

  console.log('1. Backup antigo (sem ganchos)');
  const OLD = { version: 3, week: 1, factions: [{ id: 'f1', name: 'Guilda dos Ladrões', color: '#aa3344', objective: 'Dominar o porto', strength: 3, clockSize: 6, progress: 2 }],
    chronicle: [{ week: 1, rolled: true, date: '2026-12-01T00:00:00.000Z', note: '', entries: [{ id: 'e1', type: 'roll', factionId: 'f1', name: 'Guilda dos Ladrões', color: '#aa3344', roll: 6, bonus: 3, total: 9, result: 'avanca1', delta: 1, before: 1, after: 2, size: 6, text: 'A guilda compra um capitão.' }] }],
    npcs: [], maps: [], regions: [] };
  await page.evaluate(b => localStorage.setItem('mundoVivo.v1', JSON.stringify(b)), OLD);
  await page.reload();
  let s = await S();
  ok(s.factions.length === 1 && s.week === 1 && Array.isArray(s.hooks) && s.hooks.length === 0 && s.hookTemplates.length === 0, 'dados salvos antigos abrem com listas de ganchos vazias');
  await page.click('#btnReset');
  const oldFile = nodePath.join(TMP, 'antigo.json'); fs.writeFileSync(oldFile, JSON.stringify(OLD));
  await page.setInputFiles('#fileImport', oldFile);
  await page.waitForFunction(() => MundoVivo.getState().factions.length === 1); await page.evaluate(() => MundoVivo.lastJob());
  s = await S();
  ok(s.week === 1 && s.chronicle[0].entries[0].text === 'A guilda compra um capitão.' && s.hooks.length === 0, 'backup JSON antigo importado');

  console.log('2. Gerar ganchos numa semana sem NPCs nem regiões');
  await page.click('#tabs [data-tab=hooks]');
  ok(await page.isVisible('#colHooks') && !(await page.isVisible('#colFactions')), 'aba Ganchos aberta');
  await page.click('[data-act=hookgen]');
  let sug = await page.evaluate(() => MundoVivo.suggestions());
  ok(sug.length === 3, '3 sugestões geradas a partir de 1 acontecimento');
  ok(new Set(sug.map(x => x.tplKey)).size === 3, 'nenhum modelo repetido na mesma geração: ' + sug.map(x => x.tplKey).join(', '));
  ok(sug.every(filled), 'todas as lacunas preenchidas');
  ok(sug.every(x => x.npcId === '' && x.regionId === '' && x.factionId === 'f1' && x.kind === 'avanco'), 'sem NPC e sem região; facção e tipo corretos');
  ok(sug.every(x => x.event.includes('A guilda compra um capitão')), 'acontecimento copiado para o gancho');
  console.log('      ex.: ' + sug[0].hook);
  ok(await page.locator('#hookSuggestions .hook-card').count() === 3, '3 cartões de sugestão na tela');
  await page.click('[data-act=sugsave] >> nth=0');
  s = await S();
  ok(s.hooks.length === 1 && s.hooks[0].status === 'disponivel', 'guardado como disponível');
  await page.click('[data-act=hookedit]');
  ok(await page.locator('.modal [name=npcId]').count() === 0 && await page.locator('.modal [name=regionId]').count() === 0, 'sem NPCs/regiões, o formulário não mostra esses campos');
  await page.click('.modal [data-close]');
  await page.click('#briefCopyHooks');
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Resumo copiado!');
  let brief = await clip();
  ok(brief.includes('SEMANA 1') && brief.includes('Guilda dos Ladrões') && brief.includes('relógio 2/6') && brief.includes('GANCHOS DISPONÍVEIS') && brief.endsWith(END), 'resumo funciona só com facções e crônica');

  console.log('3. Gerar ganchos com NPCs (exemplo de Runeterra)');
  await page.click('#btnExample');
  await page.evaluate(() => MundoVivo.passWeek(() => 4)); // Noxus 8 (+1), Rosa 7, Caçadores 7, Zaun 6
  await page.evaluate(() => { const st = MundoVivo.getState(); st.factions[3].progress = 3; MundoVivo.setState(st); });
  await page.evaluate(() => MundoVivo.passWeek(() => 6)); // Zaun conclui (pergunta de conquista)
  if (await page.isVisible('.modal')) await page.click('.modal [data-close]');
  s = await S();
  // deixa NPCs presos e mortos: Bix Faísca já é preso; mata Varra e prende Ysolde
  await page.evaluate(() => { const st = MundoVivo.getState();
    st.npcs.find(n => n.name.startsWith('Comandante Varra')).status = 'morto';
    st.npcs.find(n => n.name.startsWith('Lady Ysolde')).status = 'preso';
    const w = st.chronicle.find(x => x.week === st.week);
    w.entries[0].npcIds = st.npcs.filter(n => n.name.startsWith('Comandante Varra') || n.name.startsWith('Tito')).map(n => n.id);
    MundoVivo.setState(st); });
  s = await S();
  const notFree = s.npcs.filter(n => n.status !== 'vivo').map(n => n.id);
  let bad = 0, unfilled = 0, repeated = 0, kinds = new Set(), withNpc = 0, withReg = 0, total = 0;
  for (let i = 0; i < 40; i++) {
    const g = await page.evaluate(n => MundoVivo.generateHooks(n), s.week);
    if (new Set(g.map(x => x.tplKey)).size !== 3) repeated++;
    g.forEach(x => { total++; if (notFree.includes(x.npcId)) bad++; if (!filled(x)) unfilled++; kinds.add(x.kind); if (x.npcId) withNpc++; if (x.regionId) withReg++; });
  }
  ok(bad === 0, 'em 120 sugestões, nenhum NPC morto, preso ou desaparecido (' + notFree.length + ' fora de ação)');
  ok(repeated === 0 && unfilled === 0, 'sem modelo repetido na mesma geração e sem lacunas vazias');
  ok(withNpc === total && withReg === total, `todas com NPC livre e região (${withNpc}/${total})`);
  ok(kinds.has('conclusao'), 'objetivo concluído vira gancho do tipo "concluído": ' + [...kinds].join(', '));
  const varra = s.npcs.find(n => n.name.startsWith('Comandante Varra'));
  const g2 = await page.evaluate(n => MundoVivo.generateHooks(n), s.week);
  ok(g2.every(x => !x.hook.includes(varra.name) && !x.complication.includes(varra.name)), 'NPC morto marcado no acontecimento não aparece como livre');
  // semana 1: escolher no seletor
  await page.selectOption('#hookWeek', String(s.week - 1));
  await page.click('[data-act=hookgen]');
  sug = await page.evaluate(() => MundoVivo.suggestions());
  ok(sug.every(x => x.week === s.week - 1 && x.event.startsWith('Semana ' + (s.week - 1))), 'gera a partir da semana escolhida no seletor');
  ok(new Set(sug.map(x => x.factionId)).size === 3, 'prefere facções diferentes nas 3 sugestões');

  console.log('4. Sortear outro, editar, descartar e guardar');
  const before = sug[1].tplKey;
  await page.click('#hookSuggestions [data-act=sugreroll] >> nth=1');
  sug = await page.evaluate(() => MundoVivo.suggestions());
  ok(sug[1].tplKey !== before && new Set(sug.map(x => x.tplKey)).size === 3, 'sortear outro troca o modelo sem repetir os demais');
  await page.click('#hookSuggestions [data-act=sugedit] >> nth=0');
  await page.fill('.modal [name=hook]', 'Gancho escrito por mim.');
  await page.click('.modal button[type=submit]');
  ok((await page.evaluate(() => MundoVivo.suggestions()))[0].hook === 'Gancho escrito por mim.', 'editar sugestão');
  await page.click('#hookSuggestions [data-act=sugdrop] >> nth=2');
  ok((await page.evaluate(() => MundoVivo.suggestions())).length === 2, 'descartar remove a sugestão');
  await page.click('#hookSuggestions [data-act=sugsave] >> nth=0');
  await page.click('#hookSuggestions [data-act=sugsave] >> nth=0');
  s = await S();
  ok(s.hooks.length === 2 && s.hooks.some(h => h.hook === 'Gancho escrito por mim.') && s.hooks.every(h => h.status === 'disponivel'), '2 ganchos guardados');

  console.log('5. Status e efeito no relógio');
  const hA = s.hooks[0], fA = s.factions.find(f => f.id === hA.factionId);
  await page.selectOption('[data-hook-status="' + hA.id + '"]', 'resolvido');
  await page.waitForSelector('.modal');
  const mtxt = await page.textContent('.modal');
  ok(mtxt.includes('−1 segmento') && mtxt.includes(fA.progress + '/' + fA.clockSize + ' → ' + Math.max(0, fA.progress - 1)), 'resolvido sugere −1 no relógio de ' + fA.name);
  ok((await S()).factions.find(f => f.id === fA.id).progress === fA.progress, 'nada muda antes de confirmar');
  await page.click('.modal button[type=submit]');
  s = await S();
  const fA2 = s.factions.find(f => f.id === fA.id);
  ok(fA2.progress === Math.max(0, fA.progress - 1) && s.hooks.find(h => h.id === hA.id).status === 'resolvido', 'ajuste aplicado e status salvo');
  const pend = s.chronicle.find(w => w.week === s.week + 1);
  ok(pend && pend.entries.some(e => e.type === 'gancho' && e.text.startsWith('Gancho resolvido pelos jogadores')), 'ajuste registrado na crônica');
  const hB = s.hooks[1], fB = s.factions.find(f => f.id === hB.factionId);
  await page.selectOption('[data-hook-status="' + hB.id + '"]', 'ignorado');
  await page.waitForSelector('.modal');
  ok((await page.textContent('.modal')).includes('+1 segmento'), 'ignorado sugere +1');
  await page.click('.modal [data-close]');
  s = await S();
  ok(s.factions.find(f => f.id === fB.id).progress === fB.progress && s.hooks.find(h => h.id === hB.id).status === 'ignorado', 'cancelar muda só o status, sem mexer no relógio');
  await page.selectOption('[data-hook-status="' + hB.id + '"]', 'usado');
  ok(!(await page.isVisible('.modal')) && (await S()).hooks.find(h => h.id === hB.id).status === 'usado', '"usado" não sugere ajuste');
  await page.selectOption('#hookFilter', 'resolvido');
  ok(await page.locator('#hookList .hook-card').count() === 1, 'filtro por status');
  await page.selectOption('#hookFilter', '');

  console.log('6. Modelos próprios');
  await page.click('[data-act=tplmanage]');
  const tm = await page.textContent('.modal');
  ok(['Avanço', 'Revés', 'Sem mudança', 'Objetivo concluído'].every(k => tm.includes(k + ' — 8 modelos prontos')), '8 modelos prontos para cada tipo');
  await page.click('.modal [data-tpl-new]');
  await page.selectOption('.modal [name=kind]', 'conclusao');
  await page.fill('.modal [name=hook]', 'MEU MODELO: {npc} foge de {regiao} levando um segredo de {faccao}.');
  await page.fill('.modal [name=complication]', 'MEU: {faccao} quer {npc} de volta.');
  await page.click('.modal button[type=submit]');
  await page.waitForSelector('.modal [data-tpl-edit]');
  ok((await S()).hookTemplates.length === 1, 'modelo criado');
  await page.click('.modal [data-tpl-edit]');
  await page.fill('.modal [name=consequence]', 'MEU: o segredo se espalha.');
  await page.click('.modal button[type=submit]');
  await page.waitForSelector('.modal [data-tpl-edit]');
  ok((await S()).hookTemplates[0].consequence === 'MEU: o segredo se espalha.', 'modelo editado');
  await page.click('.modal button[type=submit]');
  s = await S();
  let seen = false;
  for (let i = 0; i < 60 && !seen; i++) {
    const g = await page.evaluate(n => MundoVivo.generateHooks(n), s.week);
    const mine = g.find(x => x.tplKey.startsWith('u:'));
    if (mine) { seen = true; ok(mine.hook.startsWith('MEU MODELO:') && filled(mine) && mine.kind === 'conclusao', 'modelo próprio usado na geração: ' + mine.hook); }
  }
  if (!seen) ok(false, 'modelo próprio nunca apareceu');
  await page.click('[data-act=tplmanage]');
  await page.click('.modal [data-tpl-del]');
  await page.waitForTimeout(50);
  ok((await S()).hookTemplates.length === 0, 'modelo excluído');
  await page.click('.modal button[type=submit]');

  console.log('7. Copiar resumo da semana');
  await page.selectOption('#hookWeek', String(s.week));
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await page.click('#briefCopyHooks');
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Resumo copiado!');
  brief = await clip();
  s = await S();
  const zaun = s.factions.find(f => f.name.startsWith('Barões'));
  const tito = s.npcs.find(n => n.name === 'Tito Ferrolha');
  const avail = s.hooks.filter(h => h.status === 'disponivel');
  ok(brief.startsWith('MUNDO VIVO — RESUMO DA SEMANA ' + s.week), 'número da semana');
  ok(brief.includes('ACONTECIMENTOS') && brief.includes('Objetivo concluído'), 'acontecimentos');
  ok(brief.includes(zaun.name + ' (força 2') && brief.includes('objetivo "' + zaun.objective + '", relógio 4/4'), 'facções com objetivo e relógio');
  ok(brief.includes('NPCS ENVOLVIDOS') && brief.includes('Tito Ferrolha') && brief.includes('Segredo: ' + tito.secret), 'NPCs envolvidos com segredo');
  ok(brief.includes('REGIÕES ENVOLVIDAS') && brief.includes('Acampamento noxiano (controlada por Alto Comando Noxiano)'), 'regiões envolvidas');
  ok(avail.every(h => brief.includes(h.hook)) && !s.hooks.filter(h => h.status !== 'disponivel').some(h => brief.includes('- ' + h.hook)), 'só os ganchos disponíveis');
  ok(brief.trim().endsWith(END), 'termina com o pedido das 3 cenas');
  await page.click('#tabs [data-tab=factions]');
  await page.evaluate(() => navigator.clipboard.writeText(''));
  await page.click('#chronicle [data-act=briefcopy] >> nth=0');
  await page.waitForFunction(() => document.querySelector('#toast').textContent === 'Resumo copiado!');
  ok((await clip()).startsWith('MUNDO VIVO — RESUMO DA SEMANA'), 'botão "Copiar resumo da semana" na crônica');
  fs.writeFileSync(nodePath.join(TMP, 'resumo.txt'), brief);

  console.log('8. Cópia automática falhando');
  await page.evaluate(() => {
    navigator.clipboard.writeText = () => Promise.reject(new Error('bloqueado'));
    document.execCommand = () => false;
  });
  await page.click('#chronicle [data-act=briefcopy] >> nth=0');
  await page.waitForSelector('.modal textarea');
  const manual = await page.inputValue('.modal textarea');
  ok(manual.startsWith('MUNDO VIVO — RESUMO DA SEMANA') && manual.trim().endsWith(END), 'texto aparece numa caixa para copiar à mão');
  await page.click('.modal button[type=submit]');
  await page.reload();

  console.log('9. Exportar e importar com ganchos e modelos');
  await page.evaluate(() => { const st = MundoVivo.getState(); st.hookTemplates = [{ id: 't1', kind: 'reves', hook: 'Modelo {faccao}' }]; MundoVivo.setState(st); });
  const snap = JSON.stringify(await S());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
  const out = nodePath.join(TMP, 'com-ganchos.json'); await dl.saveAs(out);
  const exp = JSON.parse(fs.readFileSync(out, 'utf8'));
  ok(exp.hooks.length === 2 && exp.hookTemplates.length === 1, 'JSON exportado tem ganchos e modelos');
  await page.click('#btnReset'); await page.evaluate(() => MundoVivo.lastJob());
  await page.setInputFiles('#fileImport', out);
  await page.waitForFunction(() => MundoVivo.getState().hooks.length === 2); await page.evaluate(() => MundoVivo.lastJob());
  ok(JSON.stringify(await S()) === snap, 'estado idêntico depois de importar');
  const badFile = nodePath.join(TMP, 'gancho-vazio.json');
  fs.writeFileSync(badFile, JSON.stringify({ factions: [], hooks: [{ hook: '' }] }));
  await page.setInputFiles('#fileImport', badFile);
  await page.waitForFunction(() => document.querySelector('#toast').textContent.includes('recusada'));
  ok((await S()).hooks.length === 2, 'backup com gancho vazio recusado: ' + await page.textContent('#toast'));

  console.log('10. Excluir NPC e facção limpa as referências dos ganchos');
  s = await S();
  const hn = s.hooks.find(h => h.npcId);
  await page.evaluate(id => { const st = MundoVivo.getState(); st.npcs = st.npcs.filter(n => n.id !== id); MundoVivo.setState(st); }, hn.npcId);
  ok((await S()).hooks.find(h => h.id === hn.id).npcId === '', 'gancho perde só o NPC excluído');
  await page.evaluate(id => MundoVivo.deleteFaction(id), hn.factionId);
  ok((await S()).hooks.find(h => h.id === hn.id).factionId === '', 'gancho fica sem facção, mas continua guardado');

  console.log('11. Celular');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#tabs [data-tab=hooks]');
  const sw = await page.evaluate(() => { const out = []; document.querySelectorAll('body *').forEach(el => { const r = el.getBoundingClientRect(); if (r.right > 391 && r.width > 0 && !el.closest('#tabs')) out.push(el.tagName + '.' + el.className + ' ' + Math.round(r.right)); }); return [document.documentElement.scrollWidth, out.slice(0, 6)]; });
  ok(sw[0] <= 390, 'sem rolagem horizontal na página ' + JSON.stringify(sw));
  await page.click('[data-act=hookgen]');
  await page.screenshot({ path: nodePath.join(TMP, 'ganchos-celular.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: nodePath.join(TMP, 'ganchos-pc.png') });

  ok(errors.length === 0, 'nenhum erro de JavaScript ' + errors.join(' | '));
  console.log('\nCapturas e resumo em ' + TMP);
  console.log(`${pass} ok, ${fail} falhas`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
