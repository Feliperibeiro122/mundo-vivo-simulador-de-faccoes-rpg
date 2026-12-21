// Testes do painel de sessão: node tests/test-painel.js
const fs = require('fs');
const os = require('os');
const nodePath = require('path');
const { chromium } = require('playwright');
const FILE = 'file://' + nodePath.resolve(__dirname, '..', 'mundo-vivo.html');
const TMP = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'mundo-vivo-painel-'));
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
  const C = () => page.evaluate(() => MundoVivo.combat());
  const names = async () => { const c = await C(); return c.order.map(id => c.combatants.find(k => k.id === id).name); };
  const byName = async n => (await C()).combatants.find(k => k.name === n);
  const current = async () => { const c = await C(); return c.combatants.find(k => k.id === c.current).name; };
  const force = rolls => page.evaluate(r => { let i = 0; MundoVivo.setD20(() => { if (i >= r.length) throw new Error('rolagens forçadas acabaram'); return r[i++]; }); }, rolls);
  const row = n => page.locator('.cbt', { has: page.locator('.cname', { hasText: new RegExp('^' + n + '$') }) });
  await page.goto(FILE);

  console.log('1. Backup antigo (sem painel)');
  const OLD = { version: 4, week: 2, factions: [{ id: 'f1', name: 'Guilda', color: '#aa3344', strength: 3, clockSize: 6, progress: 2 }], chronicle: [],
    npcs: [{ id: 'n1', name: 'Oswin', factionId: 'f1' }], rumors: [{ id: 'r1', text: 'Um boato antigo.', grade: 'falso', approved: true }] };
  await page.evaluate(b => localStorage.setItem('mundoVivo.v1', JSON.stringify(b)), OLD);
  await page.reload();
  let s = await S();
  ok(s.week === 2 && s.rumors.length === 1 && s.panel && s.panel.sessions.length === 0 && s.panel.party.length === 0 && s.panel.nameLists.length === 0 && s.panel.combat === null, 'dados salvos antigos abrem com painel vazio');
  await page.click('#btnReset');
  const oldFile = nodePath.join(TMP, 'antigo.json'); fs.writeFileSync(oldFile, JSON.stringify(OLD));
  await page.setInputFiles('#fileImport', oldFile);
  await page.waitForFunction(() => MundoVivo.getState().factions.length === 1); await page.evaluate(() => MundoVivo.lastJob());
  s = await S();
  ok(s.npcs[0].name === 'Oswin' && s.rumors[0].text === 'Um boato antigo.' && s.panel.combat === null, 'backup JSON antigo importado');

  console.log('2. Anotações');
  await page.click('#btnExample');
  await page.click('#tabs [data-tab=panel]');
  ok(await page.isVisible('#colPanel') && !(await page.isVisible('#colFactions')), 'aba Painel aberta');
  ok(await page.locator('text=rolador').count() === 0 && await page.locator('[data-act*=dice]').count() === 0, 'sem rolador de dados avulso');
  await page.click('[data-act=sessnew]');
  await page.fill('[data-note-field=title]', 'O baile da Rosa Negra');
  await page.fill('[data-note-field=happened]', 'O grupo invadiu o baile.\nCorvo entregou uma carta cifrada.');
  await page.fill('[data-note-field=decisions]', 'Decidiram poupar Lady Ysolde.');
  await page.fill('[data-note-field=next]', 'Investigar a carta do Corvo.');
  await page.fill('[data-note-field=notes]', 'Música: valsa noxiana.');
  await page.waitForTimeout(500);
  ok((await page.textContent('#noteSaved')) === 'Salvo automaticamente', 'salvamento automático');
  await page.reload();
  await page.click('#tabs [data-tab=panel]');
  s = await S();
  let se1 = s.panel.sessions[0];
  ok(se1.number === 1 && /^\d{4}-\d{2}-\d{2}$/.test(se1.date) && se1.title === 'O baile da Rosa Negra' && se1.happened.includes('carta cifrada') && se1.decisions.includes('poupar') && se1.next.includes('Investigar') && se1.notes.includes('valsa'), 'número, data, título e os quatro campos sobrevivem a recarregar');
  await page.click('[data-act=sessnew]');
  await page.fill('[data-note-field=happened]', 'Fuga pelos esgotos de Zaun.');
  await page.waitForTimeout(450);
  ok((await S()).panel.sessions.length === 2 && await page.locator('#sessionList button').count() === 2, 'segunda sessão');
  await page.fill('#noteSearch', 'carta');
  ok(await page.locator('.search-hit').count() === 2 && (await page.locator('.search-hit mark').first().textContent()) === 'carta', 'busca em todas as sessões, com destaque');
  await page.click('.search-hit >> nth=0');
  ok((await page.inputValue('[data-note-field=title]')) === 'O baile da Rosa Negra', 'clicar no resultado abre a sessão');
  await page.evaluate(() => { const t = document.querySelector('[data-note-field=happened]'); const i = t.value.indexOf('Corvo'); t.focus(); t.setSelectionRange(i, t.value.length); });
  await page.click('[data-act=note2thread][data-field=happened]');
  ok((await page.inputValue('.modal [name=title]')) === 'Corvo entregou uma carta cifrada.' && (await page.inputValue('.modal [name=description]')).startsWith('Da sessão 1 — O baile da Rosa Negra (O que aconteceu)'), 'anotação vira fio (trecho selecionado)');
  await page.click('.modal button[type=submit]');
  ok((await S()).threads.some(t => t.title === 'Corvo entregou uma carta cifrada.'), 'fio criado');

  console.log('3. Grupo fixo');
  for (const [n, hp] of [['Ana', 30], ['Bruno', 25], ['Caio', 20]]) {
    await page.fill('#partyName', n); await page.fill('#partyHp', String(hp)); await page.click('[data-act=partyadd]');
  }
  await page.locator('.party-row', { hasText: 'Caio' }).locator('input[type=checkbox]').uncheck();
  await page.reload(); await page.click('#tabs [data-tab=panel]');
  s = await S();
  ok(s.panel.party.map(p => p.name + p.hpMax + (p.active ? '+' : '-')).join() === 'Ana30+,Bruno25+,Caio20-', 'jogadores salvos entre recargas; Caio fora da sessão');
  ok(await page.locator('#combatBox input[placeholder*="bônus" i], #combatBox [name*=bonus]').count() === 0, 'nenhum campo de bônus');

  console.log('4. Novo combate com inimigos em quantidade');
  await page.click('[data-act=combatnew]');
  ok((await names()).join() === 'Ana,Bruno', 'só os jogadores ativos entram');
  await page.fill('#enemyName', 'Cultista x3'); await page.fill('#enemyHp', '9'); await page.click('[data-act=combatadd]');
  ok((await names()).join() === 'Ana,Bruno,Cultista 1,Cultista 2,Cultista 3', '"Cultista x3" vira Cultista 1, 2 e 3');
  ok((await byName('Cultista 2')).hp === 9 && (await byName('Cultista 2')).hpMax === 9 && (await byName('Cultista 2')).kind === 'enemy', 'cada um com PV');
  const corvo = s.npcs.find(n => n.name === 'Corvo');
  await page.selectOption('#enemySource', corvo.id);
  ok((await page.inputValue('#enemyName')) === 'Corvo', 'escolher um NPC preenche o nome');
  await page.fill('#enemyHp', '12'); await page.click('[data-act=combatadd]');
  ok((await byName('Corvo')).kind === 'npc' && (await byName('Corvo')).refId === corvo.id, 'inimigo vindo da lista de NPCs');

  console.log('5. Rolar iniciativa com empate');
  // ordem na lista: Ana, Bruno, Cultista 1, Cultista 2, Cultista 3, Corvo
  // 3 empatados em 15 -> novo d20 só entre eles: 8, 8, 2 -> Ana e Bruno empatam de novo -> 5, 11
  await force([15, 15, 10, 15, 3, 20, 8, 8, 2, 5, 11]);
  await page.click('[data-act=combatroll]');
  let c = await C();
  ok((await names()).join() === 'Corvo,Bruno,Ana,Cultista 2,Cultista 1,Cultista 3', 'ordem do maior para o menor, empates por novo sorteio: ' + (await names()).join(', '));
  ok(JSON.stringify((await byName('Bruno')).tie) === '[8,11]' && JSON.stringify((await byName('Ana')).tie) === '[8,5]' && JSON.stringify((await byName('Cultista 2')).tie) === '[2]', 'desempate repetido até não haver empate');
  ok((await byName('Cultista 1')).tie.length === 0 && c.round === 1 && (await current()) === 'Corvo', 'quem não empatou não sorteia de novo; rodada 1, vez de Corvo');
  ok(await row('Corvo').evaluate(el => el.classList.contains('acting')) && (await row('Corvo').textContent()).includes('age agora'), 'quem age está destacado');
  ok((await row('Bruno').textContent()).includes('desempate 8→11'), 'desempate visível');
  // rolagem real: 1d20 puro, confiável
  await page.evaluate(() => MundoVivo.setD20(null));
  const seen = new Set();
  for (let i = 0; i < 25; i++) { await page.click('[data-act=combatroll]'); (await C()).combatants.forEach(k => seen.add(k.init)); }
  ok([...seen].every(v => Number.isInteger(v) && v >= 1 && v <= 20) && seen.size >= 15, `d20 real: só valores de 1 a 20 (${seen.size} valores diferentes em 150 rolagens)`);
  await force([15, 15, 10, 15, 3, 20, 8, 8, 2, 5, 11]);
  await page.click('[data-act=combatroll]');
  await page.evaluate(() => { const c = MundoVivo.combat(); }); // estado conhecido de novo
  ok((await names()).join() === 'Corvo,Bruno,Ana,Cultista 2,Cultista 1,Cultista 3', 'rolado de novo com valores conhecidos');

  console.log('6. Editar valores e reordenar');
  await force([4, 9, 17, 1]); // Cultista 3 vira 15: empate de 4, sorteio na ordem de entrada -> Ana 4, Bruno 9, Cultista 2 17, Cultista 3 1
  await row('Cultista 3').locator('[data-cinit]').fill('15');
  await row('Cultista 3').locator('[data-cinit]').press('Tab');
  ok((await names()).join() === 'Corvo,Cultista 2,Bruno,Ana,Cultista 3,Cultista 1', 'valor editado empata e há novo sorteio entre os 4: ' + (await names()).join(', '));
  await row('Ana').locator('[data-cinit]').fill('18');
  await row('Ana').locator('[data-cinit]').press('Tab');
  ok((await names()).join() === 'Corvo,Ana,Cultista 2,Bruno,Cultista 3,Cultista 1' && (await byName('Ana')).init === 18, 'valor do dado físico (Ana 18) reposiciona');
  ok((await current()) === 'Corvo', 'quem estava agindo continua');
  await row('Cultista 1').locator('[data-act=cup]').click();
  ok((await names()).join() === 'Corvo,Ana,Cultista 2,Bruno,Cultista 1,Cultista 3', 'reordenar manualmente');

  console.log('7. Turnos, condições, dano e derrotados');
  await row('Ana').locator('[data-act=ccond]').click();
  await page.fill('.modal [name=cname]', 'Abençoada'); await page.fill('.modal [name=crounds]', '2');
  await page.click('.modal button[type=submit]');
  await row('Corvo').locator('[data-act=ccond]').click();
  await page.fill('.modal [name=cname]', 'Atordoado'); await page.fill('.modal [name=crounds]', '1');
  await page.click('.modal button[type=submit]');
  await row('Bruno').locator('[data-act=ccond]').click();
  await page.fill('.modal [name=cname]', 'Caído'); await page.fill('.modal [name=crounds]', '');
  await page.click('.modal button[type=submit]');
  ok((await row('Ana').textContent()).includes('Abençoada · 2 rod.') && (await row('Bruno').textContent()).includes('Caído') && !(await row('Bruno').textContent()).includes('rod.'), 'condições com e sem duração');
  await page.click('[data-act=combatnext]'); // fim do turno do Corvo
  ok((await current()) === 'Ana' && (await page.textContent('#toast')).includes('Acabou: Atordoado de Corvo'), 'condição de 1 rodada expira no fim do turno e avisa');
  ok((await byName('Corvo')).conditions.length === 0 && (await C()).log.some(l => l.includes('⏰ Acabou: Atordoado de Corvo')), 'removida e registrada');
  await page.click('[data-act=combatnext]'); // fim do turno da Ana
  ok((await byName('Ana')).conditions[0].rounds === 1 && (await current()) === 'Cultista 2', 'duração diminui sozinha (Abençoada 2 → 1)');
  await row('Cultista 2').locator('[data-act=cdown]').click();
  await row('Cultista 1').locator('[data-camt]').fill('9');
  await row('Cultista 1').locator('[data-act=cdmg]').click();
  ok((await byName('Cultista 1')).hp === 0 && (await byName('Cultista 1')).defeated, 'dano até 0 PV derruba o inimigo');
  await row('Bruno').locator('[data-camt]').fill('30');
  await row('Bruno').locator('[data-act=cdmg]').click();
  ok((await byName('Bruno')).hp === 0 && !(await byName('Bruno')).defeated, 'jogador a 0 PV não é derrotado automaticamente');
  await row('Bruno').locator('[data-camt]').fill('7');
  await row('Bruno').locator('[data-act=cheal]').click();
  ok((await byName('Bruno')).hp === 7, 'cura');
  await row('Bruno').locator('[data-camt]').fill('99');
  await row('Bruno').locator('[data-act=cheal]').click();
  ok((await byName('Bruno')).hp === 25, 'cura não passa do PV máximo');
  await page.click('[data-act=combatnext]'); // Cultista 2 (derrotado, mas era a vez) -> Bruno
  ok((await current()) === 'Bruno', 'próximo turno vai para Bruno');
  await page.click('[data-act=combatnext]'); // Bruno -> pula Cultista 1 (derrotado) -> Cultista 3
  ok((await current()) === 'Cultista 3', 'pula derrotados');
  await page.click('[data-act=combatnext]'); // Cultista 3 -> volta ao topo
  c = await C();
  ok(c.round === 2 && (await current()) === 'Corvo', 'conta as rodadas (rodada 2, volta ao Corvo)');

  console.log('8. Desfazer turno');
  await page.click('[data-act=combatnext]'); // Corvo -> Ana
  const beforeAna = await C();
  await page.click('[data-act=combatnext]'); // Ana -> Abençoada expira
  ok((await byName('Ana')).conditions.length === 0 && (await page.textContent('#toast')).includes('Acabou: Abençoada de Ana'), 'Abençoada expira após o 2º turno da Ana');
  await page.click('[data-act=combatundo]');
  let after = await C();
  ok(after.current === beforeAna.current && after.round === beforeAna.round && (await byName('Ana')).conditions[0].name === 'Abençoada' && (await byName('Ana')).conditions[0].rounds === 1, 'desfazer volta a vez, a rodada e a condição');
  await page.click('[data-act=combatundo]');
  await page.click('[data-act=combatundo]');
  after = await C();
  ok(after.round === 1 && (await current()) === 'Cultista 3', 'desfazer várias vezes volta para a rodada anterior');
  await page.click('[data-act=combatnext]');
  ok((await C()).round === 2 && (await current()) === 'Corvo', 'e dá para seguir de novo');

  console.log('9. Entrar e sair no meio da luta');
  await force([12]);
  await page.fill('#enemyName', 'Reforço'); await page.fill('#enemyQty', '1'); await page.fill('#enemyHp', '5'); await page.click('[data-act=combatadd]');
  ok((await names()).join() === 'Corvo,Ana,Cultista 2,Bruno,Reforço,Cultista 1,Cultista 3' && (await current()) === 'Corvo', 'Reforço (12) entra na posição certa, sem tirar a vez de ninguém');
  await force([15, 9, 4]); // Cultista x2 novo: 15 empata com Cultista 2 e Bruno? (Cultista 2 = 15+17, Bruno = 15+4)
  await page.fill('#enemyName', 'Cultista x1'); await page.fill('#enemyHp', '9'); await page.click('[data-act=combatadd]');
  ok((await names()).includes('Cultista 4'), 'numeração continua (Cultista 4)');
  const ord = await names();
  ok(ord.indexOf('Cultista 4') > ord.indexOf('Ana') && ord.indexOf('Cultista 4') < ord.indexOf('Reforço'), 'empate ao entrar resolvido por novo d20 com os empatados: ' + ord.join(', '));
  await row('Corvo').locator('[data-act=cremove]').click();
  ok(!(await names()).includes('Corvo') && (await current()) === 'Ana', 'tirar quem está agindo passa a vez');

  console.log('10. Encerrar combate');
  await page.evaluate(() => MundoVivo.setD20(null));
  const roundsNow = (await C()).round;
  await page.click('[data-act=combatend]');
  s = await S();
  const lastSession = s.panel.sessions.find(x => x.happened.includes('⚔ Combate encerrado'));
  ok(s.panel.combat === null && lastSession, 'combate encerrado e resumo salvo nas anotações');
  ok(lastSession.happened.includes(roundsNow + ' rodada(s)') && lastSession.happened.includes('Derrotados: Cultista 1, Cultista 2'), 'resumo com rodadas e derrotados: ' + lastSession.happened.split('\n').pop().slice(0, 90) + '…');

  console.log('11. Gerador de nomes');
  await page.selectOption('#nameStyle', 'runeterra');
  await page.click('[data-act=namegen]');
  const rows = await page.locator('.name-row').allTextContents();
  ok(rows.length === 8 && rows.every(t => t.includes('Runeterra · ')), '8 nomes no estilo Runeterra: ' + (await page.locator('.name-row .nm').allTextContents()).slice(0, 4).join(', '));
  for (const st of ['fantasia', 'elfico', 'anao', 'povo']) { await page.selectOption('#nameStyle', st); await page.click('[data-act=namegen]'); }
  ok(await page.locator('.name-row').count() === 8, 'outros estilos também geram');
  await page.click('[data-act=namelists]');
  await page.fill('.modal [name=newName]', 'Piratas');
  await page.fill('.modal [name=newNames]', 'Barba-Ruiva\nOlho-de-Vidro\nMaré Alta');
  await page.click('.modal button[type=submit]');
  s = await S();
  const pl = s.panel.nameLists[0];
  ok(pl && pl.name === 'Piratas' && pl.names.length === 3, 'lista própria cadastrada');
  await page.selectOption('#nameStyle', 'list:' + pl.id);
  await page.click('[data-act=namegen]');
  const own = await page.locator('.name-row .nm').allTextContents();
  ok(own.length === 3 && own.every(n => pl.names.includes(n)), 'gera a partir da lista própria');
  await page.click('.name-row >> nth=0 >> [data-act=namecopy]');
  await page.waitForFunction(() => document.querySelector('#toast').textContent.startsWith('Nome copiado'));
  ok((await page.evaluate(() => navigator.clipboard.readText())) === own[0], 'um clique copia o nome');
  await page.click('.name-row >> nth=1 >> [data-act=namenpc]');
  ok((await page.inputValue('.modal [name=name]')) === own[1] && (await page.textContent('.modal h2')) === 'Novo NPC', 'um clique abre "Novo NPC" com o nome');
  await page.click('.modal button[type=submit]');
  ok((await S()).npcs.some(n => n.name === own[1]), 'NPC criado com o nome gerado');

  console.log('12. Exportar e importar');
  await page.click('[data-act=combatnew]');
  await page.fill('#enemyName', 'Lobo x2'); await page.fill('#enemyHp', '11'); await page.click('[data-act=combatadd]');
  await page.click('[data-act=combatroll]');
  const snap = JSON.stringify(await S());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
  const out = nodePath.join(TMP, 'com-painel.json'); await dl.saveAs(out);
  const exp = JSON.parse(fs.readFileSync(out, 'utf8'));
  ok(exp.panel.sessions.length === 2 && exp.panel.party.length === 3 && exp.panel.nameLists.length === 1 && exp.panel.combat.combatants.length === 4, 'JSON tem anotações, grupo, listas de nomes e o combate em andamento');
  await page.click('#btnReset'); await page.evaluate(() => MundoVivo.lastJob());
  ok((await S()).panel.sessions.length === 0, 'mundo zerado');
  await page.setInputFiles('#fileImport', out);
  await page.waitForFunction(() => MundoVivo.getState().panel.sessions.length === 2); await page.evaluate(() => MundoVivo.lastJob());
  ok(JSON.stringify(await S()) === snap, 'estado idêntico depois de importar');
  await page.reload();
  ok(JSON.stringify(await S()) === snap, 'estado idêntico depois de recarregar (combate continua)');

  console.log('13. Celular');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#tabs [data-tab=panel]');
  ok(await page.evaluate(() => document.documentElement.scrollWidth) <= 390, 'sem rolagem horizontal');
  await page.locator('#combatBox').screenshot({ path: nodePath.join(TMP, 'combate-celular.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: nodePath.join(TMP, 'painel-pc.png'), fullPage: true });

  ok(errors.length === 0, 'nenhum erro de JavaScript ' + errors.join(' | '));
  console.log('\nCapturas em ' + TMP);
  console.log(`${pass} ok, ${fail} falhas`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
