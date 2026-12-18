# Sound Wrapped — viabilidade e desenho da feature

Status: **protótipo visual pronto** (`docs/prototype/wrapped.html`).
Escopo: retrospectiva sazonal do ano, **disponível no fim do ano até 15 de janeiro** (de 1º jan até hoje em dezembro; entre 1º e 15 jan exibe o ano anterior completo, 1 jan – 31 dez), com entrada por um **banner no topo da home** (sem novo botão no formulário).

## Veredito

**É viável**, mantendo o modelo de privacidade (nada persistido além de idioma e tema), se o ano for buscado em **4 blocos trimestrais** (cada um com no máximo 92 dias, dentro do limite atual de 95 dias) e se o **rate limit do proxy** ganhar um orçamento próprio para o Wrapped (detalhado abaixo). O custo principal é **tempo de busca** em perfis muito pesados; o desenho mantém progresso, cancelamento e resultado parcial explícito.

| Ponto | Hoje | Wrapped |
| --- | --- | --- |
| Janela máxima | 3 meses de calendário / 95 dias no proxy | 1º jan → hoje, em 4 blocos trimestrais |
| Fonte dos dados | `user.getRecentTracks` paginado | O mesmo, agora guardando `uts` (timestamp) por scrobble |
| Páginas por bloco | até 250 (50 mil scrobbles) | Mesmo limite por bloco → até ~200 mil scrobbles/ano |
| Rate limit do proxy | 180 req/min por IP (calibrado p/ 3 meses) | Orçamento próprio p/ Wrapped (ex.: 900/min) + `Retry-After` |
| Tempo ouvido | top 50 `track.getInfo` + fallback 3,5 min | Reutiliza a mesma estimativa |
| Persistência | idioma (cookie) + tema (`localStorage`) | Igual; dados do Wrapped só em memória |
| Entrada | formulário | **Banner no topo** + página/overlay do Wrapped |

## Por que trimestres

`app/api/lastfm/route.ts` já rejeita intervalos acima de `95 * 86_400` segundos e páginas acima de 250. Em vez de afrouxar a segurança do proxy:

- Q1 (1 jan–31 mar), Q2 (1 abr–30 jun), Q3 (1 jul–30 set), Q4 (1 out–hoje).
- Em ano bissexto o maior trimestre tem 92 dias (≤ 95).
- Cada bloco tem seu próprio `totalPages` e respeita o teto de 250 páginas.
- Blocos já fechados entram no cache de CDN atual (`s-maxage=3600` para `to` com mais de 1 h); o bloco corrente usa o bucket de 5 min.

A data de início é `max(1º jan local, data de registro no Last.fm)`. O intervalo é calculado no fuso do visitante (como o “mês atual” já faz).

## Restrição crítica: rate limit do proxy

`app/api/lastfm/route.ts` limita **180 requisições por minuto por IP**. Esse número foi calibrado para o teto atual de 3 meses (~176 chamadas no pior caso). O orçamento de um Wrapped é:

```text
1 (user.getInfo) + páginas + até 50 (track.getInfo)
```

Com 200 scrobbles/página, 180 chamadas só cobrem **~25,8 mil scrobbles** (1 + 129 páginas + 50 durações). Como a 150 ms o limite é atingido em ~27 s e a 200 ms em ~36 s, a janela de 60 s ainda não resetou; `withRetries` tenta de novo por ~5 s e desiste antes do reset. Resultado: **perfis acima de ~26 mil scrobbles/ano falhariam com o limite atual**. O perfil de exemplo (18,7 mil, ~148 chamadas) passa, mas com pouca folga.

Solução recomendada:

1. **Orçamento próprio para o Wrapped.** Extrair o handler do proxy para um módulo compartilhado e expor `/api/lastfm/wrapped` (ou um escopo validado no mesmo handler) com limite de ~900 req/min por IP — ainda um teto fechado, mas com folga para o pacer de 5 req/s (300/min) e retries. A rota normal continua em 180/min. Mesma allowlist, validação, User-Agent e cache.
2. **Respeitar `Retry-After` como rede de segurança.** O proxy já devolve `Retry-After` no 429, mas `callProxy`/`withRetries` o ignoram. Propagar `retryAfterSeconds` no `LastfmError` e, no Wrapped, aguardar a janela e retomar mostrando “Aguardando janela de requisições…”. Isso também cobre 429 vindos do próprio Last.fm.
3. **Pacer de 200 ms** no Wrapped (5 req/s, diretriz do Last.fm), em vez dos 150 ms atuais.

> **Atenção em produção (limite global por `LASTFM_API_KEY`):** o rate limiter em `lib/apiSecurity.ts` é em memória por instância serverless e protege por IP, mas o gargalo real com múltiplos usuários simultâneos é o limite que o **próprio Last.fm aplica à chave de API (~5 req/s globais)**. Por isso, o tratamento de `Retry-After` + backoff é obrigatório mesmo com a rota dedicada de ~900 req/min por IP.

Sem o item 1, o item 2 ainda torna o Wrapped viável, mas com pausas de ~20–25 s por janela: 50 mil scrobbles ≈ 1 pausa; 100 mil ≈ 2–3 pausas (~3 min no total); 200 mil ≈ 5 pausas (~5 min).

## Estimativa de custo

Premissas: 200 scrobbles/página, 4 blocos, pacer de **200 ms** (5 req/s, alinhado à diretriz do Last.fm) e 50 `track.getInfo`.

| Perfil no ano | Páginas | Chamadas totais* | Tempo mínimo de pacer | Observação |
| ---: | ---: | ---: | ---: | --- |
| 18.742 scrobbles (demo) | ~96 | ~150 | ~30 s | normal |
| 50.000 | 250 | ~305 | ~60 s | aceitável com progresso |
| 100.000 | 500 | ~555 | ~2 min | pesado; avisar no início |
| 200.000 | 1.000 | ~1.055 | ~3,5 min | teto prático antes de truncar |

\* 1 `user.getInfo` + páginas + até 50 durações, assumindo o orçamento dedicado de ~900 req/min. Sem ele, some as pausas de janela descritas acima. O pacer atual do app é 150 ms; para o Wrapped vale usar 200 ms por ser uma varredura longa.

No plano Hobby (1 milhão de invocações/mês), ~150 chamadas por Wrapped dão ~6,6 mil retrospectivas/mês. Para uso pessoal, folgado. O tempo é o limitante real, não o custo.

## Dados e estatísticas

O payload do Last.fm já traz `date.uts`; hoje `parseScrobbles` descarta essa informação. Para o Wrapped:

1. Adicionar `uts?: number` a `Scrobble` e preenchê-lo no parse.
2. Novo agregador (`lib/wrapped.ts`) a partir de todos os scrobbles do ano:
   - total de scrobbles, artistas e faixas únicas, artistas ouvidos uma única vez;
   - top artistas / top faixas (reutiliza `aggregateScrobbles`);
   - distribuição por mês, mês de pico e comparação com a média mensal;
   - média diária (scrobbles/dia e tempo/dia), dias com música e dias em silêncio;
   - matriz 7 dias × 24 horas no fuso local: hora de ouro, dia favorito, share por turno (madrugada/manhã/tarde/noite) e top 4 horários;
   - maior sequência de dias consecutivos com scrobble;
   - primeiro scrobble do ano e faixa mais repetida.
3. Tempo ouvido: reutilizar `estimateListeningTime` (top 50 durações + fallback).
4. Capa do artista e Top 5: reutilizar `resolveArtistImage` (Deezer) para o artista #1 e os demais do Top 5 (4 chamadas extras cacheadas), usando **arte geométrica determinística** parecida com o protótipo como fallback quando não houver foto.

**Fora do MVP:** gêneros, “personalidade” via tags, comparação com o ano anterior e “artistas descobertos” no sentido estrito (exigiria histórico além de 1º jan). Hábitos por horário/dia já entregam uma leitura de personalidade sem nenhuma chamada extra.

### Limitações e janela sazonal a tratar na UI

- **Janela sazonal (até 15 de janeiro):** exibir o banner/Wrapped no fim do ano até 15 de janeiro. Em dezembro, usar o ano corrente (`1 jan – hoje`); entre 1º e 15 de janeiro, fechar automaticamente para o ano anterior (`1 jan – 31 dez`), evitando estados degenerados de meses futuros ou Q4 vazio.
- **Perfil privado** (erro 17) e **sem scrobbles no ano**: mensagens já existentes.
- **Muito pesado**: `fetchAllScrobbles` hoje trunca silenciosamente em 250 páginas/bloco. No Wrapped, expor `truncated` e mostrar “resumo parcial” em vez de fingir total exato.
- **Ano em andamento vs. ano fechado (pós-01/01):** textos em dezembro sempre com “até hoje” e intervalo visível (ex.: “1 jan – 18 dez 2026”); nunca prometer “ano fechado” antes de 1º de janeiro. Frases de encerramento (*“último play”*, *“seguiu tocando até os últimos minutos de dezembro”*, *“terminou o ano sem dar um único play”*) só entram após **01/01** (janela de 1º a 15 de janeiro); durante dezembro, usar redação de ano em andamento (*“play mais recente”*, *“e o ano ainda segue tocando”*, *“zerou no Q4 até agora”*).
- **Registro após 1º jan**: iniciar no registro e rotular “desde {data}”; se não houver scrobble, estado vazio.
- **Now playing** continua ignorado; alterações retroativas em blocos fechados podem levar até 1 h para aparecer (cache).

## Fluxo e UI

1. **Banner no topo da home** (acima do formulário, dentro do `main`): eyebrow “Sound Wrapped · 2026”, título, subtítulo, CTA “Abrir retrospectiva” e um botão × para ocultar (só em memória; reaparece no F5, sem nova persistência). No desktop, um pequeno empilhamento de cards ilustra a feature; no mobile, o banner vira uma faixa compacta.
2. CTA leva para a experiência do Wrapped — no protótipo, um overlay full-screen; na implementação, recomendo a rota `/[locale]/wrapped` (link compartilhável, metadata/OG próprios) com o mesmo visual de story. O botão “Fechar” volta para a home.
3. **Estado inicial** (disponível via menu `demo ▾` no protótipo e automaticamente se o campo de usuário estiver vazio): campo de usuário (prefill a partir da sessão em memória do estúdio, se houver) + “Gerar retrospectiva”.
4. **Carregando**: barras de progresso do Wrapped + “Buscando 2026 · bloco 2 de 4 · página 12 de 96” + aviso de `Retry-After` quando houver 429 + Cancelar (`AbortController`).
5. **Slides** (9:16, progressão automática estilo stories, **17 no protótipo**): capa → total até hoje (com horas, dias inteiros, médias e dias em silêncio) → artista do ano (com presença mês a mês) → top 5 artistas (foto via Deezer + arte geométrica de fallback) → música do ano → top 5 músicas → meses (gráfico de colunas com pico destacado e média proporcional) → **mapa de escuta** (calor 7 dias × 24 horas + turnos + horários de pico + dia favorito) → **curiosidades** (bento enxuto com 5 números sem repetir o slide de Total: maior sequência em destaque + artistas diferentes + faixas diferentes + % de dias com música + dias em silêncio) → **7 slides individuais de estatísticas engraçadas** (1. abertura e encerramento, 2. loop do dia, 3. encontros de uma noite, 4. insônia certificada, 5. compromisso × caso passageiro, 6. o surto, 7. a virada) → card final.
6. **Card final**: reutiliza diretamente o `CapsuleCard` / `renderCardToBlob` com o período do Wrapped (`1 jan – 18 dez 2026` / `2026`), mantendo `Data from Last.fm`, URL do site, toggle de mostrar/ocultar usuário e seletor de cor sincronizado com a home (sem faixa extra de métricas fora do `CapsuleCard`).
7. **Troca de idioma**: guardar o estado em store em memória (como `studioSession`), sem refazer chamadas ao Last.fm.

Ritmo e acessibilidade: barras de progresso animadas (uma por slide), pausa/retomada por botão, toque no centro do card ou `Espaço`, parada automática no card final com ação “Reouvir”, navegação por setas, `Esc` para fechar, focus trap no modal, região `aria-live` dedicada, botões Anterior/Próximo, segmentos de progresso focáveis, `aria-label` por slide, swipe no mobile e respeito a `prefers-reduced-motion` (começa pausado e sem animações).

Som e efeitos (recomendação): **ligados por padrão e discretos**, com botão “Som” no topo para desligar. No protótipo a trilha é **sintetizada no navegador via Web Audio** (pads em Dmaj9/Bm9/Gmaj7/A6/9, filtro passa-baixa, delay e sinos; loop suave, fade de 1,4 s, sem arquivo nem custo de licença). Efeitos curtos acompanham as animações com mix equilibrado (pads atenuados para `0.72` e SFX em destaque): *whoosh* na troca de slide, **ticks curtos em escala ascendente durante o count-up** (a cada ~45 ms, acompanhando os números que sobem), brilho ao fim do count-up e acorde no card final. O áudio nasce de um gesto: abrir pelo banner já é o clique que inicia; em link direto, se o navegador bloquear o autoplay, o primeiro toque ou tecla libera. Ao fechar o Wrapped o áudio para e a preferência de mudo fica só em memória; ao reabrir, volta ligado, a menos que a pessoa tenha desligado antes. Trocar de aba suspende o áudio e pausa as animações CSS/rAF. Para produção, as opções são: (a) manter a síntese Web Audio e os efeitos gerados, sem arquivos nem direitos; ou (b) usar um loop instrumental CC0/royalty-free ou composto sob medida + SFX licenciados, carregados sob demanda. Em ambos os casos: volume baixo, nada de autoplay fora do gesto, preferência não persistida e `prefers-reduced-motion` desliga as animações e os efeitos sonoros de animação sem impedir a trilha.

## Perguntas de implementação

### A pessoa digita o usuário do Last.fm antes ou depois de abrir?

**Antes, com fallback depois.** O caminho principal reaproveita o campo de usuário que já existe na home:

1. A pessoa informa o usuário no estúdio (ou ele já está preenchido pela sessão em memória do app).
2. O banner do Wrapped aparece/ativa com o CTA; ao clicar, o Wrapped já sabe qual perfil buscar e entra direto no carregamento.
3. Se o CTA for clicado sem usuário, não abrir um story vazio: mostrar um passo compacto “Qual seu Last.fm?” (ou levar o foco ao campo da home) antes de iniciar.
4. Em link direto (`/[locale]/wrapped`), sem usuário em memória, o mesmo campo vira o primeiro passo; ao confirmar, a busca começa e o story abre. Não redirecionar de volta para a home.

Por quê: o Wrapped depende de dados externos e pode demorar; pedir o usuário antes evita um loading sem sentido e mantém o fluxo atual da home. O usuário continua só em memória (nunca persistido); se mudar no estúdio, a sessão do Wrapped é descartada. O protótipo abre direto com dados de exemplo porque não tem rede nem busca — o usuário fictício `@ranieeery` e o período **1 jan–18 dez** permanecem fixos.

### As animações estão otimizadas?

Sim — as otimizações propostas já estão aplicadas no protótipo. O que ajuda:

- As animações CSS usam `transform` e `opacity` (compositor), não `top/left/width/height`.
- Animações contínuas (vinil, marquee, equalizador) só rodam no slide ativo; slides ocultos não animam.
- O `requestAnimationFrame` do progresso só roda com o Wrapped aberto e tocando; para em pausa, no card final, ao fechar e com a aba oculta.
- **Progresso**: `paintProgressBars()` escreve todos os segmentos só uma vez por troca de slide; o loop por frame atualiza apenas o preenchimento do segmento ativo (`drawProgress()`), que é o único que muda.
- **Count-up**: os números usam `tabular-nums` e o texto é atualizado a ~30 fps (não a cada frame), com duração de 720 ms; com `prefers-reduced-motion`, o valor final aparece direto.
- **Pintura no mobile**: os `filter: blur()` dos halos decorativos são removidos e as sombras grandes (card, pôster, vinil, capa, tiles, destaques) ficam mais curtas em telas ≤640 px; os gradientes já são suaves sem blur.
- **`will-change` seletivo**: só nos elementos com animação contínua (`.marquee-track` e `.track-vinyl` no slide ativo), nunca em todos os slides/camadas.
- **Aba oculta**: além de parar o rAF e suspender o áudio, a classe `tab-hidden` pausa as animações CSS (`animation-play-state: paused`).
- O heatmap tem 168 células, mas anima uma vez com `transform/opacity` via CSS; não há JS por célula.
- `prefers-reduced-motion` desliga animações e efeitos sonoros de animação, e os slides começam pausados.

O que ainda vale validar em produção: medir em aparelho Android real com DevTools > Performance (Lighthouse não mede bem fluidez de animação) e, se necessário, trocar halos por gradientes pré-renderizados.

### Estatísticas engraçadas (implementadas no protótipo)

Todas as 7 ideias já estão no protótipo como **7 slides individuais** (1 fato por story) e usam dados que o Wrapped já busca (ou derivam deles) sem chamadas extras:

1. **Abertura e encerramento**: primeiro e mais recente/último scrobble do ano — no exemplo, 1 jan 00:03 (`Weird Fishes/Arpeggi`) e 18 dez 23:58 (`Space Song`). Usa `uts`; o rótulo e a frase alternam conforme `isClosedYear` (em dezembro: *“play mais recente”* / *“e o ano ainda segue tocando”*; entre 1º e 15 jan: *“último play”* / *“seguiu tocando até os últimos minutos de dezembro”*).
2. **Repeat offender do dia ("loop do dia")**: faixa mais repetida em um único dia (não no ano) — no exemplo, `Weird Fishes/Arpeggi` 9 vezes em 14 set: "um relacionamento intenso de 24 h".
3. **Encontros de uma noite**: artistas com exatamente 1 scrobble no ano — no exemplo, 412 artistas (32% do catálogo ouvido).
4. **Insônia certificada**: participação dos plays entre 0h e 5h — no exemplo, 11% dos plays, com pico às 0h; derivada da matriz de horas (mesmo sem exibir o heatmap).
5. **Compromisso × caso passageiro**: top artista presente em 11/12 meses no exemplo (Radiohead) contra artista concentrado em um único mês (Lorde, 38 plays só em julho).
6. **O surto**: mês com maior desvio da média proporcional (+35% em julho até 18 dez) e dia mais caótico (14 jul, 96 plays).
7. **A virada**: artista mais ouvido no Q1 e zerado no Q4 — no exemplo, Phoebe Bridgers com 418 plays no Q1 e 0 no Q4 (em dezembro: *"zerou no Q4 até agora — nenhum play nessa reta final"*; após 01/01: *"você terminou o ano sem dar um único play"*, com redação neutra).

Evitar piadas que dependam de gênero, “guilty pleasure” ou “pulou a música”: o Last.fm não informa skip, gênero confiável ou intenção. O tom engraçado deve vir dos números e do intervalo, não de julgamento.

### A quantidade de chamadas para a API é muito grande?

Para o exemplo (18.742 scrobbles, 2026 até 18 dez): **96 páginas + 1 `user.getInfo` + até 50 `track.getInfo` ≈ 147 chamadas**. Não é uma chamada por dia nem por scrobble — é cerca de 1 chamada a cada 2,5 dias de escuta. O número é dominado pelas páginas de `user.getRecentTracks` (200 scrobbles por página, teto do Last.fm); os demais perfis estão na tabela “Estimativa de custo” acima.

O que torna isso viável:

- `limit=200` já é o máximo, e 4 blocos trimestrais respeitam o teto de 95 dias do proxy; o custo é uma varredura única por abertura do Wrapped, não uma chamada por dia ou por scrobble.
- O gargalo real hoje não é o número absoluto de chamadas, e sim o limite de **180 req/min por IP** do proxy: a 200 ms (5 req/s), 147 chamadas levam ~30 s, mas 250+ já estouram a janela e geram 429. Daí a rota dedicada com ~900 req/min e `Retry-After`.
- Durações: só as 50 mais ouvidas, e apenas faixas com 2+ plays entram além das 20 prioritárias — isso já economiza dezenas de chamadas.
- Cache CDN de 1 h para trimestres fechados e cache em memória de durações por 24 h; isso ajuda em reaberturas, mas a primeira abertura de cada pessoa ainda paga a varredura inteira.
- O mapa de escuta **não adiciona chamadas**: ele só reaproveita os timestamps (`uts`) dos scrobbles que já precisam ser baixados para o recorte personalizado 1 jan → hoje, os meses, o streak, os dias ouvidos, os artistas de uma única vez, os hábitos por horário/dia e as estatísticas engraçadas.

Conclusão: **não é um volume absurdo** para uma retrospectiva anual; é uma varredura pesada, porém limitada e cancelável. O ponto de atenção são perfis acima de ~26 mil scrobbles/ano no limite atual — exatamente o que a rota dedicada resolve.

### Sem o heatmap fica mais de boa?

**Para a carga da API, não muda nada.** O heatmap é só uma visualização local da matriz 7 × 24 montada com os mesmos timestamps (`uts`) que o Wrapped já busca em `user.getRecentTracks` para o período personalizado. Removê-lo economiza apenas o DOM/CSS de 168 células (uma animação de entrada via CSS), não uma única chamada ao Last.fm.

Para reduzir chamadas de verdade seria preciso abrir mão da varredura por timestamp e trocar o recorte por endpoints de período fixo (`user.getTopArtists` / `user.getTopTracks` com `period=12month` ou `overall` — que nem estão na allowlist atual do proxy e precisariam ser adicionados). Isso cairia para cerca de **2–4 chamadas** de topo (+ `user.getInfo`), ou até ~55 mantendo as 50 durações via `track.getInfo`. O problema: `12month` é uma janela móvel e `overall` é todo o histórico; nenhum dos dois reproduz “1 jan – 18 dez”, o total exato do ano, os meses, o streak, os dias ouvidos, a madrugada, o primeiro/último play, o loop do dia, o surto ou a virada. Ou seja, o heatmap é o último item que deveria sair: removê-lo sozinho não alivia a API, e o que realmente cortaria chamadas destruiria quase todo o Wrapped.

Se a preocupação for desempenho no cliente, o heatmap é barato: são 168 células estáticas, uma animação de entrada única com `transform/opacity` e zero JS por célula. O trabalho contínuo já foi reduzido com as otimizações acima (segmento ativo, count-up a ~30 fps, `will-change` seletivo, pausa com aba oculta e menos blur/sombra no mobile).

## Arquivos que a implementação tocaria

| Arquivo | Mudança |
| --- | --- |
| `lib/aggregate.ts` | `uts` em `Scrobble` + tipos do resumo anual |
| `lib/wrapped.ts` (novo) | blocos trimestrais, agregação anual, hábitos, streak, truncamento |
| `lib/lastfmClient.ts` | `parseScrobbles` com timestamp; `fetchWrapped` orquestrando blocos e durações |
| `lib/wrappedSession.ts` (novo) | estado em memória para troca de idioma |
| `components/WrappedBanner.tsx` (novo) | banner da home + dismiss em memória |
| `components/WrappedExperience.tsx` (novo) | slides, progresso, loading, erro, export |
| `app/[locale]/wrapped/page.tsx` (novo) | rota da retrospectiva (ou overlay na home) |
| `app/[locale]/page.tsx` | inserir o banner acima do `CapsuleStudio` |
| `app/api/lastfm/route.ts` → handler compartilhado | extrair a lógica para reutilizar em duas rotas com o mesmo contrato |
| `app/api/lastfm/wrapped/route.ts` (novo) | mesmo proxy/allowlist com orçamento próprio de rate limit (~900 req/min por IP) |
| `lib/lastfmClient.ts` (retry) | ler `Retry-After` do 429, propagar `retryAfterSeconds` e aguardar no Wrapped |
| `messages/*.json` | chaves do banner e do Wrapped nos 11 idiomas |
| `app/sitemap.ts` | incluir a rota `/wrapped` |
| `tests/` | blocos (bissexto/virada), agregação por mês/dia/hora, streak, privado, vazio, truncado, orçamento de rate limit |

`lib/httpCache.ts` e o teto de 95 dias/250 páginas por chamada permanecem intactos; o rate limit da rota existente continua em 180 req/min.

## Testes e aceite sugeridos

- Unitários: fatia trimestral em ano comum e bissexto (máx. 92 dias), início pós-registro, agregação por mês/dia/hora no fuso local, sequência máxima, contagens únicas, truncamento em 250 páginas/bloco.
- Integração com `fetch` mockado: 4 blocos, progresso agregado, cancelamento no meio, erro 17, ano vazio, duração fallback, 429 com `Retry-After` e orçamento da rota Wrapped.
- E2E: banner → Wrapped → slides por teclado/botões/swipe → card final 1080×1920; troca de idioma sem novas requisições; apenas cookie de idioma e chave de tema no storage; F5 perde o resultado e mantém idioma/tema.

## Protótipo

- Arquivo autocontido (Geist embutida, sem rede): `docs/prototype/wrapped.html`.
- Capturas da versão inicial de 11 slides (home + slides antes da separação das estatísticas engraçadas): `docs/prototype/screenshots/`.
- Dados de exemplo fictícios (usuário `@ranieeery` por padrão ou editável no campo da home/prompt, 2026 até 18 dez); o menu `demo ▾` permite simular carregamento, pausa 429, resumo parcial, perfil privado e ano vazio; os botões de exportação exibem um aviso de protótipo.
- Inclui progressão automática com pausa/retomada (inclusive por toque no centro do story), mapa de escuta, curiosidades em bento enxuto, 7 slides individuais de estatísticas engraçadas, card final alinhado ao `CapsuleCard` (com `Data from Last.fm`, toggle de usuário e seletor de cor sincronizado), layout compacto para celulares curtos, animações otimizadas (segmento ativo, count-up a ~30 fps, blur/sombras reduzidos no mobile, `will-change` seletivo, pausa com aba oculta) e som ligado por padrão com mix equilibrado (trilha + SFX sintetizados via Web Audio, com ticks ascendentes audíveis no count-up e botão para desligar).
