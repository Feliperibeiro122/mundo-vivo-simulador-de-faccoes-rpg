# Mundo Vivo — simulador de facções para RPG de mesa

Faz o mundo da campanha avançar sozinho entre as sessões. É um único arquivo HTML, sem servidor, sem build e sem bibliotecas externas.

## Como usar

1. Baixe `mundo-vivo.html` e abra com dois cliques.
2. Clique em **Carregar exemplo** (4 facções de Runeterra) ou crie as suas em **＋ Nova facção**.
3. Entre as sessões, clique em **🎲 Passar uma semana**: cada facção ativa rola 1d6 + força.
   - 5 ou menos: revés (−1 segmento, mínimo 0)
   - 6 a 7: nada muda
   - 8 a 10: avança 1 segmento
   - 11 ou mais: avança 2 segmentos
4. Relógio cheio: o objetivo é marcado como concluído e você escolhe um novo objetivo ou encerra a facção.
5. Use **− / ＋ Segmento** para registrar a interferência dos jogadores, com o motivo indo para a crônica.
6. **Desfazer semana** reverte a última rolagem. A crônica permite editar textos e copiar o resumo de cada semana.
7. Na aba **NPCs**, crie personagens ligados (ou não) a uma facção, com cargo, região, objetivo, segredo oculto, jeito de falar, atitude com o grupo, status e anotações. **🎲 NPC rápido** sorteia nome, jeito de falar e objetivo. Use o botão 👥 numa entrada da crônica para marcar quais NPCs participaram; o histórico aparece na ficha de cada um.
8. Na aba **Mapa**, envie suas próprias imagens (PNG, JPG ou WebP; acima de 4096 px no maior lado são reduzidas). Com **📍 Adicionar marcador**, clique no mapa para criar uma região; arraste um marcador para movê-lo e clique nele para ver descrição, controle e NPCs. Zoom pela roda do mouse, pelos botões ou com dois dedos.
9. Quando uma facção conclui um objetivo, o app pergunta se ela tomou alguma região. Toda mudança de controle entra na crônica, e **Desfazer semana** também a desfaz.
10. Na aba **Ganchos**, escolha uma semana e clique em **🎣 Gerar ganchos**: o app cria 3 sugestões (gancho, complicação e consequência se ignorarem) a partir dos acontecimentos, usando NPCs livres e regiões quando existem. Guarde, edite, sorteie outra ou descarte cada sugestão; crie seus próprios modelos em **Meus modelos**. Marcar um gancho como resolvido ou ignorado sugere −1 ou +1 no relógio da facção, aplicado só com confirmação. **📋 Copiar resumo da semana** copia um texto completo (com segredos dos NPCs) pronto para colar numa IA ou nas suas notas.
11. Na aba **Fios soltos**, anote promessas, mistérios, dívidas, ameaças e pistas em aberto (só o título é obrigatório). Cada fio conta as semanas desde que foi mexido pela última vez (**✋ Mexemos nisso** zera) e fica destacado depois de 4 semanas parado (configurável). Fios com prazo perguntam, quando vencem, se a consequência acontece: aplicar (vai para a crônica), adiar ou ignorar. Ganchos podem virar fios, e fios parados podem gerar ganchos.
12. Na aba **Boatos**, gere o que os jogadores ouvem sobre a semana. Cada boato tem um grau (verdadeiro, exagerado ou falso) que só você vê. Edite, mude o grau, sorteie outro, aprove ou descarte; cole vários de uma vez (um por linha, com [verdadeiro], [exagerado] ou [falso]); e escreva boatos próprios para cada frase de avanço ou revés das facções em **💬 Boatos das frases**. **🍺 Tela dos jogadores** abre um quadro de taverna só com os boatos aprovados, para compartilhar no Discord ou no OBS.
13. Na aba **Painel**, anote cada sessão (número, data, título, "O que aconteceu", "Decisões dos jogadores", "Para a próxima" e texto livre, com salvamento automático e busca em todas as sessões). Cadastre o grupo fixo uma vez e controle o combate: iniciativa por 1d20 puro (sem bônus), empates desempatados por novo sorteio, PV com dano e cura, condições que expiram sozinhas, derrotados pulados e desfazer turno. Ao encerrar, o resumo do combate vai para as anotações. O gerador de nomes tem estilos prontos (inclusive Runeterra) e listas próprias.
14. Na aba **Músicas**, guarde links por clima (tags como taverna, tensão, perseguição, boss; crie as suas), com nota, "testada" e favoritas. Uma música pode ser o tema de uma facção ou região. Monte a trilha de cada sessão em cenas, copie os comandos do seu bot (uma linha `!play link` por música, por cena ou pela trilha inteira) e use **🎲 Sortear por clima** para escolher uma música na hora, priorizando as testadas.
15. Na aba **Teia**, monte um quadro de relações entre personagens, facções, regiões, objetos e mistérios. **⇩ Importar do Mundo Vivo** traz NPCs, facções e regiões como nós ligados ao original (renomear lá atualiza o nó; excluir deixa o nó marcado "(removido)"). Crie fios arrastando de um nó a outro ou tocando em dois nós, com rótulo, tipo, direção e público ou secreto. Há duas visões: a teia livre, que se organiza sozinha, e o modo teia, com o nó escolhido no centro e os outros em anéis. O **👁 Modo jogadores** esconde o que é secreto, e dá para abrir uma tela limpa ou exportar PNG.

Os dados ficam no `localStorage` do navegador e as imagens dos mapas no IndexedDB; use **Exportar JSON** / **Importar JSON** para fazer backup ou trocar de aparelho (o JSON inclui as imagens).

## Testes

`tests/test.js` testa a rolagem, o desfazer, a importação/exportação e o layout no celular; `tests/test-npcs.js` testa o módulo de NPCs e a compatibilidade com backups antigos; `tests/test-mapa.js` testa mapas, regiões, marcadores, zoom e o backup com imagens; `tests/test-ganchos.js` testa a geração de ganchos, os modelos, o efeito nos relógios e o resumo da semana; `tests/test-fios.js` testa os fios soltos, os prazos e o desfazer; `tests/test-boatos.js` testa a geração, a colagem, a aprovação e a tela dos jogadores; `tests/test-painel.js` testa as anotações, a iniciativa e o gerador de nomes; `tests/test-musicas.js` testa a biblioteca, as trilhas, os comandos e o sorteio; `tests/test-teia.js` testa a importação, os fios, as duas visões, o modo jogadores e o PNG. Ambos usam Playwright:

```bash
npm install playwright && npx playwright install chromium
node tests/test.js
node tests/test-npcs.js
node tests/test-mapa.js
node tests/test-ganchos.js
node tests/test-fios.js
node tests/test-boatos.js
node tests/test-painel.js
node tests/test-musicas.js
node tests/test-teia.js
```
