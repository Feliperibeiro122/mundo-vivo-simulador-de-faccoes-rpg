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

Os dados ficam no `localStorage` do navegador; use **Exportar JSON** / **Importar JSON** para fazer backup ou trocar de aparelho.

## Testes

`tests/test.js` testa a rolagem, o desfazer, a importação/exportação e o layout no celular com Playwright:

```bash
npm install playwright && npx playwright install chromium
node tests/test.js
```
