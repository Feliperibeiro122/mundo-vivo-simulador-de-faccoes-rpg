// Testes do módulo de NPCs: node tests/test-npcs.js
const fs = require('fs');
const os = require('os');
const nodePath = require('path');
const { chromium } = require('playwright');
const FILE = 'file://' + nodePath.resolve(__dirname, '..', 'mundo-vivo.html');
const TMP = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'mundo-vivo-npcs-'));
let pass = 0, fail = 0;
function ok(c, m) { if (c) { pass++; console.log('  ok  ', m); } else { fail++; console.log('  FALHA', m); } }

// Backup no formato antigo (versão 1, sem NPCs e sem npcIds nas entradas)
const OLD_BACKUP = {
  version: 1, week: 2,
  factions: [{ id: 'f1', name: 'Guilda Antiga', color: '#aa3344', description: '', objective: 'Dominar o porto', strength: 3, clockSize: 6, progress: 3, status: 'ativa', pendingCompletion: false, completed: [], phrases: { avanco: ['Avança.'], empate: [], reves: [] } }],
  chronicle: [{ week: 2, date: '2026-12-01T00:00:00.000Z', rolled: true, note: 'nota antiga', entries: [{ id: 'e1', type: 'roll', factionId: 'f1', name: 'Guilda Antiga', color: '#aa3344', roll: 4, bonus: 3, total: 7, result: 'nada', delta: 0, before: 3, after: 3, size: 6, text: 'Texto antigo' }] }],
  undo: null
};

(async () => {
  const browser = await chromium.launch();
  const errors = [];
  const page = await browser.newPage({ acceptDownloads: true });
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());

  console.log('1. Dados antigos no localStorage abrem normalmente');
  await page.goto(FILE);
  await page.evaluate(b => localStorage.setItem('mundoVivo.v1', JSON.stringify(b)), OLD_BACKUP);
  await page.reload();
  let s = await page.evaluate(() => MundoVivo.getState());
  ok(s.factions.length === 1 && s.week === 2 && s.factions[0].progress === 3, 'facção e semana antigas preservadas');
  ok(Array.isArray(s.npcs) && s.npcs.length === 0, 'lista de NPCs criada vazia');
  ok(s.chronicle[0].entries[0].text === 'Texto antigo' && s.chronicle[0].note === 'nota antiga', 'crônica antiga preservada');
  ok(await page.locator('.card').count() === 1, 'cartão da facção antiga na tela');

  console.log('2. Importar backup JSON antigo pela interface');
  await page.click('#btnReset');
  const oldFile = nodePath.join(TMP, 'backup-antigo.json');
  fs.writeFileSync(oldFile, JSON.stringify(OLD_BACKUP));
  await page.setInputFiles('#fileImport', oldFile);
  await page.waitForFunction(() => MundoVivo.getState().factions.length === 1);
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.week === 2 && s.npcs.length === 0 && s.chronicle[0].entries[0].npcIds.length === 0, 'backup antigo importado sem NPCs');
  ok((await page.textContent('#toast')).includes('importado'), 'mensagem: ' + await page.textContent('#toast'));

  console.log('3. Criar NPC pela aba NPCs');
  await page.click('#tabs [data-tab=npcs]');
  ok(await page.isVisible('#npcList') && !(await page.isVisible('#factionList')), 'aba NPCs mostra só os NPCs');
  await page.click('#colNpcs [data-act=npcnew] >> nth=0');
  await page.fill('.modal [name=name]', 'Mestre Oswin');
  await page.selectOption('.modal [name=factionId]', 'f1');
  await page.fill('.modal [name=role]', 'Tesoureiro');
  await page.fill('.modal [name=region]', 'Porto Velho');
  await page.selectOption('.modal [name=attitude]', 'desconfiado');
  await page.selectOption('.modal [name=status]', 'desaparecido');
  await page.fill('.modal [name=wants]', 'Fugir com o cofre');
  await page.fill('.modal [name=speech]', 'Fala em sussurros');
  await page.fill('.modal [name=secret]', 'Roubou a guilda');
  await page.fill('.modal [name=notes]', 'Visto pela última vez no cais');
  await page.click('.modal button[type=submit]');
  s = await page.evaluate(() => MundoVivo.getState());
  const oswin = s.npcs[0];
  ok(s.npcs.length === 1 && oswin.factionId === 'f1' && oswin.attitude === 'desconfiado' && oswin.status === 'desaparecido' && oswin.secret === 'Roubou a guilda' && oswin.notes.includes('cais'), 'todos os campos salvos');
  ok(await page.locator('.npc-card').count() === 1, 'cartão do NPC na lista');
  ok(!(await page.textContent('#npcList')).includes('Roubou'), 'segredo não aparece na lista');
  await page.click('.modal button[type=submit]').catch(() => {});

  console.log('4. Validação: NPC sem nome é recusado');
  await page.click('#colNpcs [data-act=npcnew] >> nth=0');
  await page.click('.modal button[type=submit]');
  ok(await page.isVisible('.modal') && (await page.textContent('#toast')).includes('nome'), 'modal continua aberto e pede o nome');
  await page.click('.modal [data-close]');

  console.log('5. Ficha: segredo oculto por padrão e botão de revelar');
  await page.click('.npc-card');
  ok((await page.textContent('.modal')).includes('Segredo oculto') && !(await page.textContent('.modal')).includes('Roubou a guilda'), 'segredo oculto');
  await page.click('.modal [data-act=npcsecret]');
  ok((await page.textContent('.modal')).includes('Roubou a guilda'), 'segredo revelado');
  await page.click('.modal [data-act=npcsecret]');
  ok(!(await page.textContent('.modal')).includes('Roubou a guilda'), 'segredo ocultado de novo');
  await page.click('.modal [data-ed]');
  await page.fill('.modal [name=role]', 'Ex-tesoureiro');
  await page.click('.modal button[type=submit]');
  ok((await page.evaluate(() => MundoVivo.getState())).npcs[0].role === 'Ex-tesoureiro', 'editar pela ficha');

  console.log('6. NPC rápido');
  await page.click('#colNpcs .npc-tools [data-act=npcquick]');
  const q1 = await page.inputValue('.modal [name=name]');
  const sp = await page.inputValue('.modal [name=speech]');
  const wa = await page.inputValue('.modal [name=wants]');
  ok(q1.includes(' ') && sp.length > 5 && wa.length > 5, 'gerou nome, jeito de falar e objetivo: ' + q1);
  await page.fill('.modal [name=name]', 'Rápido Editado');
  await page.click('.modal button[type=submit]');
  s = await page.evaluate(() => MundoVivo.getState());
  const quick = s.npcs.find(n => n.name === 'Rápido Editado');
  ok(quick && quick.speech === sp && quick.wants === wa && quick.factionId === '', 'campos editáveis antes de salvar');

  console.log('7. Busca e filtros');
  await page.fill('#npcSearch', 'osw');
  ok(await page.locator('.npc-card').count() === 1, 'busca por nome');
  await page.fill('#npcSearch', '');
  await page.selectOption('#npcFilterFaction', '__none');
  ok((await page.locator('.npc-card').allTextContents()).join().includes('Rápido Editado') && await page.locator('.npc-card').count() === 1, 'filtro "sem facção"');
  await page.selectOption('#npcFilterFaction', '');
  await page.selectOption('#npcFilterAttitude', 'desconfiado');
  ok(await page.locator('.npc-card').count() === 1, 'filtro por atitude');
  await page.selectOption('#npcFilterAttitude', '');
  await page.selectOption('#npcFilterStatus', 'morto');
  ok((await page.textContent('#npcList')).includes('Nenhum NPC encontrado'), 'filtro por status sem resultado');
  await page.selectOption('#npcFilterStatus', '');

  console.log('8. Card da facção mostra NPCs; clicar abre a ficha');
  await page.click('#tabs [data-tab=factions]');
  ok(await page.locator('.card .chip', { hasText: 'Mestre Oswin' }).count() === 1, 'chip do NPC no card da facção');
  await page.click('.card .chip');
  ok((await page.textContent('.modal h2')) === 'Mestre Oswin', 'ficha aberta pelo card');
  await page.click('.modal button[type=submit]');

  console.log('9. Marcar NPCs num acontecimento da crônica');
  await page.click('[data-act=tagentry] >> nth=0');
  await page.check('[data-tag-npc="' + oswin.id + '"]');
  await page.click('[data-act=savetags]');
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.chronicle[0].entries[0].npcIds.join() === oswin.id, 'NPC marcado na entrada');
  ok(await page.locator('#chronicle .chip', { hasText: 'Mestre Oswin' }).count() === 1, 'chip do NPC aparece na crônica');
  ok((await page.evaluate(() => MundoVivo.weekSummary(2))).includes('NPCs: Mestre Oswin'), 'resumo copiado lista os NPCs');
  await page.click('#chronicle .chip');
  ok((await page.textContent('.modal')).includes('Histórico na crônica (1)') && (await page.textContent('.modal')).includes('Texto antigo'), 'histórico na ficha do NPC');
  await page.click('.modal button[type=submit]');

  console.log('10. Excluir facção com NPCs');
  let dialogMsg = '';
  page.removeAllListeners('dialog');
  page.on('dialog', d => { dialogMsg = d.message(); d.accept(); });
  await page.click('.card [data-act=delete]');
  s = await page.evaluate(() => MundoVivo.getState());
  ok(dialogMsg.includes('sem facção'), 'confirmação avisa que os NPCs ficam sem facção');
  ok(s.factions.length === 0 && s.npcs.length === 2, 'facção excluída, NPCs mantidos');
  ok(s.npcs.every(n => n.factionId === ''), 'NPCs agora "sem facção"');
  ok(s.chronicle[0].entries[0].npcIds.length === 1, 'marcação na crônica preservada');
  await page.click('#tabs [data-tab=npcs]');
  ok((await page.textContent('#npcList')).includes('Sem facção'), 'lista mostra "Sem facção"');

  console.log('11. Excluir NPC remove a marcação da crônica');
  await page.click('.npc-card >> text=Mestre Oswin');
  await page.click('.modal [data-del]');
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.npcs.length === 1 && s.chronicle[0].entries[0].npcIds.length === 0, 'NPC e marcação removidos');

  console.log('12. Exemplo com 2 NPCs por facção');
  await page.click('#btnExample');
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.npcs.length === 8 && s.factions.every(f => s.npcs.filter(n => n.factionId === f.id).length === 2), '8 NPCs, 2 por facção');
  ok(s.npcs.every(n => n.wants && n.secret && n.speech && n.role && n.regionId), 'NPCs do exemplo com campos preenchidos');

  console.log('13. Exportar e importar com NPCs');
  await page.evaluate(() => MundoVivo.passWeek(() => 3));
  await page.click('#tabs [data-tab=factions]');
  await page.click('[data-act=tagentry] >> nth=0');
  await page.locator('[data-tag-npc]').nth(0).check();
  await page.locator('[data-tag-npc]').nth(1).check();
  await page.click('[data-act=savetags]');
  const before = await page.evaluate(() => JSON.stringify(MundoVivo.getState()));
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
  const out = nodePath.join(TMP, 'com-npcs.json');
  await dl.saveAs(out);
  ok(JSON.parse(fs.readFileSync(out, 'utf8')).npcs.length === 8, 'JSON exportado tem os NPCs');
  await page.click('#btnReset');
  await page.setInputFiles('#fileImport', out);
  await page.waitForFunction(() => MundoVivo.getState().npcs.length === 8);
  const after = await page.evaluate(() => JSON.stringify(MundoVivo.getState()));
  ok(before === after, 'estado idêntico depois de importar (NPCs e marcações)');
  const bad = nodePath.join(TMP, 'npc-sem-nome.json');
  fs.writeFileSync(bad, JSON.stringify({ factions: [], npcs: [{ role: 'x' }] }));
  await page.setInputFiles('#fileImport', bad);
  await page.waitForTimeout(200);
  ok((await page.textContent('#toast')).includes('NPC sem nome') && (await page.evaluate(() => MundoVivo.getState().npcs.length)) === 8, 'importação com NPC sem nome recusada');
  const fixed = await page.evaluate(() => MundoVivo.importText(JSON.stringify({ factions: [], npcs: [{ name: 'X', factionId: 'nao-existe', attitude: 'furioso', status: 'zumbi' }] })).npcs[0]);
  ok(fixed.factionId === '' && fixed.attitude === 'neutro' && fixed.status === 'vivo', 'valores inválidos de NPC normalizados');

  console.log('14. Desfazer semana não apaga NPCs criados depois');
  await page.evaluate(() => MundoVivo.passWeek(() => 3));
  await page.click('#tabs [data-tab=npcs]');
  await page.click('#colNpcs .npc-tools [data-act=npcnew]');
  await page.fill('.modal [name=name]', 'Depois da rolagem');
  await page.click('.modal button[type=submit]');
  await page.evaluate(() => MundoVivo.undoWeek());
  ok((await page.evaluate(() => MundoVivo.getState().npcs.length)) === 9, 'NPC continua lá depois do desfazer');

  console.log('15. Persistência e celular');
  const snap = await page.evaluate(() => JSON.stringify(MundoVivo.getState()));
  await page.reload();
  ok(snap === await page.evaluate(() => JSON.stringify(MundoVivo.getState())), 'NPCs persistem após recarregar');
  await page.setViewportSize({ width: 1300, height: 900 });
  await page.click('#tabs [data-tab=npcs]');
  await page.screenshot({ path: nodePath.join(TMP, 'npcs-desktop.png') });
  await page.click('#tabs [data-tab=factions]');
  await page.screenshot({ path: nodePath.join(TMP, 'factions-desktop.png') });
  const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
  m.on('pageerror', e => errors.push(e.message));
  await m.goto(FILE);
  await m.evaluate(() => MundoVivo.setState(MundoVivo.exampleState()));
  await m.click('#tabs [data-tab=npcs]');
  ok(await m.evaluate(() => document.documentElement.scrollWidth) <= 390, 'aba NPCs sem rolagem horizontal no celular');
  await m.screenshot({ path: nodePath.join(TMP, 'npcs-mobile.png') });
  await m.click('.npc-card');
  await m.screenshot({ path: nodePath.join(TMP, 'ficha-mobile.png') });

  ok(errors.length === 0, 'nenhum erro de JavaScript ' + errors.join(' | '));
  console.log('\nCapturas em ' + TMP);
  console.log(`${pass} ok, ${fail} falhas`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
