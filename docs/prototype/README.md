# Protótipo visual — Sound Wrapped 2026

Abra [`wrapped.html`](./wrapped.html) em qualquer navegador (é um arquivo único, sem build e sem rede).

## O que testar

- **Banner no topo da home**: aparece acima do formulário, com o CTA “Abrir retrospectiva”. O × oculta o banner e deixa um atalho “Wrapped 2026” no canto inferior esquerdo.
- **Progressão automática**: ao abrir, os 17 slides avançam sozinhos (estilo stories), com barras de progresso animadas no topo. Botão **Pausar/Retomar**, toque no centro do card ou `Espaço` controla a reprodução; ao chegar ao card final ela para e o botão vira **Reouvir** (o link “Reouvir ↺” no card também reinicia).
- **Navegação**: setas do teclado (`←` / `→`), botões Anterior/Próximo, toque nas laterais do story (e no centro para pausar/retomar), swipe no mobile, segmentos de progresso clicáveis e `Esc` para fechar.
- **Som (ligado por padrão, mix equilibrado)**: ao abrir pelo banner (um clique), a trilha ambiente já começa — uma síntese em loop no próprio navegador (Web Audio, sem arquivos externos): pads suaves com filtro passa-baixa, delay e sinos esparsos (atenuados para `0.72` para não encobrir os efeitos). As animações têm efeitos presentes e discretos: um *whoosh* a cada troca de slide, *ticks* curtos em escala ascendente durante a contagem dos números, um brilho quando o count-up termina e um acorde no card final. O botão **Som** desliga/religa tudo; a escolha fica só em memória (não é persistida). Ao fechar o Wrapped o áudio para; ao reabrir, volta ligado, a menos que você tenha desligado antes. Em link direto (`#wrapped`/`?wrapped`), se o navegador bloquear o autoplay, o primeiro toque ou tecla libera o som. A aba em segundo plano suspende o áudio, e navegadores sem Web Audio mostram um aviso.
- **Slides (17)**: capa → total até hoje → artista do ano → top 5 artistas → música do ano → top 5 músicas → meses → mapa de escuta (calor por dia × hora + turnos + picos + dia favorito) → curiosidades (bento enxuto com 5 números) → **7 slides individuais de estatísticas engraçadas** (abertura e encerramento, loop do dia, encontros de uma noite, insônia certificada, compromisso × caso passageiro, o surto, a virada) → card final.
- **Menu `demo ▾` e fluxos de borda**: o badge `demo ▾` no cabeçalho do Wrapped permite simular **carregamento em 4 blocos**, **pausa 429 (`Retry-After`)**, **pedido de usuário (link direto)**, **resumo parcial (truncado)**, **perfil privado (erro 17)** e **sem scrobbles no ano**. Limpar o campo de usuário na home antes de clicar em “Abrir retrospectiva” também abre o passo de pedido de usuário.
- **Movimento**: entrada em cascata dos elementos, barras/colunas/heatmap crescendo, anéis e vinil girando, marquee do artista. Com `prefers-reduced-motion: reduce`, os slides começam pausados, os valores finais aparecem direto e os efeitos sonoros de animação não tocam. No protótipo, o progresso atualiza só o segmento ativo, o count-up roda a ~30 fps, blur/sombras decorativos são reduzidos no mobile, `will-change` fica só no vinil/marquee e animações CSS + rAF pausam com a aba oculta.
- **Card final**: alinhado ao `CapsuleCard` real (`Data from Last.fm`, URL do site e linha `last.fm/user/...`), com swatches de cor sincronizados com a home e toggle **Mostrar usuário**. Os botões “Baixar PNG” e “Compartilhar” exibem um aviso — no protótipo não há exportação real.
- **Formulário**: campos e cartões de período atualizam a prévia da home (padrão em “Mês atual”); “Gerar cápsula” mostra um aviso.
- **Cores do card** (na home e no card final): os swatches trocam o accent do preview de forma sincronizada.
- `#wrapped` ou `?wrapped` na URL abre a retrospectiva direto.
- **Mobile**: testado em 390×844, 412×915, 360×740, 375×667 e 360×640; telas curtas usam um layout compacto para manter tudo dentro do card.

## Observações

- Dados **fictícios**: usuário `@ranieeery`, 18.742 scrobbles de 1º jan a 18 dez de 2026. Números derivados são consistentes entre si (ex.: 1.021 h ≈ 42 dias inteiros; 23h = 24,6% dos scrobbles; noite 18–23h = 65%; domingo = 18,4%).
- As **estatísticas engraçadas** também usam dados de exemplo coerentes com o restante (agora em 7 slides individuais): primeiro play em 1 jan 00:03 (`Weird Fishes/Arpeggi`) e último em 18 dez 23:58 (`Space Song`); 9 plays de `Weird Fishes/Arpeggi` em 14 set; 412 artistas com um único scrobble (`Encontros de uma noite`); madrugada (0h–5h) = 11% dos plays, com pico às 0h; Lorde com 38 plays só em julho; julho +35% acima da média proporcional até 18 dez e 96 plays em 14 jul; Phoebe Bridgers com 418 plays no Q1 e zero no Q4.
- O **mapa de escuta** é uma grade real de 7 dias da semana × 24 horas, com pesos de exemplo; os totais de turno e de horário de pico saem desses mesmos pesos.
- A fonte Geist/Geist Mono está embutida em base64 para o arquivo funcionar offline.
- O visual segue os tokens do app (`#0f0f10`, `#171719`, `#212121`, Ember `#F06848` etc.); cada slide usa um accent curado da paleta do card.
- Nada é persistido (nem o dismiss do banner, nem o estado do som), consistente com a política do projeto. O som abre ligado por padrão; se a pessoa desligar, a preferência vale só até recarregar a página.

## Capturas

> Nota: as capturas abaixo registram a versão inicial de 11 slides (antes da separação das estatísticas engraçadas em 7 slides individuais e do menu `demo ▾`).

| Arquivo | Tela |
| --- | --- |
| `screenshots/01-home-banner.png` | Home com o banner no topo |
| `screenshots/02-cover.png` | Capa (“Seu ano em música”) |
| `screenshots/03-total.png` | Total do ano com ondas e 2×2 de destaques |
| `screenshots/04-artist-of-year.png` | Artista do ano com presença mês a mês |
| `screenshots/05-top-artists.png` | Top 5 artistas |
| `screenshots/06-track-of-year.png` | Música do ano |
| `screenshots/07-top-tracks.png` | Top 5 músicas |
| `screenshots/08-months.png` | Meses (pico em julho) |
| `screenshots/09-heatmap.png` | Mapa de escuta por dia × hora, turnos e picos |
| `screenshots/10-curiosities.png` | Curiosidades em grade estilo bento |
| `screenshots/11-fun-stats.png` | Estatísticas engraçadas (abertura/encerramento, loop do dia, insônia, relacionamento sério, o surto e a virada) |
| `screenshots/12-final-card.png` | Card final + exportação |

A análise de viabilidade e o plano de implementação estão em [`../WRAPPED.md`](../WRAPPED.md).
