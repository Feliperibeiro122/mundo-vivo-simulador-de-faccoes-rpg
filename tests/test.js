const fs = require('fs');
const { chromium } = require('playwright');

const nodePath = require('path');
const os = require('os');
const path = nodePath.resolve(__dirname, '..', 'mundo-vivo.html');
const TMP = fs.mkdtempSync(nodePath.join(os.tmpdir(), 'mundo-vivo-'));
let pass = 0, fail = 0;
function ok(c, m){ if(c){pass++; console.log('  ok  ', m);} else {fail++; console.log('  FALHA', m);} }
(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ acceptDownloads: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('dialog', d => d.accept());
  await page.goto('file://' + path);

  console.log('1. Tabela de rolagem');
  const table = await page.evaluate(() => { const o={}; for(let t=2;t<=11;t++) o[t]=MundoVivo.classify(t); return o; });
  const exp = {2:'reves',3:'reves',4:'reves',5:'reves',6:'nada',7:'nada',8:'avanca1',9:'avanca1',10:'avanca1',11:'avanca2'};
  for (const t in exp) ok(table[t]===exp[t], `total ${t} → ${table[t]}`);

  console.log('2. Carregar exemplo pela interface');
  await page.click('#btnExample');
  let s = await page.evaluate(() => MundoVivo.getState());
  ok(s.factions.length===4, '4 facções carregadas');
  ok(s.factions.every(f=>f.objective && f.phrases.avanco.length && f.phrases.empate.length && f.phrases.reves.length), 'todas com objetivo e frases');
  ok(await page.locator('.card').count()===4, '4 cartões na tela');

  console.log('3. Semana com dados forçados');
  // ordem: Noxus(F4,2/8), Rosa(F3,1/6), Caçadores(F3,0/6), Zaun(F2,1/4)
  const rolls=[1,6,1,6]; // 5 revés | 9 +1 | 4 revés(min 0) | 8 +1
  const b = await page.evaluate(r => { let i=0; return MundoVivo.passWeek(()=>r[i++]); }, rolls);
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.week===1, 'semana = 1');
  ok(s.factions.map(f=>f.progress).join()==='1,2,0,2', 'relógios 1,2,0,2 (revés mínimo 0 respeitado) → '+s.factions.map(f=>f.progress).join());
  const e = b.entries;
  ok(e[0].result==='reves' && e[0].total===5, 'Noxus 1+4=5 revés');
  ok(e[2].delta===0 && e[2].after===0, 'Caçadores revés em 0 fica em 0');
  ok(e.every(x=>x.text.length>0), 'cada entrada tem frase');
  ok(s.factions[0].phrases.reves.includes(e[0].text), 'frase própria da facção usada');

  console.log('4. Frases genéricas quando a facção não tem frases');
  await page.evaluate(() => { const st=MundoVivo.getState(); st.factions[3].phrases={avanco:[],empate:[],reves:[]}; MundoVivo.setState(st); });
  console.log('5. Desfazer');
  const before = await page.evaluate(() => JSON.stringify(MundoVivo.getState().factions.map(f=>f.progress)));
  await page.evaluate(() => MundoVivo.passWeek(()=>6));
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.week===2, 'semana 2 rolada');
  ok(s.chronicle.find(w=>w.week===2).entries.find(x=>x.name.startsWith('Barões')).text.includes('Barões Químicos'), 'frase genérica com {faccao} preenchido');
  ok(await page.isEnabled('#btnUndo'), 'botão desfazer habilitado');
  await page.click('#btnUndo');
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.week===1, 'voltou para semana 1');
  ok(JSON.stringify(s.factions.map(f=>f.progress))===before, 'relógios restaurados '+before);
  ok(!s.chronicle.some(w=>w.week===2), 'crônica da semana 2 removida');
  ok(!(await page.isEnabled('#btnUndo')), 'desfazer só uma vez (botão desabilitado)');

  console.log('6. Relógio cheio → conclusão');
  await page.evaluate(() => MundoVivo.passWeek(()=>6)); // Zaun 2+6=8 → 3/4 ... todos +1
  await page.evaluate(() => MundoVivo.passWeek(()=>6)); // Zaun 4/4
  s = await page.evaluate(() => MundoVivo.getState());
  const z = s.factions[3];
  ok(z.progress===4 && z.pendingCompletion, 'Zaun concluiu (4/4, aguardando decisão)');
  ok(z.completed.length===1, 'objetivo registrado como concluído');
  ok(await page.locator('.card.done').count()===1, 'cartão destacado');
  ok(s.chronicle.find(w=>w.week===3).entries.some(x=>x.type==='conclusao'), 'conclusão na crônica');
  await page.evaluate(() => MundoVivo.passWeek(()=>6));
  s = await page.evaluate(() => MundoVivo.getState());
  ok(!s.chronicle.find(w=>w.week===4).entries.some(x=>x.name.startsWith('Barões') && x.type==='roll'), 'facção concluída não rola até a decisão');
  // a conclusão pergunta se a facção tomou alguma região; aqui respondemos que não
  ok(await page.isVisible('.modal') && (await page.textContent('.modal h2')).includes('concluiu'), 'pergunta se tomou alguma região');
  await page.click('.modal [data-close]');
  await page.click('.card.done [data-act=newgoal]');
  await page.fill('.modal input[name=objective]', 'Comprar um assento no Conselho de Piltover');
  await page.click('.modal button[type=submit]');
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.factions[3].progress===0 && !s.factions[3].pendingCompletion && s.factions[3].objective.startsWith('Comprar'), 'novo objetivo, relógio zerado');

  console.log('7. Interferência pela interface');
  await page.locator('.card', {hasText:'Rosa Negra'}).locator('[data-act=minus]').click();
  await page.fill('.modal input[name=amount]', '10');
  await page.fill('.modal textarea[name=reason]', 'Os heróis expuseram um agente no baile');
  await page.click('.modal button[type=submit]');
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.factions[1].progress===0, 'segmentos removidos, mínimo 0');
  const pend = s.chronicle.find(w=>w.week===s.week+1);
  ok(pend && pend.entries.some(x=>x.type==='manual' && x.text.includes('expuseram')), 'motivo registrado na semana em andamento');

  console.log('8. Editar texto da crônica e copiar resumo');
  const firstEdit = page.locator('[data-act=editentry]').first();
  await firstEdit.click();
  await page.locator('[data-edit-text]').fill('Texto reescrito pelo mestre.');
  await page.locator('[data-act=saveentry]').click();
  s = await page.evaluate(() => MundoVivo.getState());
  ok(s.chronicle.some(w=>w.entries.some(x=>x.text==='Texto reescrito pelo mestre.')), 'texto editado salvo');
  const sum = await page.evaluate(() => MundoVivo.weekSummary(1));
  ok(sum.includes('Semana 1') && sum.includes('1d6 1 + 4 = 5'), 'resumo da semana 1 tem rolagens');
  console.log(sum.split('\n').slice(0,4).map(l=>'      '+l).join('\n'));

  console.log('9. Persistência (recarregar)');
  const snapBefore = await page.evaluate(() => JSON.stringify(MundoVivo.getState()));
  await page.reload();
  const snapAfter = await page.evaluate(() => JSON.stringify(MundoVivo.getState()));
  ok(snapBefore===snapAfter, 'estado idêntico após recarregar');

  console.log('10. Exportar → Importar');
  const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#btnExport')]);
  const out = TMP + '/export.json';
  await dl.saveAs(out);
  ok(/mundo-vivo-semana-\d+/.test(dl.suggestedFilename()), 'nome do arquivo: '+dl.suggestedFilename());
  await page.click('#btnReset');
  ok((await page.evaluate(()=>MundoVivo.getState())).factions.length===0, 'mundo zerado');
  await page.setInputFiles('#fileImport', out);
  await page.waitForFunction(() => MundoVivo.getState().factions.length===4);
  const imported = await page.evaluate(() => JSON.stringify(MundoVivo.getState()));
  const a = JSON.parse(snapBefore), c = JSON.parse(imported);
  ok(JSON.stringify(a.factions)===JSON.stringify(c.factions) && JSON.stringify(a.chronicle)===JSON.stringify(c.chronicle) && a.week===c.week, 'facções, crônica e semana idênticas após importar');
  ok(c.undo !== undefined, 'desfazer preservado: '+(!!c.undo));

  console.log('11. Importações inválidas recusadas');
  let k=0;
  for (const [content, label] of [['{nao é json', 'JSON quebrado'], ['{"week":3}', 'sem factions'], ['{"factions":[{"color":"#fff"}]}', 'facção sem nome']]) {
    const bad = TMP + '/bad'+(k++)+'.json'; fs.writeFileSync(bad, content);
    await page.setInputFiles('#fileImport', bad);
    await page.waitForTimeout(150);
    const t = await page.textContent('#toast');
    const still = await page.evaluate(()=>MundoVivo.getState().factions.length);
    ok(t.includes('recusada') && still===4, label+' → "'+t+'"');
  }
  const xss = await page.evaluate(() => { const st = MundoVivo.importText('{"factions":[{"name":"<img src=x onerror=alert(1)>","strength":99,"clockSize":7,"progress":-3}]}'); return st.factions[0]; });
  ok(xss.strength===5 && xss.clockSize===6 && xss.progress===0, 'valores fora da faixa normalizados');

  console.log('12. Celular');
  const m = await browser.newPage({ viewport: { width: 390, height: 844 } });
  m.on('pageerror', e => errors.push(e.message));
  await m.goto('file://' + path);
  await m.evaluate(()=>MundoVivo.setState(MundoVivo.exampleState()));
  await m.evaluate(()=>MundoVivo.passWeek());
  const sw = await m.evaluate(()=>document.documentElement.scrollWidth);
  ok(sw<=390, 'sem rolagem horizontal ('+sw+'px)');
  await m.screenshot({ path: TMP + '/mobile.png', fullPage: false });
  await m.click('#tabs [data-tab=chron]');
  await m.screenshot({ path: TMP + '/mobile-chron.png' });
  await page.setViewportSize({width:1300,height:900});
  await page.screenshot({ path: TMP + '/desktop.png' });

  ok(errors.length===0, 'nenhum erro de JavaScript '+errors.join(' | '));
  console.log(`\n${pass} ok, ${fail} falhas`);
  await browser.close();
  process.exit(fail?1:0);
})();
