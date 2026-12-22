// Testes do módulo de trilha sonora: node tests/test-musicas.js
const fs = require('fs');
const os = require('os');
const nodePath = require('path');
const { chromium } = require('playwright');
const FILE = 'file://' + nodePath.resolve(__dirname, '..', 'mundo-vivo.html');
const TMP = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'mundo-vivo-musicas-'));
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
  const clearClip = () => page.evaluate(() => navigator.clipboard.writeText(''));
  const T = async name => (await S()).music.tracks.find(t => t.name === name);
  const waitToast = txt => page.waitForFunction(t => document.querySelector('#toast').textContent.includes(t), txt);
  await page.goto(FILE);

  console.log('1. Backup antigo (sem músicas)');
  const OLD = { version: 4, week: 1, factions: [{ id: 'f1', name: 'Guilda', color: '#aa3344', strength: 3, clockSize: 6, progress: 2 }], chronicle: [],
    panel: { sessions: [{ id: 's1', number: 1, title: 'Começo' }], party: [], nameLists: [], combat: null } };
  await page.evaluate(b => localStorage.setItem('mundoVivo.v1', JSON.stringify(b)), OLD);
  await page.reload();
  let s = await S();
  ok(s.week === 1 && s.panel.sessions[0].title === 'Começo' && s.music.tracks.length === 0 && s.music.playlists.length === 0 && s.music.tags.length === 12, 'dados salvos antigos abrem com biblioteca vazia e as tags padrão');
  await page.click('#btnReset');
  const oldFile = nodePath.join(TMP, 'antigo.json'); fs.writeFileSync(oldFile, JSON.stringify(OLD));
  await page.setInputFiles('#fileImport', oldFile);
  await page.waitForFunction(() => MundoVivo.getState().factions.length === 1); await page.evaluate(() => MundoVivo.lastJob());
  s = await S();
  ok(s.panel.sessions.length === 1 && s.music.tracks.length === 0 && s.music.tags.some(g => g.name === 'perseguição'), 'backup JSON antigo importado');

  console.log('2. Cadastro rápido');
  await page.click('#btnExample');
  await page.click('#tabs [data-tab=music]');
  ok(await page.isVisible('#colMusic') && !(await page.isVisible('#colFactions')), 'aba Músicas aberta');
  await page.fill('#quickUrl', 'https://www.youtube.com/watch?v=taverna01');
  await page.click('[data-act=trackquick]');
  ok((await S()).music.tracks[0].name === 'youtube.com · taverna01' && (await page.inputValue('#quickUrl')) === '', 'só o link: salva com nome tirado do link');
  await page.fill('#quickUrl', 'https://www.youtube.com/watch?v=taverna02');
  await page.fill('#quickName', 'Taverna Alegre');
  await page.press('#quickName', 'Enter');
  ok(!!(await T('Taverna Alegre')), 'link + nome, salvando com Enter');
  await page.click('[data-act=trackquick]');
  ok((await page.textContent('#toast')).includes('Cole o link') && (await S()).music.tracks.length === 2, 'sem link é recusado');

  console.log('3. Cadastro completo, tags novas e temas');
  const add = async (name, url, tags, tested, opts = {}) => {
    await page.click('[data-act=tracknew]');
    await page.fill('.modal [name=url]', url);
    if (name) await page.fill('.modal [name=tname]', name);
    for (const tg of tags) {
      const box = page.locator('.modal label.tagchip', { hasText: new RegExp('^\\s*' + tg + '\\s*$') }).locator('input');
      if (await box.count()) await box.check(); else await page.fill('.modal [name=newtags]', ((await page.inputValue('.modal [name=newtags]')) ? (await page.inputValue('.modal [name=newtags]')) + ', ' : '') + tg);
    }
    if (opts.note) await page.fill('.modal [name=note]', opts.note);
    if (tested) await page.check('.modal [name=tested]');
    for (const ent of opts.themes || []) await page.locator('.modal label.tagchip', { hasText: ent }).locator('input').check();
    await page.click('.modal button[type=submit]');
  };
  await add('Taverna Barulhenta', 'https://www.youtube.com/watch?v=taverna03', ['taverna'], true);
  await add('Taverna Calma', 'https://www.youtube.com/watch?v=taverna04', ['taverna', 'calmaria'], true);
  await add('Marcha Noxiana', 'https://www.youtube.com/watch?v=noxus01', ['tensão', 'Batalha Épica'], true, { note: 'Começar em 0:30', themes: ['Facção: Alto Comando Noxiano'] });
  await add('Fuga pelos Telhados', 'https://www.youtube.com/watch?v=fuga01', ['perseguição'], false);
  await add('Ecos das Catacumbas', 'https://www.youtube.com/watch?v=cata01', ['mistério', ' Ritual  Sombrio '], false, { themes: ['Região: Catacumbas da Cidade Imortal'] });
  s = await S();
  const marcha = await T('Marcha Noxiana'), ecos = await T('Ecos das Catacumbas');
  const nox = s.factions.find(f => f.name === 'Alto Comando Noxiano'), cat = s.regions.find(r => r.name === 'Catacumbas da Cidade Imortal');
  ok(marcha.tags.join() === 'tensão,batalha épica' && marcha.note === 'Começar em 0:30' && marcha.tested, 'tags, tag nova, nota e testada salvas');
  ok(ecos.tags.includes('ritual sombrio') && s.music.tags.some(g => g.name === 'batalha épica') && s.music.tags.some(g => g.name === 'ritual sombrio'), 'tags novas normalizadas e adicionadas à lista');
  ok(s.music.themes[nox.id] === marcha.id && s.music.themes[cat.id] === ecos.id, 'músicas ligadas como tema de facção e de região');
  // marcar as duas primeiras taverna
  await page.locator('[data-track-card="' + (await T('Taverna Alegre')).id + '"] [data-act=trackedit]').click();
  await page.locator('.modal label.tagchip', { hasText: /^\s*taverna\s*$/ }).locator('input').check();
  await page.click('.modal button[type=submit]');

  console.log('4. Tema no card da facção e na ficha da região');
  await page.click('#tabs [data-tab=factions]');
  const chip = page.locator('.card', { hasText: 'Alto Comando Noxiano' }).locator('[data-act=musiccopy]');
  ok((await chip.textContent()).includes('Marcha Noxiana'), 'card da facção mostra o tema');
  await clearClip();
  await chip.click();
  await waitToast('Comando copiado');
  ok((await clip()) === '!play https://www.youtube.com/watch?v=noxus01', 'clicar no tema copia o !play');
  await page.click('#tabs [data-tab=map]');
  await page.click('.region-row >> text=Catacumbas da Cidade Imortal');
  ok((await page.textContent('.modal')).includes('Tema musical') && (await page.textContent('.modal')).includes('Ecos das Catacumbas ⚠'), 'ficha da região mostra o tema (com aviso de não testada)');
  await page.click('.modal button[type=submit]');
  await page.click('#tabs [data-tab=music]');

  console.log('5. Busca, filtros e favoritas');
  await page.fill('#trackSearch', 'taverna');
  ok(await page.locator('.track').count() === 4, 'busca por nome (3 tavernas + o link taverna01)');
  await page.fill('#trackSearch', '');
  await page.selectOption('#trackFilterTag', 'taverna');
  ok(await page.locator('.track').count() === 3, 'filtro por tag');
  await page.selectOption('#trackFilterTested', 'nao');
  ok((await page.locator('.track .tname').allTextContents()).join() === 'Taverna Alegre', 'filtro por testada (taverna não testada: só a Alegre)');
  await page.selectOption('#trackFilterTag', '');
  ok((await page.locator('.track .tname').allTextContents()).sort().join() === ['Ecos das Catacumbas', 'Fuga pelos Telhados', 'Taverna Alegre', 'youtube.com · taverna01'].sort().join(), 'só não testadas');
  await page.selectOption('#trackFilterTested', '');
  await page.locator('[data-track-card="' + ecos.id + '"] [data-act=trackfav]').click();
  ok((await T('Ecos das Catacumbas')).favorite && (await page.locator('.track .tname').first().textContent()) === 'Ecos das Catacumbas', 'música favorita vai para o topo');
  await page.selectOption('#trackFilterTag', '__fav');
  ok(await page.locator('.track').count() === 1, 'filtro "só favoritas"');
  await page.selectOption('#trackFilterTag', '');
  await page.click('[data-act=tagsmanage]');
  await page.locator('.modal .party-row', { hasText: /★ taverna/ }).locator('input[name^=fav]').check();
  await page.locator('.modal .party-row', { hasText: /★ perseguição/ }).locator('input[name^=fav]').check();
  await page.locator('.modal .party-row', { hasText: /★ cidade/ }).locator('input[name^=del]').check();
  await page.fill('.modal [name=newtags]', 'festa, Floresta');
  await page.click('.modal button[type=submit]');
  s = await S();
  ok(s.music.tags.find(g => g.name === 'taverna').favorite && s.music.tags.find(g => g.name === 'perseguição').favorite, 'tags favoritas');
  ok(!s.music.tags.some(g => g.name === 'cidade') && s.music.tags.some(g => g.name === 'festa') && s.music.tags.some(g => g.name === 'floresta'), 'excluir e criar tags');
  ok(await page.locator('#pickChips [data-act=musicpicktag]').count() === 2 && (await page.locator('#pickTag option').first().textContent()).startsWith('★'), 'favoritas aparecem primeiro e como atalhos do sorteio');

  console.log('6. Trilha da sessão');
  await page.click('#tabs [data-tab=panel]');
  await page.click('[data-act=sessnew]');
  await page.fill('[data-note-field=title]', 'O baile');
  await page.waitForTimeout(450);
  await page.click('[data-act=plnewfor]');
  ok((await page.inputValue('.modal [name=plname]')) === 'Trilha da sessão 1' && (await page.inputValue('.modal [name=plsess]')) !== '', 'criar trilha pelo painel já liga à sessão');
  await page.click('.modal button[type=submit]');
  s = await S();
  const pl = s.music.playlists[0];
  ok(pl && pl.sessionId === s.panel.sessions[0].id && pl.scenes.length === 1 && pl.scenes[0].name === 'Abertura', 'trilha criada com a cena "Abertura"');
  await page.click('#tabs [data-tab=panel]');
  ok((await page.locator('#sessionEditor [data-act=plopen]').textContent()).includes('Trilha da sessão 1'), 'a sessão no painel mostra a trilha');
  await page.click('#sessionEditor [data-act=plopen]');
  ok(await page.isVisible('#colMusic'), 'clicar abre a trilha na aba Músicas');
  const ids = {};
  for (const n of ['Taverna Barulhenta', 'Taverna Calma', 'Marcha Noxiana', 'Fuga pelos Telhados', 'Ecos das Catacumbas']) ids[n] = (await T(n)).id;
  const sc0 = pl.scenes[0].id;
  for (const n of ['Taverna Barulhenta', 'Taverna Calma']) { await page.selectOption('[data-scene-add="' + sc0 + '"]', ids[n]); await page.click('[data-act=sceneadd][data-scene="' + sc0 + '"]'); }
  await page.fill('#sceneName', 'Perseguição no mercado');
  await page.click('[data-act=scenenew]');
  s = await S();
  const sc1 = s.music.playlists[0].scenes[1].id;
  for (const n of ['Fuga pelos Telhados', 'Marcha Noxiana', 'Ecos das Catacumbas']) { await page.selectOption('[data-scene-add="' + sc1 + '"]', ids[n]); await page.click('[data-act=sceneadd][data-scene="' + sc1 + '"]'); }
  await page.locator('[data-scene-card="' + sc1 + '"] [data-act=stdown]').first().click(); // Fuga desce
  s = await S();
  ok(s.music.playlists[0].scenes[1].trackIds.join() === [ids['Marcha Noxiana'], ids['Fuga pelos Telhados'], ids['Ecos das Catacumbas']].join(), 'músicas da cena reordenadas');
  await page.fill('[data-scene-name="' + sc0 + '"]', 'Chegada à taverna');
  await page.press('[data-scene-name="' + sc0 + '"]', 'Tab');
  await page.click('[data-act=sceneup][data-scene="' + sc1 + '"]');
  s = await S();
  ok(s.music.playlists[0].scenes.map(x => x.name).join() === 'Perseguição no mercado,Chegada à taverna', 'cena renomeada e cenas reordenadas');
  ok((await page.textContent('[data-scene-card="' + sc1 + '"]')).includes('⚠ Ainda não testada(s): Fuga pelos Telhados, Ecos das Catacumbas'), 'aviso de músicas não testadas na cena');
  ok(!(await page.textContent('[data-scene-card="' + sc0 + '"]')).includes('Ainda não testada'), 'cena só com testadas não tem aviso');

  console.log('7. Copiar comandos');
  await clearClip();
  await page.click('[data-act=scenecopy][data-scene="' + sc0 + '"]');
  await waitToast('Comandos copiados!');
  ok((await clip()) === '!play https://www.youtube.com/watch?v=taverna03\n!play https://www.youtube.com/watch?v=taverna04', 'cena: uma linha "!play link" por música, nada mais');
  ok(!(await page.textContent('#toast')).includes('⚠'), 'sem aviso quando todas estão testadas');
  await clearClip();
  await page.click('[data-act=scenecopy][data-scene="' + sc1 + '"]');
  await waitToast('⚠ Não testada(s)').catch(() => {});
  ok((await page.textContent('#toast')).includes('⚠ Não testada(s): Fuga pelos Telhados, Ecos das Catacumbas'), 'aviso ao copiar cena com não testadas');
  await clearClip();
  await page.click('[data-act=plcopy]');
  await waitToast('Comandos copiados!');
  const allCmd = await clip();
  ok(allCmd === ['noxus01', 'fuga01', 'cata01', 'taverna03', 'taverna04'].map(v => '!play https://www.youtube.com/watch?v=' + v).join('\n'), 'trilha inteira: todas as cenas em ordem, só !play');
  ok(allCmd.split('\n').every(l => /^!play \S+$/.test(l)), 'nenhum outro comando ou texto');
  fs.writeFileSync(nodePath.join(TMP, 'comandos.txt'), allCmd);
  await page.evaluate(() => { navigator.clipboard.writeText = () => Promise.reject(new Error('bloqueado')); document.execCommand = () => false; });
  await page.click('[data-act=scenecopy][data-scene="' + sc0 + '"]');
  await page.waitForSelector('.modal textarea');
  ok((await page.textContent('.modal h2')) === 'Copiar comandos' && (await page.inputValue('.modal textarea')).startsWith('!play https://www.youtube.com/watch?v=taverna03'), 'cópia falhou: texto numa caixa para copiar à mão');
  await page.click('.modal button[type=submit]');
  await page.reload();
  await page.click('#tabs [data-tab=music]');

  console.log('8. Duplicar trilha');
  await page.click('[data-act=pldup]');
  s = await S();
  const dup = s.music.playlists[1];
  ok(dup.name === 'Trilha da sessão 1 (cópia)' && dup.sessionId === '' && dup.scenes.length === 2 && dup.scenes[0].trackIds.join() === s.music.playlists[0].scenes[0].trackIds.join() && dup.scenes[0].id !== s.music.playlists[0].scenes[0].id, 'cópia com as mesmas cenas e músicas, solta da sessão');
  await page.click('[data-act=pledit]');
  await page.fill('.modal [name=plname]', 'Trilha de reserva');
  await page.click('.modal button[type=submit]');
  ok((await S()).music.playlists[1].name === 'Trilha de reserva' && (await S()).music.playlists[0].name === 'Trilha da sessão 1', 'editar a cópia não muda a original');

  console.log('9. Sorteio por clima');
  await page.selectOption('#pickTag', 'taverna');
  const seq = [];
  for (let i = 0; i < 30; i++) { await page.click('#pickBox [data-act=musicpick] >> nth=0'); seq.push((await S()).music.lastPickId); }
  const names = seq.map(id => s.music.tracks.find(t => t.id === id).name);
  ok(names.every(n => n === 'Taverna Barulhenta' || n === 'Taverna Calma'), 'prioriza as testadas (nunca sorteou a Taverna Alegre, não testada)');
  ok(seq.every((id, i) => i === 0 || id !== seq[i - 1]), 'nunca repete a anterior: ' + names.slice(0, 6).join(', ') + '…');
  await clearClip().catch(() => {});
  await page.reload(); await page.click('#tabs [data-tab=music]');
  await page.click('#pickChips [data-act=musicpicktag][data-tag="perseguição"]');
  ok((await page.textContent('#pickResult')).includes('Fuga pelos Telhados') && (await page.textContent('#pickResult')).includes('Ainda não testada'), 'atalho de tag favorita sorteia; só há não testada e o app avisa');
  await page.click('#pickChips [data-act=musicpicktag][data-tag="perseguição"]');
  ok((await page.textContent('#pickResult')).includes('Fuga pelos Telhados'), 'com uma só música na tag, ela pode sair de novo');
  await page.selectOption('#pickTag', 'tensão');
  await page.click('#pickBox [data-act=musicpick] >> nth=0');
  await page.click('#pickResult [data-act=musiccopy]');
  await waitToast('Comando copiado');
  ok((await clip()) === '!play https://www.youtube.com/watch?v=noxus01', 'copiar o !play da música sorteada');
  await page.selectOption('#pickTag', 'festa');
  await page.click('#pickBox [data-act=musicpick] >> nth=0');
  ok((await page.textContent('#toast')).includes('Nenhuma música com a tag "festa"'), 'tag sem músicas avisa');

  console.log('10. Excluir música, facção e sessão');
  await page.locator('[data-track-card="' + ids['Taverna Calma'] + '"] [data-act=trackdel]').click();
  s = await S();
  ok(!s.music.playlists.some(p => p.scenes.some(x => x.trackIds.includes(ids['Taverna Calma']))), 'música excluída sai das trilhas');
  await page.evaluate(id => MundoVivo.deleteFaction(id), nox.id);
  ok(!(await S()).music.themes[nox.id] && !!(await T('Marcha Noxiana')), 'excluir a facção remove só a ligação do tema');

  console.log('11. Exportar e importar');
  const snap = JSON.stringify(await S());
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
  const out = nodePath.join(TMP, 'com-musicas.json'); await dl.saveAs(out);
  const exp = JSON.parse(fs.readFileSync(out, 'utf8'));
  ok(exp.music.tracks.length === 6 && exp.music.tags.some(g => g.name === 'festa') && exp.music.playlists.length === 2 && exp.music.themes[cat.id] === ecos.id, 'JSON com músicas, tags, trilhas e temas');
  await page.click('#btnReset'); await page.evaluate(() => MundoVivo.lastJob());
  await page.setInputFiles('#fileImport', out);
  await page.waitForFunction(() => MundoVivo.getState().music.tracks.length === 6); await page.evaluate(() => MundoVivo.lastJob());
  ok(JSON.stringify(await S()) === snap, 'estado idêntico depois de importar');
  await page.reload();
  ok(JSON.stringify(await S()) === snap, 'estado idêntico depois de recarregar');
  const bad = nodePath.join(TMP, 'musica-sem-link.json'); fs.writeFileSync(bad, JSON.stringify({ factions: [], music: { tracks: [{ name: 'X' }] } }));
  await page.setInputFiles('#fileImport', bad);
  await waitToast('recusada');
  ok((await page.textContent('#toast')).includes('música sem link'), 'backup com música sem link recusado');
  await page.evaluate(() => { const st = MundoVivo.getState(); st.panel.sessions = []; MundoVivo.setState(st); });
  ok((await S()).music.playlists.every(p => p.sessionId === ''), 'sessão apagada solta a trilha sem apagá-la');

  console.log('12. Celular');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.click('#tabs [data-tab=music]');
  const sw = await page.evaluate(() => { const out = []; document.querySelectorAll('#colMusic *').forEach(el => { const r = el.getBoundingClientRect(); if (r.right > 391 && r.width > 0) out.push(el.tagName + '.' + el.className + ' ' + Math.round(r.right)); }); return [document.documentElement.scrollWidth, out.slice(0, 6)]; });
  ok(sw[0] <= 390, 'sem rolagem horizontal ' + JSON.stringify(sw));
  await page.locator('#playlistBox').screenshot({ path: nodePath.join(TMP, 'trilha-celular.png') });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: nodePath.join(TMP, 'musicas-pc.png') });

  ok(errors.length === 0, 'nenhum erro de JavaScript ' + errors.join(' | '));
  console.log('\nCapturas em ' + TMP);
  console.log(`${pass} ok, ${fail} falhas`);
  await browser.close();
  process.exit(fail ? 1 : 0);
})();
