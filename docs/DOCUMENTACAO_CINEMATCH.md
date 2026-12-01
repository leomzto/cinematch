# CineMatch

## Documento de Requisitos do Sistema — Requisitos Funcionais e Não Funcionais

**Projeto:** CineMatch
**Tipo:** Aplicação de descoberta, avaliação e organização de filmes e séries
**Versão:** 1.0
**Data:** Novembro de 2026
**Status:** Documento consolidado para orientar o desenvolvimento

---

# 1. Visão geral do projeto

O CineMatch é uma aplicação para descobrir, avaliar, acompanhar e organizar filmes e séries. Sua experiência principal será inspirada na dinâmica do Tinder: o usuário recebe recomendações em cartões e interage com elas por meio de gestos ou botões.

A aplicação também terá recursos para gerenciamento de listas, acompanhamento de episódios, recomendações personalizadas, estatísticas, retrospectivas e sessões colaborativas para escolher filmes ou séries com outras pessoas.

O objetivo é centralizar a experiência cinematográfica do usuário, permitindo registrar o que assistiu, descobrir novas produções, acompanhar seu progresso e compreender seus próprios hábitos de consumo.

## 1.1. Objetivos principais

- Facilitar a descoberta de filmes e séries.
- Aprender continuamente as preferências do usuário.
- Permitir avaliações pessoais independentes das notas externas.
- Organizar conteúdos em listas e coleções personalizadas.
- Acompanhar o progresso de séries e episódios.
- Manter um histórico detalhado das atividades.
- Gerar recomendações relevantes e explicáveis.
- Oferecer estatísticas e retrospectivas pessoais.
- Permitir escolher conteúdos coletivamente por meio do modo Coop.
- Garantir persistência, segurança e integridade dos dados.

## 1.2. Público-alvo

Pessoas interessadas em assistir, descobrir, avaliar e organizar filmes e séries, independentemente da frequência com que consomem esse tipo de conteúdo.

## 1.3. Escopo e exclusões

O CineMatch será uma plataforma individual e colaborativa para descoberta e organização de conteúdo audiovisual.

Não fazem parte do escopo inicial:

- Rede social tradicional.
- Sistema de seguidores.
- Feed de publicações pessoais.
- Chat entre usuários.
- Perfis públicos com histórico completo de consumo.
- Reprodução ou hospedagem própria de filmes e séries.

O aplicativo poderá compartilhar links, coleções, recomendações e retrospectivas, sem transformar isso em uma rede social.

---

# 2. Organização dos módulos

O sistema será dividido em 12 módulos funcionais:

1. Descoberta e Swipe.
2. Detalhes de Filmes e Séries.
3. Minha Lista e Avaliações.
4. Busca e Filtros.
5. Coleções e Organização.
6. Histórico e Diário.
7. Sistema de Séries.
8. Recomendações.
9. Estatísticas e Retrospectiva.
10. Modo Coop — Cinema em Grupo.
11. Perfil e Configurações.
12. Notificações e Recursos Adicionais.

---

# 3. Requisitos funcionais

## 3.1. Módulo 1 — Descoberta e Swipe

### RF001 — Separação por categoria

A descoberta deverá permitir visualizar filmes e séries separadamente.

### RF002 — Sistema de cartões

Cada conteúdo será apresentado em um cartão contendo, principalmente, pôster, título, ano, gênero, nota externa e informações resumidas.

### RF003 — Gestos de interação

O usuário poderá interagir com os cartões por gestos:

- Deslizar para a esquerda: marcar como assistido e gostei.
- Deslizar para a direita: marcar como assistido e não gostei.
- Deslizar para cima: adicionar à Wishlist.
- Deslizar para baixo: pular o conteúdo sem alterar seu status.

Deverão existir botões equivalentes para dispositivos ou situações em que os gestos não sejam convenientes.

### RF004 — Modos de descoberta

A descoberta terá dois modos:

- **SMART ativado:** combina popularidade, aleatoriedade e preferências pessoais.
- **SMART desativado:** apresenta conteúdos aleatórios, sem considerar o perfil de gosto.

Os filtros selecionados pelo usuário continuarão funcionando nos dois modos.

### RF005 — Aprendizado do SMART

O sistema deverá aprender continuamente com notas, gêneros, atores, diretores, franquias, favoritos, Wishlist, histórico e interações.

### RF006 — Diversidade

O modo SMART deverá equilibrar conteúdos familiares com descobertas de estilos diferentes, sem exigir configuração manual de porcentagens.

### RF007 — Filtros da descoberta

Deverá permitir filtros combináveis por:

- Gêneros.
- Ano ou período de lançamento.
- Nota TMDB.
- Nota IMDb.
- Popularidade.
- País de origem.
- Classificação indicativa.
- Status de lançamento e produção.

Não haverá filtro de duração ou idioma diretamente na descoberta principal.

### RF008 — Preferência de gêneros

O usuário poderá escolher um ou mais gêneros para visualizar. Sem seleção, o catálogo deverá apresentar variedade.

### RF009 — Conteúdos futuros

O sistema poderá apresentar conteúdos anunciados, em produção ou com lançamento futuro, identificando claramente seus respectivos status e datas previstas.

Não deverá permitir marcar como assistido um conteúdo que ainda não foi lançado.

### RF010 — Reapresentação de conteúdos

- Conteúdos avaliados ou marcados como assistidos não deverão reaparecer normalmente na descoberta.
- Conteúdos pulados poderão retornar depois de um intervalo definido pelo sistema.
- Conteúdos removidos de Assistidos ou Wishlist poderão voltar a ser elegíveis.
- Conteúdos bloqueados pelo usuário não deverão aparecer.

### RF011 — Bloqueios

O usuário poderá bloquear títulos, pessoas e franquias, gerenciando esses bloqueios nas configurações.

### RF012 — Desfazer interação

Cada interação deverá ser registrada imediatamente e oferecer uma opção temporária de desfazer.

### RF013 — Carregamento de cartões

Ao acabar a quantidade de cartões disponíveis, o sistema deverá carregar mais automaticamente e oferecer atualização manual.

### RF014 — Ausência de resultados

Quando não houver resultados, o sistema deverá informar o motivo provável e sugerir ampliação ou alteração dos filtros, sem modificar as preferências automaticamente.

### RF015 — Avaliação após interação

Marcar um conteúdo como assistido não deverá exigir uma avaliação imediata por padrão. O usuário poderá avaliar posteriormente.

Haverá uma configuração para solicitar avaliação logo após marcar como assistido.

---

## 3.2. Módulo 2 — Detalhes de Filmes e Séries

### RF016 — Página de detalhes

Cada filme ou série terá uma página própria com informações completas.

### RF017 — Informações principais

A página deverá apresentar:

- Pôster e imagem de fundo.
- Título original.
- Título traduzido conforme idioma escolhido.
- Ano de lançamento.
- Sinopse.
- Gêneros.
- Nota TMDB e quantidade de votos.
- Informações de lançamento.

### RF018 — Informações complementares

Quando disponíveis, deverão ser exibidos:

- Duração.
- Classificação indicativa.
- Elenco e personagens.
- Diretor ou criadores.
- Trailer.
- Nota IMDb.
- Metascore.
- Rotten Tomatoes.
- Informações técnicas adicionais.
- Prêmios e indicações.

A interface deverá identificar a fonte de cada avaliação externa.

### RF019 — Elenco

Deverá apresentar inicialmente os principais integrantes do elenco, com foto, nome e personagem, permitindo expandir para a lista completa quando disponível.

### RF020 — Trailers

O aplicativo deverá permitir reproduzir trailers dentro da aplicação quando tecnicamente permitido, oferecendo abertura no YouTube como alternativa.

### RF021 — Sinopse expansível

A sinopse deverá aparecer resumida inicialmente, com opção para expandir e recolher.

### RF022 — Conteúdos relacionados

A página poderá apresentar conteúdos relacionados por:

- Franquia.
- Diretor ou criador.
- Elenco em comum.
- Similaridade temática.

### RF023 — Franquias

Quando existirem dados confiáveis, deverá apresentar ordem de lançamento e ordem cronológica dos acontecimentos.

### RF024 — Classificação indicativa

A classificação deverá ser identificada conforme o país de origem e não deverá ser substituída automaticamente pela classificação brasileira.

### RF025 — Ações na página

O usuário poderá:

- Adicionar ou remover dos Favoritos.
- Adicionar ou remover da Wishlist.
- Marcar como assistido.
- Alterar entre gostei e não gostei.
- Avaliar com pipocas.
- Adicionar a coleções.

### RF026 — Proteção contra spoilers

Informações potencialmente reveladoras deverão ser protegidas quando houver sinalização confiável. O sistema não deverá prometer detecção perfeita de spoilers.

### RF027 — Compartilhamento

Deverá ser possível compartilhar uma página de conteúdo por link direto e gerar uma imagem com pôster, título e nota pessoal, quando disponível.

O link poderá abrir uma página web caso o aplicativo não esteja instalado.

---

## 3.3. Módulo 3 — Minha Lista e Avaliações

### RF028 — Categorias

Minha Lista terá três categorias independentes:

- Assistidos.
- Wishlist.
- Favoritos.

Um mesmo conteúdo poderá pertencer a várias categorias simultaneamente.

### RF029 — Subcategorias

Cada categoria deverá permitir visualizar:

- Todos.
- Filmes.
- Séries.

### RF030 — Visualização

O usuário poderá alternar entre grade e lista. A preferência deverá ser mantida entre as abas.

### RF031 — Avaliação pessoal

Cada conteúdo poderá receber uma nota de 1 a 5 pipocas.

A ausência de avaliação será representada por um valor nulo, nunca por zero.

### RF032 — Avaliação rápida

Pressionar e segurar o pôster permitirá abrir o seletor de pipocas. Também será possível alterar a nota tocando na avaliação ou acessando os detalhes.

### RF033 — Ordenação

As listas poderão ser ordenadas por:

- Data de adição, mais recentes ou antigas.
- Nome, A-Z ou Z-A.
- Nota pessoal, maior ou menor.
- Nota TMDB, maior ou menor.
- Nota IMDb, maior ou menor.
- Popularidade.
- Data de lançamento.
- Duração.

Conteúdos sem nota deverão aparecer depois dos conteúdos avaliados em ordenações por nota.

### RF034 — Remoção de assistidos

Ao remover um conteúdo de Assistidos, o sistema deverá perguntar se o usuário também deseja removê-lo de Favoritos.

A avaliação pessoal poderá ser preservada ou apagada, conforme escolha do usuário.

A remoção de Assistidos também permitirá que o conteúdo volte a ser elegível para descoberta e recomendações.

### RF035 — Reassistidas

Um conteúdo terá um registro principal em Assistidos e poderá possuir várias sessões individuais de visualização.

### RF036 — Registro de sessões

Cada sessão deverá armazenar:

- Data.
- Horário, quando disponível.
- Avaliação individual.
- Observação opcional.

A data será preenchida automaticamente e poderá ser editada posteriormente.

### RF037 — Média de avaliações

A média geral de um filme será calculada a partir das sessões avaliadas. Sessões sem nota não participarão do cálculo.

Não será permitido editar diretamente a média calculada.

### RF038 — Observações

O usuário poderá criar observações gerais vinculadas ao conteúdo e observações individuais vinculadas a cada sessão.

### RF039 — Remoção com desfazer

A remoção deverá ser imediata, com aviso temporário permitindo desfazer a ação.

### RF040 — Exportação

Minha Lista poderá ser exportada em CSV e JSON, incluindo categorias, status, datas, sessões, avaliações e observações.

---

## 3.4. Módulo 4 — Busca e Filtros

### RF041 — Busca unificada

A busca permitirá pesquisar filmes, séries ou ambos.

### RF042 — Critérios de pesquisa

A busca deverá considerar:

- Título original.
- Título traduzido conforme idioma configurado.
- Atores e atrizes.
- Diretores e diretoras.
- Franquias e sagas.
- Palavras-chave.
- Gêneros.

### RF043 — Sugestões

Deverá apresentar sugestões enquanto o usuário digita e resultados completos após confirmar a pesquisa, utilizando debounce para evitar requisições excessivas.

### RF044 — Filtros avançados

Os filtros deverão ser combináveis e inicialmente recolhidos.

Poderão incluir:

- Tipo de conteúdo.
- Gêneros.
- Ano ou intervalo de anos.
- País.
- Nota mínima TMDB.
- Nota mínima IMDb.
- Popularidade.
- Classificação indicativa.
- Status de lançamento ou produção.
- Situação do usuário: assistido, não assistido, Wishlist ou favorito.

### RF045 — Ordenação dos resultados

A busca deverá permitir ordenar por relevância, popularidade, nota TMDB, nota IMDb, data de lançamento, ordem alfabética e data de adição ao catálogo.

### RF046 — Visualização

Os resultados poderão ser apresentados em grade ou lista.

### RF047 — Pesquisas salvas

O usuário poderá salvar pesquisas com nome personalizado, executar novamente, editar filtros, renomear ou excluir.

### RF048 — Histórico de pesquisas

O sistema manterá histórico automático de pesquisas recentes, com possibilidade de repetir, excluir individualmente ou limpar tudo.

Pesquisas salvas e histórico recente serão recursos separados.

### RF049 — Franquias

Os resultados poderão ser agrupados por franquia ou saga, mediante opção do usuário.

### RF050 — Nenhum resultado

O sistema deverá sugerir correções de texto, conteúdos semelhantes e remoção ou ampliação de filtros, preservando a pesquisa original.

---

## 3.5. Módulo 5 — Coleções e Organização

### RF051 — Coleções manuais

O usuário poderá criar coleções personalizadas, com nome, descrição e conteúdos escolhidos manualmente.

### RF052 — Coleções inteligentes

O sistema poderá sugerir coleções baseadas em critérios e características dos conteúdos.

Nenhuma coleção inteligente será criada sem aprovação do usuário.

### RF053 — Automação

A automação de coleções inteligentes poderá ser ativada ou desativada nas configurações.

Quando desativada, as coleções permanecerão salvas, mas não receberão atualizações automáticas.

### RF054 — Critérios inteligentes

O usuário poderá visualizar e editar os critérios das coleções inteligentes.

O sistema poderá sugerir alterações, mas deverá solicitar aprovação antes de aplicá-las.

### RF055 — Edição manual

O usuário poderá adicionar e remover conteúdos manualmente de coleções inteligentes.

Essas alterações deverão ser preservadas e consideradas pelo sistema na recalibração dos critérios.

### RF056 — Prévia de alterações

Antes de aceitar uma mudança de critérios, o usuário poderá visualizar quais conteúdos entrarão ou sairão da coleção.

### RF057 — Quantidade de coleções

Não haverá limite funcional de coleções ou de coleções às quais um mesmo conteúdo poderá pertencer.

### RF058 — Visualização e ordenação

As coleções poderão ser exibidas em grade ou lista. Será possível fixar várias no topo e reordená-las.

### RF059 — Capas

As capas serão geradas automaticamente a partir dos pôsteres dos conteúdos, permitindo personalização com pôster ou imagem própria e retorno à capa automática.

### RF060 — Duplicação

Somente coleções manuais poderão ser duplicadas.

A cópia receberá indicação de duplicação no nome, que poderá ser editado, e terá descrição e conteúdos copiados. Depois disso, será independente da original.

### RF061 — Independência de Minha Lista

Os conteúdos permanecerão nas coleções mesmo que sejam removidos de Minha Lista.

### RF062 — Compartilhamento

Será possível compartilhar coleções por link e gerar imagens.

O link permitirá visualizar a coleção, sem torná-la pública automaticamente.

### RF063 — Lixeira

A exclusão de coleções deverá utilizar uma lixeira, permitindo restauração.

A exclusão permanente exigirá confirmação.

### RF064 — Exclusão permanente

Excluir uma coleção não deverá excluir os conteúdos de Minha Lista nem de outras coleções.

---

## 3.6. Módulo 6 — Histórico e Diário

### RF065 — Linha do tempo

O sistema deverá manter uma linha do tempo cronológica das atividades do usuário.

### RF066 — Atividades registradas

A linha do tempo poderá incluir:

- Filmes assistidos.
- Sessões de filmes.
- Séries e episódios assistidos.
- Avaliações.
- Favoritos.
- Adições e remoções da Wishlist.
- Outras atividades relevantes.

### RF067 — Informações dos registros

Cada registro deverá armazenar conteúdo, data, horário quando disponível, tipo de atividade, avaliação, observações e informações pertinentes.

### RF068 — Edição

O usuário poderá editar informações dos registros.

### RF069 — Exclusão

Os registros poderão ser enviados à lixeira, restaurados ou excluídos permanentemente mediante confirmação.

Excluir um registro não deverá remover automaticamente o conteúdo de Minha Lista.

### RF070 — Diário pessoal

O usuário poderá escrever anotações livres, vinculadas ou não a conteúdos, sessões ou atividades.

### RF071 — Formato

O Diário será textual, sem suporte a fotos nesta versão.

### RF072 — Visualização

O usuário poderá alternar entre linha do tempo e calendário.

### RF073 — Busca

O Diário terá busca textual e filtros combináveis por conteúdo, tipo de atividade e período.

### RF074 — Exportação

O Histórico e Diário poderão ser exportados em PDF, JSON e CSV.

### RF075 — Estatísticas básicas

O Diário poderá apresentar estatísticas básicas. Análises completas ficarão concentradas no módulo de Estatísticas.

---

## 3.7. Módulo 7 — Sistema de Séries

### RF076 — Acompanhamento individual

O usuário poderá marcar episódios individualmente como assistidos, registrar a data e corrigir ou desmarcar cada episódio.

### RF077 — Marcação em lote

Será possível marcar:

- Um episódio.
- Uma temporada inteira.
- Todos os episódios já lançados da série.

O sistema nunca marcará episódios futuros como assistidos.

### RF078 — Data dos episódios

A data individual será preenchida automaticamente. Em operações em lote, será possível informar uma data passada.

As datas poderão ser editadas posteriormente.

### RF079 — Progresso

O sistema atualizará automaticamente:

- Episódios assistidos.
- Episódios restantes.
- Progresso por temporada.
- Progresso geral da série.
- Próximo episódio disponível.

Episódios futuros deverão ser identificados separadamente.

### RF080 — Status de séries

Os status disponíveis serão:

- Quero assistir.
- Assistindo.
- Pausada.
- Concluída.
- Abandonada.

Quero assistir, Assistindo e Pausada serão definidos manualmente.

Concluída será definida automaticamente quando todos os episódios lançados estiverem assistidos.

Abandonada será aplicada automaticamente conforme as regras de inatividade.

### RF081 — Abandono automático

O prazo padrão será de 90 dias sem interação relevante, configurável pelo usuário e podendo ser desativado.

Marcar episódios ou alterar o progresso reiniciará a contagem.

Séries marcadas manualmente como Pausadas não participarão do abandono automático.

### RF082 — Novas temporadas

Quando uma nova temporada for lançada após a conclusão:

- O status mudará automaticamente para Assistindo.
- Os episódios novos aparecerão como não assistidos.
- O progresso anterior será preservado.
- O sistema identificará os novos episódios.

### RF083 — Notificações de episódios

O usuário poderá escolher se deseja receber notificações sobre novos episódios.

A atualização dos dados ocorrerá independentemente da ativação das notificações.

### RF084 — Próximo episódio

O sistema deverá destacar o próximo episódio disponível para assistir.

### RF085 — Avaliação de episódios

Cada episódio poderá receber nota de 1 a 5 pipocas e um comentário textual.

### RF086 — Avaliação de temporadas

A avaliação padrão será a média dos episódios avaliados, mas poderá ser editada manualmente.

### RF087 — Avaliação de séries

A avaliação padrão será a média das temporadas avaliadas, mas poderá ser editada manualmente.

### RF088 — Recálculo

Alterar uma avaliação de episódio recalculará a média da temporada. Alterar uma avaliação de temporada recalculará a média da série.

Notas personalizadas serão preservadas até o usuário retornar explicitamente ao cálculo automático.

### RF089 — Comentários

Cada episódio poderá ter um comentário, editável e removível.

### RF090 — Reassistir episódios

Reassistir um episódio não deverá criar uma nova sessão nem alterar automaticamente sua data original.

O usuário poderá editar a data manualmente quando necessário.

### RF091 — Séries em lançamento

Quando todos os episódios disponíveis forem assistidos, a série poderá ficar como Concluída.

Quando novos episódios forem lançados, será reaberta automaticamente como Assistindo, preservando o progresso anterior.

### RF092 — Cancelamentos

Quando uma série for cancelada, o sistema deverá informar e sugerir Concluída ou Abandonada, sem alterar o status automaticamente. O usuário decidirá.

### RF093 — Coleções e listas

Séries utilizarão o mesmo sistema de listas, coleções e organização dos filmes.

---

## 3.8. Módulo 8 — Recomendações

### RF094 — Perfil de recomendações

O algoritmo deverá considerar:

- Notas pessoais.
- Gêneros.
- Atores e atrizes.
- Diretores.
- Franquias.
- Histórico.
- Favoritos.
- Wishlist.
- Swipes positivos e negativos.
- Conteúdos ignorados ou pulados.
- Padrões de comportamento.

### RF095 — Aprendizado contínuo

O perfil de gosto será atualizado continuamente, com maior influência para interações recentes.

O histórico anterior deverá ser preservado, permitindo observar a evolução das preferências.

### RF096 — Personalização

O usuário poderá configurar preferências, bloquear títulos, pessoas e franquias, ajustar o nível de personalização e desativar o aprendizado automático.

### RF097 — Perfil de gosto

O perfil de gosto será visível e editável, mostrando gêneros, atores, atrizes, diretores, franquias, estilos, tendências de avaliações e comportamentos.

O usuário poderá ajustar manualmente o peso de cada característica.

### RF098 — Explicação das recomendações

Cada recomendação deverá apresentar explicação simples ou detalhada sobre os fatores que influenciaram sua seleção.

Quando possível, deverá mostrar a contribuição individual dos fatores, sem necessariamente revelar os pesos internos do algoritmo.

### RF099 — Recomendações familiares e descobertas

O algoritmo deverá equilibrar conteúdos compatíveis com o gosto atual e produções diferentes, incluindo descobertas fora da zona de conforto.

### RF100 — Recomendações colaborativas

Poderão ser utilizados padrões anônimos e agregados de usuários com gostos semelhantes.

Não serão reveladas identidades ou atividades individuais de outros usuários.

### RF101 — Recomendações específicas

O usuário poderá solicitar recomendações por texto ou filtros, por exemplo: comédia leve, filmes curtos ou produções de determinada época.

### RF102 — Recomendações por conteúdo

O usuário poderá escolher um filme ou série como referência e decidir entre:

- Recomendar apenas por semelhança.
- Combinar semelhança com o perfil pessoal.

### RF103 — Recomendações de franquias

O sistema poderá recomendar franquias completas, destacando conteúdos ainda não assistidos.

Deverá priorizar conteúdos restantes de franquias já iniciadas.

Continuações, prequels, spin-offs, remakes, reboots e adaptações deverão ser identificados corretamente.

### RF104 — Conteúdos já assistidos

Qualquer conteúdo marcado como assistido, independentemente de ter recebido gostei ou não gostei, não deverá voltar às recomendações enquanto permanecer em Assistidos.

Se for removido de Assistidos, poderá voltar a ser recomendado.

### RF105 — Wishlist e Favoritos

Conteúdos já adicionados à Wishlist ou aos Favoritos poderão aparecer nas recomendações, identificados como tais.

Quando removidos dessas categorias, poderão voltar a aparecer, mas com prioridade temporariamente reduzida.

### RF106 — Conteúdos avaliados anteriormente

Se um conteúdo for removido de Assistidos e voltar a ser recomendado, o sistema poderá identificar uma avaliação antiga e oferecer sua recuperação.

### RF107 — Feedback

O usuário poderá marcar uma recomendação como relevante ou irrelevante.

A irrelevância reduzirá bastante sua prioridade, mas não será considerada rejeição permanente.

### RF108 — Atualização das listas

O perfil aprenderá continuamente, mas a lista de recomendações somente mudará quando o usuário solicitar atualização.

O usuário poderá preservar as recomendações anteriores ou substituí-las.

### RF109 — Seções

As recomendações serão organizadas em seções independentes.

O usuário poderá reorganizar, ocultar e restaurar seções, além de escolher qual deverá aparecer primeiro.

### RF110 — Histórico de recomendações

O sistema manterá histórico com filtros por período, categoria e situação do conteúdo.

Será possível excluir registros individualmente ou limpar todo o histórico de recomendações sem apagar o histórico de assistidos, avaliações ou perfil de gosto.

### RF111 — Compatibilidade

Cada recomendação poderá apresentar porcentagem estimada de compatibilidade e classificação Alta, Média ou Baixa.

O valor será uma estimativa do algoritmo, não uma probabilidade real.

### RF112 — Tipos de conteúdo

O usuário poderá visualizar recomendações mistas, somente filmes ou somente séries.

Também poderá priorizar filmes, priorizar séries ou manter equilíbrio.

### RF113 — Popularidade

As preferências de popularidade serão independentes para filmes e séries:

- Populares.
- Equilibrado.
- Pouco conhecidos.

### RF114 — Hidden Gems

Haverá uma seção específica para conteúdos pouco conhecidos, independentes, de baixo orçamento ou com poucas avaliações.

A quantidade reduzida de avaliações deverá ser sinalizada.

### RF115 — Tendências

Haverá seção de tendências gerais e seção de conteúdos populares entre usuários com gostos semelhantes, sempre utilizando dados anônimos e agregados.

### RF116 — Épocas

O algoritmo poderá priorizar épocas similares ao gosto do usuário, mas continuará apresentando clássicos e conteúdos de outras décadas.

O usuário também poderá escolher entre priorizar produções recentes, equilibrar épocas ou priorizar produções antigas.

### RF117 — Exploração de gêneros

O usuário poderá selecionar gêneros para explorar mais e gêneros para evitar temporariamente, sem que isso represente bloqueio permanente.

### RF118 — Descobertas fora da zona de conforto

O usuário poderá escolher nível de ousadia baixo, médio ou alto.

### RF119 — Países e idiomas

As preferências de países e idiomas serão independentes do idioma da interface.

O algoritmo poderá priorizar conteúdos disponíveis nos idiomas preferidos, sem excluir automaticamente os demais.

### RF120 — Plataformas de streaming

O usuário poderá selecionar serviços de streaming.

O sistema priorizará conteúdos disponíveis nos serviços selecionados, mas continuará apresentando conteúdos de outras plataformas.

A disponibilidade deverá considerar o Brasil.

### RF121 — Disponibilidade gratuita

Será possível filtrar conteúdos por:

- Gratuitos, inclusive com anúncios.
- Incluídos nas assinaturas.
- Aluguel.
- Compra.

### RF122 — Duração e tamanho de séries

As recomendações permitirão filtros de duração de filmes, quantidade de temporadas e quantidade de episódios.

### RF123 — Notas externas

O usuário poderá selecionar fontes externas e ajustar a importância das avaliações pessoais em relação às externas.

A influência das avaliações externas poderá ser baixa, média ou alta.

Divergências entre fontes deverão ser apresentadas de forma transparente.

### RF124 — Nota mínima

O usuário poderá definir nota externa mínima.

O sistema poderá apresentar exceções quando encontrar conteúdos muito compatíveis, identificando e justificando a exceção.

### RF125 — Conteúdos pouco avaliados

Conteúdos com poucas avaliações poderão ser recomendados, desde que a quantidade reduzida de votos seja sinalizada.

### RF126 — Próximos lançamentos

Haverá seção personalizada de próximos lançamentos, com possibilidade de notificações opt-in.

### RF127 — Conteúdos cancelados

Séries canceladas poderão ser recomendadas, mas o status de cancelamento deverá ser identificado claramente.

### RF128 — Classificação desconhecida

Conteúdos sem classificação indicativa conhecida poderão ser recomendados, desde que a ausência seja identificada.

O sistema não deverá interpretar classificação desconhecida como classificação livre.

### RF129 — Limites indicativos

O usuário poderá configurar limites de classificação indicativa separados para filmes e séries, podendo desativá-los.

### RF130 — Conteúdos semelhantes

O sistema poderá alternar entre semelhança do conteúdo e personalização pelo perfil.

Recomendações semelhantes deverão priorizar conteúdos ainda não adicionados à Wishlist, identificando os já adicionados.

### RF131 — Diversidade

O algoritmo não deverá impor um controle adicional de diversidade na lista. A prioridade será a compatibilidade calculada, mantendo o mecanismo de diversidade já existente no SMART.

### RF132 — Recomendações temáticas

Haverá seções temáticas e sazonais automáticas, como Halloween, Natal, família, comédias e maratonas.

### RF133 — Premiações

Prêmios e indicações poderão ser utilizados como fator de recomendação e apresentados em uma seção própria.

### RF134 — Comparação

As recomendações poderão ser comparadas utilizando a funcionalidade geral de comparação, sem duplicar esse recurso.

### RF135 — Compartilhamento

Uma recomendação poderá ser compartilhada com pôster, título, ano e informações básicas ou link.

Não deverão ser compartilhadas porcentagens de compatibilidade nem razões pessoais de recomendação.

### RF136 — Perfis de gosto múltiplos

O usuário poderá alternar entre uma lista geral e grupos organizados conforme os diferentes perfis de interesse identificados pelo algoritmo.

### RF137 — Continuar Assistindo

A seção Continuar Assistindo será independente das recomendações.

Séries já iniciadas e não concluídas deverão aparecer nessa seção, não como novidades recomendadas.

### RF138 — Conteúdos abandonados

Conteúdos abandonados poderão voltar às recomendações após um período, com prioridade reduzida e identificação de que já foram abandonados.

### RF139 — Proteção contra spoilers

O usuário poderá ativar proteção reforçada, ocultando detalhes potencialmente reveladores nas recomendações e explicações.

### RF140 — Preferência temporal

Avaliações e interações antigas terão sua influência reduzida gradualmente em relação às recentes, sem apagar o histórico original.

---

## 3.9. Módulo 9 — Estatísticas e Retrospectiva

Este módulo reunirá os dados registrados em Minha Lista, Histórico, Diário e Sistema de Séries.

### RF141 — Painel geral

O usuário terá um painel com resumo de sua atividade cinematográfica.

### RF142 — Estatísticas de filmes

O sistema deverá apresentar:

- Quantidade de filmes assistidos.
- Quantidade de sessões.
- Horas totais assistidas.
- Média das avaliações.
- Melhores e piores avaliações.
- Filmes favoritos.
- Distribuição por gênero.
- Distribuição por década e ano.
- Atores e diretores mais presentes no histórico.

### RF143 — Estatísticas de séries

O sistema deverá apresentar:

- Séries acompanhadas.
- Séries concluídas.
- Séries abandonadas.
- Séries pausadas.
- Episódios assistidos.
- Temporadas concluídas.
- Horas estimadas de conteúdo assistido, quando houver dados.
- Média de avaliações.
- Gêneros e criadores mais frequentes.

### RF144 — Estatísticas temporais

O usuário poderá visualizar atividade por dia, semana, mês e ano.

### RF145 — Gráficos

O sistema deverá disponibilizar gráficos de evolução, distribuição de gêneros, avaliações e atividade ao longo do tempo.

### RF146 — Comparação de períodos

Será possível comparar períodos diferentes, como meses, anos ou retrospectivas anuais.

### RF147 — Retrospectiva anual

O CineMatch deverá gerar uma retrospectiva anual personalizada contendo, entre outras informações:

- Total de filmes assistidos.
- Total de séries acompanhadas.
- Quantidade de episódios assistidos.
- Tempo total de consumo.
- Gêneros predominantes.
- Melhores avaliações.
- Conteúdos favoritos.
- Descobertas marcantes.
- Evolução das preferências.

### RF148 — Compartilhamento da retrospectiva

A retrospectiva poderá ser gerada como imagem compartilhável.

### RF149 — Filtros das estatísticas

As estatísticas deverão permitir separar filmes, séries, temporadas e episódios, além de selecionar períodos.

### RF150 — Precisão dos dados

O sistema deverá diferenciar sessões de visualização de conteúdos únicos, evitando contar um filme reassistido como vários filmes diferentes.

### RF151 — Dados incompletos

Quando não houver dados suficientes para gerar uma estatística, o sistema deverá informar a ausência, sem inventar valores.

---

## 3.10. Módulo 10 — Modo Coop: Cinema em Grupo

O Modo Coop permitirá que duas ou mais pessoas escolham filmes ou séries em conjunto, utilizando uma experiência de descoberta semelhante à individual.

### RF152 — Criação de sala

Um usuário poderá criar uma sala privada de Coop.

### RF153 — Entrada de participantes

Outras pessoas poderão entrar por código ou link de convite.

A sala deverá permitir pelo menos dois participantes.

### RF154 — Conteúdos sincronizados

Todos os participantes receberão os mesmos conteúdos, mas a ordem de apresentação poderá variar individualmente.

### RF155 — Escolhas privadas

As escolhas dos participantes permanecerão privadas até o encerramento da rodada.

### RF156 — Ações

Cada participante poderá indicar interesse nos conteúdos apresentados.

### RF157 — Critério de match

O percentual de concordância necessário será:

- 2 participantes: 100%.
- 3 participantes: 100%.
- 4 ou mais participantes: pelo menos 75%, arredondado para cima.

A quantidade necessária será calculada por:

`ceil(total_de_participantes × 0,75)`

Exemplos:

| Participantes | Votos necessários |
| ---: | ---: |
| 2 | 2 |
| 3 | 3 |
| 4 | 3 |
| 5 | 4 |
| 6 | 5 |
| 7 | 6 |
| 8 | 6 |
| 10 | 8 |

### RF158 — Encerramento automático

A rodada será encerrada automaticamente quando atingir pelo menos três conteúdos com match.

### RF159 — Catálogo esgotado

Se o catálogo acabar antes de três matches, o sistema deverá apresentar os matches encontrados, mesmo que sejam menos de três.

Se não houver nenhum match, deverá oferecer a possibilidade de iniciar uma nova rodada.

### RF160 — Resultado

Ao encerrar a rodada, o sistema apresentará os conteúdos encontrados e a quantidade de participantes interessados em cada um.

### RF161 — Escolha final

O grupo poderá sortear um conteúdo entre os matches, realizar novo sorteio ou escolher manualmente.

### RF162 — Adição à lista individual

O conteúdo escolhido poderá ser adicionado à lista individual de cada participante.

Essa ação não deverá marcá-lo automaticamente como assistido.

### RF163 — Histórico de rodadas

O sistema manterá histórico de rodadas, resultados e conteúdos escolhidos.

### RF164 — Revanche

Após uma rodada, os participantes poderão iniciar outra utilizando a mesma sala.

### RF165 — Participantes congelados

A lista de participantes será congelada no início da rodada.

Novos participantes somente poderão entrar em uma próxima rodada.

### RF166 — Desconexão

A desconexão de um participante não será interpretada como saída voluntária.

O participante poderá retornar à sala e recuperar seu estado.

### RF167 — Saída do criador

Se o criador sair, o sistema poderá transferir a administração para outro participante ou encerrar a sala conforme a situação.

### RF168 — Integridade do match

O cálculo dos matches deverá ocorrer no backend, garantindo que todos os participantes utilizem os mesmos critérios.

---

## 3.11. Módulo 11 — Perfil e Configurações

### RF169 — Perfil pessoal

O usuário terá uma área própria para consultar e gerenciar suas preferências e informações de conta.

### RF170 — Perfil de gosto

O perfil de gosto poderá ser consultado e editado, incluindo pesos de gêneros, pessoas, franquias e demais características utilizadas pelas recomendações.

### RF171 — Preferências gerais

O usuário poderá configurar:

- Idioma da interface.
- Idioma preferido dos conteúdos.
- Países de interesse.
- Tema visual.
- Preferências de descoberta.
- Preferências de recomendações.

### RF172 — Tema visual

O aplicativo terá:

- Tema claro.
- Tema escuro.
- Tema conforme o sistema operacional.

### RF173 — SMART

Será possível ativar ou desativar o modo SMART sem apagar preferências ou histórico.

### RF174 — Aprendizado

O usuário poderá desativar a personalização e o aprendizado automático.

Nesse caso, as recomendações continuarão funcionando com critérios populares ou aleatórios, sem considerar o perfil pessoal.

### RF175 — Redefinição do perfil

O usuário poderá redefinir o perfil de gosto e escolher quais dados anteriores serão considerados no novo aprendizado.

A redefinição não apagará os dados originais do histórico ou das avaliações.

### RF176 — Bloqueios

O usuário poderá consultar, adicionar e remover bloqueios de títulos, pessoas e franquias.

### RF177 — Preferências de streaming

Será possível selecionar serviços de streaming de interesse.

### RF178 — Preferências de classificação

O usuário poderá configurar limites indicativos separados para filmes e séries.

### RF179 — Preferências de avaliação

Será possível escolher se o aplicativo solicitará avaliação imediatamente após marcar um conteúdo como assistido.

### RF180 — Automação de coleções

O usuário poderá ativar ou desativar a atualização automática das coleções inteligentes.

### RF181 — Abandono automático

Será possível ajustar o período de inatividade para abandono automático de séries ou desativar essa funcionalidade.

### RF182 — Preferências de notificações

O usuário poderá configurar categorias e frequência das notificações.

### RF183 — Dados e privacidade

O usuário deverá ter acesso às opções de exportação de seus dados e gerenciamento da conta.

A exclusão de conta e o tratamento dos dados deverão seguir uma política de privacidade clara e as exigências legais aplicáveis.

---

## 3.12. Módulo 12 — Notificações e Recursos Adicionais

### RF184 — Central de notificações

O aplicativo deverá possuir uma central para visualizar notificações recebidas.

### RF185 — Novos episódios

O usuário poderá receber avisos de novos episódios e temporadas, conforme suas preferências.

### RF186 — Recomendações

Será possível configurar notificações gerais de recomendações com frequência:

- Diária.
- Semanal.
- Desativada.

O usuário poderá selecionar quais categorias deseja receber.

### RF187 — Próximos lançamentos

O sistema poderá notificar sobre próximos lançamentos de conteúdos relevantes ao usuário.

### RF188 — Preferências individuais

As notificações deverão respeitar as configurações do usuário. Nenhuma categoria opcional deverá ser imposta.

### RF189 — Compartilhamento

O sistema permitirá compartilhar:

- Conteúdos.
- Coleções.
- Recomendações.
- Retrospectivas.

### RF190 — Disponibilidade

O sistema poderá apresentar onde assistir a um conteúdo no Brasil, diferenciando:

- Streaming por assinatura.
- Gratuito.
- Aluguel.
- Compra digital.

A disponibilidade deverá ser identificada por plataforma e fonte, sem inventar informações.

### RF191 — Sorteio da Wishlist

O usuário poderá sortear um conteúdo de sua Wishlist, aplicando filtros quando desejar.

### RF192 — Comparação

O usuário poderá selecionar conteúdos e compará-los lado a lado, considerando informações técnicas, notas externas e avaliações pessoais.

A comparação não deverá alterar automaticamente as notas.

### RF193 — Backup e exportação

O sistema deverá permitir exportar dados em formatos adequados, incluindo CSV e JSON para dados estruturados e PDF para documentos e relatórios.

### RF194 — Compartilhamento web

Links compartilhados deverão permitir visualizar conteúdos ou coleções mesmo quando o aplicativo não estiver instalado, por meio de páginas web apropriadas.

---

# 4. Regras de negócio gerais

### RN001 — Identificação dos conteúdos

Filmes, séries, temporadas e episódios deverão possuir identificadores e relacionamentos próprios.

### RN002 — Tipos de conteúdo

O sistema deverá distinguir claramente filmes e séries, evitando misturar informações incompatíveis.

### RN003 — Avaliações

Notas pessoais serão independentes de notas externas.

### RN004 — Ausência de nota

Ausência de avaliação nunca será interpretada como nota zero.

### RN005 — Histórico

Alterações de listas e status deverão preservar a consistência do histórico.

### RN006 — Reassistidas

Um filme poderá ter várias sessões sem gerar duplicação de seu registro principal em Assistidos.

### RN007 — Séries

O progresso de episódios será independente do status geral da série.

### RN008 — Episódios futuros

Episódios não lançados nunca poderão ser marcados automaticamente como assistidos.

### RN009 — Exclusões

Excluir registros ou coleções não deverá apagar dados relacionados sem uma ação explícita do usuário.

### RN010 — Recomendações

Conteúdos assistidos não deverão voltar às recomendações enquanto permanecerem em Assistidos.

### RN011 — Dados externos

Informações ausentes nas APIs não deverão ser inventadas.

### RN012 — Disponibilidade

Dados de streaming e lançamento poderão mudar e deverão ser tratados como informações sujeitas a atualização.

### RN013 — Coop

A decisão de match deverá ser centralizada no servidor.

### RN014 — Privacidade

Dados individuais de consumo não deverão ser expostos a outros usuários por meio de recomendações colaborativas.

### RN015 — Desfazer

Ações com possibilidade de desfazer deverão restaurar o estado anterior de forma consistente.

---

# 5. Requisitos não funcionais

Os requisitos não funcionais definem como o CineMatch deverá funcionar, incluindo desempenho, segurança, disponibilidade, manutenção e qualidade.

## 5.1. Desempenho

### RNF001 — Tempo de resposta

As operações comuns de navegação, consulta e alteração de listas deverão apresentar respostas rápidas, com meta inicial de até 2 segundos em condições normais de rede.

### RNF002 — Carregamento progressivo

Catálogos, listas e históricos extensos deverão utilizar paginação ou carregamento progressivo.

### RNF003 — Otimização de imagens

Pôsteres e imagens deverão utilizar formatos, resoluções e carregamento adequados ao dispositivo.

### RNF004 — Cache

Informações externas frequentemente consultadas deverão utilizar cache para reduzir chamadas desnecessárias às APIs.

### RNF005 — Consultas eficientes

O backend e o banco de dados deverão utilizar consultas e índices adequados para evitar lentidão em listas, filtros e históricos.

### RNF006 — Processamento assíncrono

Operações demoradas, como geração de retrospectivas e processamento de estatísticas, poderão ser executadas em segundo plano.

## 5.2. Segurança

### RNF007 — Autenticação

O acesso às funcionalidades individuais deverá exigir autenticação.

### RNF008 — Autorização

Cada usuário somente poderá acessar e modificar seus próprios dados, exceto informações explicitamente compartilhadas.

### RNF009 — Proteção de credenciais

Chaves de API e segredos deverão permanecer no backend ou em variáveis de ambiente protegidas.

Nunca deverão ser incluídos diretamente no frontend, repositório público ou arquivos enviados ao usuário.

### RNF010 — Comunicação segura

A comunicação entre cliente e servidor deverá utilizar HTTPS.

### RNF011 — Proteção de dados

Dados pessoais e informações sensíveis deverão ser armazenados e tratados com controles de acesso apropriados.

### RNF012 — Sessões

Tokens e sessões de autenticação deverão ser protegidos, com mecanismos adequados de expiração e renovação.

### RNF013 — Validação

Entradas recebidas pelo backend deverão ser validadas para reduzir riscos de injeção, manipulação e dados inconsistentes.

### RNF014 — Rate limiting

O sistema deverá limitar requisições abusivas, especialmente em autenticação, busca, APIs e criação de salas.

### RNF015 — Compartilhamento seguro

Links de salas e conteúdos privados deverão utilizar mecanismos de acesso apropriados, evitando exposição indevida.

## 5.3. Privacidade e legislação

### RNF016 — LGPD

O tratamento de dados pessoais deverá respeitar a Lei Geral de Proteção de Dados (LGPD).

### RNF017 — Transparência

O usuário deverá saber quais dados são coletados, como são utilizados e quais funcionalidades dependem deles.

### RNF018 — Controle

O usuário deverá poder solicitar exportação e exclusão de seus dados conforme a legislação aplicável.

### RNF019 — Dados colaborativos

Informações utilizadas para recomendações colaborativas deverão ser anonimizadas ou agregadas de modo a não revelar históricos individuais.

### RNF020 — Minimização

O sistema deverá armazenar apenas os dados necessários para suas funcionalidades.

## 5.4. Disponibilidade e confiabilidade

### RNF021 — Disponibilidade

O sistema deverá ser projetado para permanecer disponível e recuperar-se adequadamente de falhas.

### RNF022 — Integridade

Operações que alterem listas, sessões, avaliações e progresso deverão manter a integridade dos dados.

### RNF023 — Consistência

O sistema deverá evitar duplicações, estados contraditórios e atualizações concorrentes incorretas.

### RNF024 — Recuperação

Deverão existir mecanismos de backup e recuperação do banco de dados.

### RNF025 — Falhas externas

A indisponibilidade de TMDB, OMDb ou outros serviços não deverá derrubar todo o aplicativo.

O sistema deverá informar a falha e utilizar cache quando possível.

### RNF026 — Tolerância à desconexão

O modo Coop deverá lidar com desconexões temporárias sem perder escolhas já registradas.

## 5.5. Usabilidade e acessibilidade

### RNF027 — Interface intuitiva

A navegação deverá ser simples, consistente e compreensível.

### RNF028 — Responsividade

A interface deverá adaptar-se a celulares, tablets e computadores.

### RNF029 — Acessibilidade

Botões, gestos, textos e elementos visuais deverão considerar acessibilidade, contraste e navegação por teclado.

### RNF030 — Alternativas aos gestos

Todas as ações essenciais realizadas por swipe deverão possuir alternativas por botões.

### RNF031 — Feedback visual

Ações importantes deverão apresentar confirmação visual, mensagens de sucesso ou erro e possibilidade de desfazer quando aplicável.

### RNF032 — Consistência visual

Componentes, ícones, cores, espaçamentos e padrões de interação deverão manter identidade visual consistente.

### RNF033 — Idioma

A interface deverá ser preparada para internacionalização, permitindo adicionar novos idiomas sem reestruturar o sistema.

## 5.6. Compatibilidade

### RNF034 — Navegadores

A aplicação web deverá funcionar nos principais navegadores modernos.

### RNF035 — Dispositivos

O sistema deverá ser compatível com dispositivos móveis e desktops.

### RNF036 — PWA

A primeira versão poderá ser disponibilizada como Progressive Web App, permitindo instalação em dispositivos compatíveis.

### RNF037 — Evolução mobile

A arquitetura deverá permitir uma futura implementação mobile nativa ou multiplataforma.

## 5.7. Manutenibilidade e escalabilidade

### RNF038 — Modularidade

O código deverá ser organizado em módulos e responsabilidades bem definidas.

### RNF039 — Separação de camadas

Interface, regras de negócio, acesso a dados e integrações externas deverão permanecer separados.

### RNF040 — Documentação

APIs, modelos de dados, regras de negócio e processos de implantação deverão possuir documentação.

### RNF041 — Versionamento

O projeto deverá utilizar Git e manter histórico de alterações.

### RNF042 — Testabilidade

O sistema deverá possuir testes automatizados para regras de negócio, integrações e fluxos críticos.

### RNF043 — Escalabilidade

A arquitetura deverá permitir crescimento gradual de usuários, catálogo, histórico e salas simultâneas.

### RNF044 — Observabilidade

O backend deverá registrar erros e eventos relevantes, sem expor senhas, tokens ou dados pessoais desnecessários.

## 5.8. Qualidade e testes

### RNF045 — Testes unitários

Regras de negócio deverão possuir testes unitários.

### RNF046 — Testes de integração

Deverão ser testadas as integrações entre backend, banco de dados e serviços externos.

### RNF047 — Testes de interface

Os principais fluxos deverão ser cobertos por testes automatizados de interface.

### RNF048 — Testes de concorrência

O modo Coop deverá ser testado com múltiplos participantes interagindo simultaneamente.

### RNF049 — Testes de recuperação

Deverão ser testados erros de rede, indisponibilidade de APIs e recuperação de operações.

---

# 6. Integrações externas

## 6.1. TMDB

O TMDB será a principal fonte de informações sobre filmes e séries.

Poderá fornecer:

- Catálogo.
- Títulos.
- Sinopses.
- Pôsteres e imagens.
- Gêneros.
- Datas de lançamento.
- Elenco.
- Direção e criadores.
- Temporadas e episódios.
- Notas e quantidade de votos.
- Conteúdos relacionados.
- Informações de franquias.
- Trailers e vídeos disponíveis.
- Informações de disponibilidade, quando suportadas.

## 6.2. OMDb

A OMDb será utilizada como fonte complementar.

Poderá fornecer:

- IMDb ID.
- Nota IMDb.
- Quantidade de avaliações.
- Metascore.
- Rotten Tomatoes, quando disponível.
- Informações adicionais de identificação.

## 6.3. Fluxo de integração

O fluxo recomendado será:

1. Consultar o TMDB.
2. Obter os dados principais do conteúdo.
3. Identificar o IMDb ID quando disponível.
4. Consultar a OMDb.
5. Combinar as informações sem duplicação.
6. Armazenar os dados necessários em cache.
7. Apresentar as fontes de cada informação.

Se uma fonte não possuir determinado dado, o sistema deverá manter o campo indisponível, sem criar valores fictícios.

## 6.4. Disponibilidade de streaming

A aplicação deverá utilizar uma fonte confiável para consultar onde assistir no Brasil.

A disponibilidade deverá ser separada por assinatura, gratuidade, aluguel e compra.

A informação deverá ser atualizada periodicamente e identificada como sujeita a mudanças.

## 6.5. Proteção das APIs

As chaves de integração deverão ser mantidas em variáveis de ambiente no backend.

Exemplo de organização:

- `TMDB_API_KEY`
- `OMDB_API_KEY`

As credenciais não deverão ser armazenadas no frontend nem publicadas no GitHub.

Também deverão ser verificados os termos de uso, atribuição e licenciamento das APIs, principalmente antes de uma eventual exploração comercial.

---

# 7. Arquitetura técnica sugerida

A arquitetura abaixo é uma proposta técnica para a implementação. As tecnologias ainda deverão ser confirmadas durante a etapa de arquitetura.

## 7.1. Frontend

**React + TypeScript + Vite + Tailwind CSS**

Responsabilidades:

- Interface.
- Navegação.
- Cartões e gestos.
- Listas e coleções.
- Visualização de detalhes.
- Painéis e estatísticas.
- Comunicação com backend.

## 7.2. Backend

**Node.js + NestJS**

Responsabilidades:

- Regras de negócio.
- Autenticação e autorização.
- Comunicação com banco de dados.
- Integrações com TMDB e OMDb.
- Recomendações.
- Gerenciamento de listas.
- Controle de salas Coop.
- Notificações.
- Exportações.

## 7.3. Banco de dados

**PostgreSQL + Prisma**

Responsabilidades:

- Usuários.
- Filmes e séries.
- Temporadas e episódios.
- Listas.
- Avaliações.
- Sessões.
- Coleções.
- Histórico.
- Diário.
- Preferências.
- Recomendações.
- Salas e rodadas Coop.

## 7.4. Autenticação

**Supabase Auth**, como alternativa sugerida para gerenciamento de autenticação.

## 7.5. Comunicação em tempo real

**Socket.IO**

Utilizado principalmente no Modo Coop, permitindo sincronizar salas, participantes, escolhas e resultados.

## 7.6. Testes

- Vitest para testes unitários e de integração.
- Playwright para testes de fluxos de interface.

## 7.7. Infraestrutura

- Docker para padronizar ambientes.
- Git e GitHub para versionamento.
- Variáveis de ambiente para configurações e segredos.
- CI/CD para automatizar verificações e implantação.

## 7.8. Evolução para dispositivos móveis

A primeira versão poderá ser uma PWA.

Uma futura versão mobile poderá utilizar React Native com Expo, aproveitando a separação entre frontend e backend.

---

# 8. Modelo conceitual de dados

A estrutura definitiva será elaborada na etapa de banco de dados, mas deverá contemplar pelo menos as seguintes entidades:

| Entidade | Finalidade |
| --- | --- |
| User | Usuários e autenticação |
| UserSettings | Configurações e preferências |
| Movie | Dados dos filmes |
| Series | Dados das séries |
| Season | Temporadas |
| Episode | Episódios |
| UserContent | Relação do usuário com filmes e séries |
| Rating | Avaliações pessoais |
| WatchSession | Sessões de visualização |
| EpisodeProgress | Progresso dos episódios |
| Collection | Coleções |
| CollectionItem | Conteúdos nas coleções |
| SearchHistory | Histórico de buscas |
| SavedSearch | Pesquisas salvas |
| Activity | Histórico de atividades |
| DiaryEntry | Anotações do diário |
| TasteProfile | Perfil de gosto |
| Recommendation | Recomendações geradas |
| RecommendationFeedback | Feedback das recomendações |
| BlockedEntity | Conteúdos, pessoas e franquias bloqueados |
| StreamingPreference | Serviços selecionados |
| Notification | Notificações |
| CoopRoom | Salas colaborativas |
| CoopParticipant | Participantes |
| CoopRound | Rodadas |
| CoopVote | Escolhas dos participantes |

O modelo deverá respeitar as relações entre usuário, conteúdo e tipo de conteúdo, evitando que filmes, séries, temporadas e episódios sejam confundidos.

---

# 9. Fluxos principais do sistema

## 9.1. Primeiro acesso

1. Usuário cria sua conta ou entra.
2. Escolhe idioma e preferências iniciais, se desejar.
3. Pode informar gêneros e interesses.
4. O sistema cria um perfil de gosto inicial.
5. A descoberta apresenta conteúdos populares e variados.
6. O algoritmo aprende gradualmente com as interações.

## 9.2. Descoberta de conteúdo

1. Usuário seleciona Filmes ou Séries.
2. Define filtros e modo SMART.
3. O sistema apresenta cartões.
4. Usuário interage por gestos ou botões.
5. A ação é registrada.
6. O perfil de gosto é atualizado.
7. O usuário pode desfazer a última interação.

## 9.3. Assistir e avaliar

1. Usuário marca um conteúdo como assistido.
2. O conteúdo entra em Assistidos.
3. Se configurado, o sistema solicita avaliação.
4. Usuário pode avaliar imediatamente ou depois.
5. A atividade entra no histórico.
6. As estatísticas são atualizadas.

## 9.4. Acompanhar séries

1. Usuário adiciona uma série.
2. Define seu status.
3. Marca episódios assistidos.
4. O sistema atualiza progresso.
5. O próximo episódio é destacado.
6. Novas temporadas e episódios são identificados.
7. O status geral é atualizado conforme as regras.

## 9.5. Receber recomendações

1. O sistema utiliza o perfil de gosto.
2. Considera as preferências e restrições.
3. Gera recomendações organizadas em seções.
4. Apresenta compatibilidade e explicações.
5. O usuário pode dar feedback.
6. O perfil aprende continuamente.
7. A lista somente é atualizada quando solicitada pelo usuário.

## 9.6. Modo Coop

1. Um usuário cria uma sala.
2. Compartilha o código ou link.
3. Outros participantes entram.
4. A rodada é iniciada.
5. Todos recebem os mesmos conteúdos em ordens possivelmente diferentes.
6. As escolhas são registradas privadamente.
7. O backend calcula os matches.
8. A rodada termina ao atingir o critério definido ou acabar o catálogo.
9. O grupo escolhe um conteúdo.
10. Cada participante pode adicioná-lo à própria lista.

---

# 10. Critérios gerais de aceitação

O sistema poderá ser considerado funcionalmente pronto quando:

1. O usuário conseguir criar conta e acessar seus dados com segurança.
2. A descoberta permitir selecionar e organizar conteúdos por interações.
3. Os filmes e séries apresentarem informações confiáveis.
4. As listas e avaliações funcionarem corretamente.
5. A busca permitir localizar conteúdos por diferentes critérios.
6. As coleções manuais e inteligentes respeitarem as regras definidas.
7. O histórico e diário registrarem e preservarem as atividades.
8. O acompanhamento de séries mantiver o progresso correto.
9. As recomendações considerarem as preferências e restrições.
10. As estatísticas refletirem os registros reais.
11. O Modo Coop funcionar com múltiplos participantes simultâneos.
12. As configurações e notificações respeitarem as preferências individuais.
13. A exportação e o compartilhamento funcionarem conforme os formatos previstos.
14. O sistema tratar corretamente erros, indisponibilidade de APIs e perda de conexão.
15. Os requisitos de segurança, privacidade e integridade forem atendidos.

---

# 11. Estratégia de desenvolvimento

O desenvolvimento deverá ocorrer em etapas para reduzir retrabalho e permitir validação progressiva.

| Etapa | Entrega |
| --- | --- |
| 1. Planejamento | Documento de requisitos e regras de negócio |
| 2. Arquitetura | Estrutura do projeto, ambiente e tecnologias |
| 3. Backend e banco | API, autenticação e persistência |
| 4. Frontend | Interface e navegação |
| 5. Integrações | TMDB, OMDb e disponibilidade |
| 6. Usuários | Conta, perfil e configurações |
| 7. Filmes | Descoberta, detalhes, listas e avaliações |
| 8. Séries | Temporadas, episódios e progresso |
| 9. Coop | Salas, sincronização e matches |
| 10. Recursos avançados | Recomendações, estatísticas e retrospectiva |
| 11. Qualidade | Testes, segurança e otimização |
| 12. Publicação | Implantação e manutenção |

A ordem poderá ser ajustada conforme dependências técnicas, mas os requisitos funcionais deverão ser preservados.

---

# 12. Considerações finais

O CineMatch deverá funcionar como um ambiente completo de descoberta e organização de conteúdo audiovisual.

Seu diferencial estará na combinação de:

- Descoberta interativa.
- Personalização inteligente.
- Controle detalhado de filmes e séries.
- Avaliações pessoais.
- Histórico e diário.
- Recomendações explicáveis.
- Estatísticas e retrospectivas.
- Escolha colaborativa por meio do Modo Coop.

A aplicação deverá priorizar confiabilidade dos dados, privacidade, facilidade de uso e possibilidade de evolução.

Este documento servirá como referência central para o desenvolvimento, orientando decisões de arquitetura, modelagem de banco de dados, implementação de funcionalidades e testes.

**Princípio fundamental:** nenhuma funcionalidade deverá comprometer a integridade dos dados do usuário, inventar informações sobre conteúdos ou modificar silenciosamente suas preferências e registros.
