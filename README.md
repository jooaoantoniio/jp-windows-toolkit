# Toolkit Técnico (JP Windows Toolkit)

Aplicativo desktop para Windows voltado a técnicos de informática: preparação para formatação, diagnóstico, manutenção, programas úteis, impressoras e desempenho. O nome exibido é **Toolkit Técnico**; o nome interno do projeto (pastas, identificador) continua `jp-windows-toolkit`.

> **Status:** os 27 cartões dos módulos A a E têm função real no aplicativo desktop (no navegador, só a interface). O que altera o sistema pede confirmação e, quando precisa, administrador (a versão final sempre abre como administrador). O botão "Reiniciar PC" da barra lateral agenda o reinício em 30 segundos (cancelável).

### Estado das funções

| Módulo | Funções | O que fazem |
|---|---|---|
| **A** Formatação | A1–A4, na ordem do trabalho. A aba tem o painel "Checklist pré-formatação" (que abre Programas Instalados, Licença e Pendrive Bootável nas abas deles) e o relatório do equipamento (TXT, salvo na pasta do último backup do usuário) | A1 copia as pastas do usuário e, se marcados, os favoritos dos navegadores (Chrome, Edge, Firefox, Brave, Vivaldi, Opera e Opera GX; todos os perfis, em `Favoritos_Navegadores\<navegador>\<perfil>`, com LEIA-ME de restauração): só cópia, sempre numa pasta nova. A2 exporta drivers (DISM) ou só o de rede para uso offline. A3 consulta o BitLocker e onde está a chave de recuperação. A4 abre as páginas oficiais da Microsoft (não baixa ISO). O Pendrive Bootável (D2, aba Úteis) identifica ISO e pendrive e abre o Rufus para gravar (o app **não grava**). |
| **B** Sistema | B1–B8 | Diagnóstico, dispositivos/drivers, programas instalados, licença, rede, eventos críticos, S.M.A.R.T. e relatório de bateria (somente leitura). A B4 também ativa o Windows pelos meios oficiais (com confirmação e administrador). |
| **C** Manutenção | C1–C3 | C1 executa o script de limpeza completa (`limpeza.bat`: temporários, caches e logs de todos os perfis; confirmação e administrador). A limpeza por categoria e o TRIM/desfragmentação ficam só na F4. C2 baixa o instalador oficial do AnyDesk (assinatura conferida). C3 identifica drivers de rede/vídeo/áudio e abre páginas oficiais. A ativação (abrir Ativação, ativação online oficial e troca Home → Pro) fica na B4, Licença e Ativação (aba Sistema). |

> **Sem duplicação:** no app completo cada ferramenta aparece uma única vez, no módulo dela. Os cartões-atalho (`opens`) só aparecem nos .exe de um módulo, quando a ferramenta de origem não está no menu (ex.: BitLocker, Licença e Limpeza de Sistema no Manutencao.exe; Programas Instalados, Pendrive e Buscar Drivers no Formatacao.exe; HWMonitor no Sistema.exe).
| **D** Úteis | D1–D3 (a Bateria passou para B8; o CPU-Z saiu, o B1 já mostra o hardware) | D1 instala 4 programas pelo winget (CCleaner também por instalador oficial). D2 Pendrive Bootável: identifica ISO e pendrive e abre o Rufus (assinatura conferida). D3 HWMonitor: localiza, confere a assinatura e abre. |
| **E** Impressoras | E1–E3 | E1 diagnostica (status, fila, ping e portas) e faz correções rápidas. E2 corrige em sequência (spooler, fila, modo offline, rede) com resumo. E3: reinstalar, porta/IP, drivers órfãos e erros 0x11b, 0x709 e 0xbcb. |
| **F** Desempenho | F1–F9 | *Professional Performance Optimizer*, com painel em tempo real (CPU, RAM, disco, espaço, temperaturas quando o hardware informa, tempo ligado, processos e inicialização). F1 diagnóstico com nota (Excelente, Bom, Atenção, Crítico) e recomendações; F2 otimização automática segura (Equilibrado / Alto Desempenho) e F3 personalizada, com ponto de restauração antes; F4 limpeza (temporários, caches, logs antigos e Lixeira só com autorização) e TRIM/desfragmentação pelo tipo de disco (SSD nunca é desfragmentado); F5 inicialização (ativar/desativar como o Gerenciador de Tarefas, nunca exclui, protege antivírus e ferramentas corporativas); F6 serviços por categoria (só opcionais alteráveis, um a um, com confirmação); F7 rede (ping, tracert, pathping, nslookup, Test-NetConnection, perda e latência; não altera a rede); F8 relatório TXT e HTML; F9 histórico com restauração das alterações. |

Programas de terceiros só são abertos com assinatura digital válida do fabricante, e nenhum instalador é ignorado quando o hash ou a assinatura não conferem.

## Tecnologias

- [Tauri 2](https://tauri.app) (janela desktop + backend em Rust)
- React 18 + TypeScript
- Vite 5
- CSS puro com variáveis (tema em `src/core/styles/theme.css`)

## Pré-requisitos

| Ferramenta | Para quê | Obrigatório para |
|---|---|---|
| Node.js 18+ (testado com 24) | Frontend | `npm run dev` |
| WebView2 Runtime | Renderizar a janela | `tauri dev` / app final (já vem no Windows 11) |
| Rust (via rustup, toolchain MSVC) | Backend Tauri | `tauri dev` / `tauri build` |
| Visual Studio Build Tools 2022, carga **"Desenvolvimento para desktop com C++"** (MSVC + Windows SDK) | Compilador/linker usado pelo Rust | `tauri dev` / `tauri build` |

### Instalando Rust e Build Tools (manual)

1. Baixe e instale o **Visual Studio Build Tools**: <https://visualstudio.microsoft.com/visual-cpp-build-tools/>
   Marque a carga **Desenvolvimento para desktop com C++** (inclui MSVC e Windows 10/11 SDK).
2. Instale o Rust: <https://rustup.rs> (use as opções padrão, toolchain `stable-x86_64-pc-windows-msvc`).
3. Abra um **novo** terminal e confira:
   ```powershell
   rustc --version
   cargo --version
   ```

## Instalação das dependências do projeto

```powershell
npm install
```

Isso baixa as bibliotecas para a pasta `node_modules` do projeto (nada é instalado globalmente).

## Executando

### Apenas a interface, no navegador (não precisa de Rust)

```powershell
npm run dev
```

Abra <http://localhost:1420>. A barra lateral indicará **Ambiente: Navegador**.

### Como aplicativo desktop (precisa de Rust + Build Tools)

Antes da primeira execução, gere os ícones a partir de `app-icon.png`:

```powershell
npm run tauri:icon
```

Depois:

```powershell
npm run tauri:dev
```

A primeira compilação do Rust demora alguns minutos.

## Scripts

| Script | Descrição |
|---|---|
| `npm run dev` | Servidor Vite na porta 1420 |
| `npm run build` | Checa tipos e gera a interface em `build/web/` |
| `npm run preview` | Serve o conteúdo de `build/web/` |
| `npm run typecheck` | Apenas checagem de tipos TypeScript |
| `npm test` | Executa os testes de `tests/` (use `npm test -- nome` para filtrar) |
| `npm run tauri:icon` | Gera os ícones em `src-tauri/icons/` |
| `npm run tauri:dev` | Abre o app desktop em modo desenvolvimento (sem administrador) |
| `npm run dev:admin` | Abre o app desktop em desenvolvimento **como administrador** (pede o UAC) |
| `npm run tauri:build` | Gera o instalador (NSIS) em `src-tauri/target/release/bundle/` |
| `npm run release` | O mesmo que `build.bat` (versão final em `dist/`) |
| `npm run version:sync -- 1.2.0` | Muda a versão em todos os arquivos (sem gerar o build) |

## Gerar uma nova versão (.exe)

Um comando só, na raiz do projeto (ou dois cliques no arquivo):

```powershell
.\build.bat                    # versão atual do package.json
.\build.bat -Version 1.2.0     # muda a versão e gera
.\build.bat -SkipModules       # só o completo e o instalador (bem mais rápido)
```

O `build.bat` sincroniza a versão, roda os testes e a checagem de tipos, compila e salva em **`dist/`**:

| Arquivo | O que é |
|---|---|
| `Toolkit Técnico <versão> (64 bits).exe` | Executável **único**, sem instalar. Pede administrador ao abrir e já leva o WebView2 (funciona sem internet). |
| `Toolkit Técnico <versão> - Instalador.exe` | Instalador (NSIS, em português) para Arquivos de Programas, com atalho na Área de Trabalho e no Menu Iniciar. |
| `Formatacao.exe`, `Sistema.exe`, `Manutencao.exe`, `Uteis.exe`, `Impressoras.exe`, `Desempenho.exe` | Executável único de **um módulo** (só ele no menu), um para cada pasta de `src/modules`. Mesmo core e mesma versão; pede administrador. Versão **leve** (~10 MB; Manutenção ~23 MB): leva só o instalador pequeno do WebView2, que **precisa de internet** se o PC não tiver o WebView2 (Windows 11 e Windows 10 atualizados já têm). |
| `SHA256 <versão>.txt` | Hash de todos os arquivos, para conferir depois de copiar. |

- **Versão:** a fonte única é o campo `version` do `package.json`. O `scripts/sync-version.mjs` copia para `tauri.conf.json`, `src-tauri/Cargo.toml` e `launcher/Cargo.toml`, e a interface lê direto do `package.json`. Um teste (`tests/release-build.test.ts`) falha se algum arquivo ficar diferente.
- **Nome, ícone e versão no arquivo:** vêm de `tauri.conf.json` (`productName`, `icon/icon.ico`) e de `launcher/build.rs` (executável único). O `build.bat` confere o nome e a versão gravados nos dois `.exe`.
- **Administrador:** o manifesto `requireAdministrator` é embutido no app (`src-tauri/build.rs`) e no executável único (`launcher/build.rs`).
- A primeira compilação leva alguns minutos. Como o executável não tem certificado de código, o Windows mostra "editor desconhecido" no UAC e pode avisar no SmartScreen.
- **Um .exe por módulo:** é o mesmo app compilado com `VITE_TOOLKIT_MODULES=<pasta>`, que define quais módulos aparecem no menu (`src/core/registry/index.ts`). As telas dos outros módulos continuam no pacote, fora do menu, para que os atalhos e o checklist funcionem (ex.: na Formatação, Programas Instalados, Pendrive Bootável, Buscar Drivers e Licença; na Manutenção, BitLocker, Licença e Ativação e Limpeza de Sistema). O backend é o mesmo em todos. Um módulo novo em `src/modules` ganha o próprio .exe automaticamente. Para gerar só um: `powershell -File scripts\build-portable.ps1 -Edition sistema -EditionName Sistema -OutName Sistema` (sai em `release/`).
- **Tamanho dos módulos:** o .exe completo leva o instalador offline do WebView2 (~205 MB) para abrir em PC sem internet; os módulos usam o instalador pequeno oficial (`-OnlineWebView2`, ~2 MB). AnyDesk e 3DP Chip (~14 MB, feature `embedded-programs` do Rust) só entram no completo e nos módulos que usam o `EmbeddedProgramPanel` (hoje só a Manutenção); nos outros o app é compilado com `--no-default-features`. O perfil `release` do Rust é otimizado para tamanho (`opt-level = "s"`, LTO, `strip`).
- Cada edição recompila o app (a interface fica embutida no binário e o LTO deixa a compilação mais lenta), por isso o build completo leva cerca de 30 minutos. Depois de mudar o `Cargo.toml`, a primeira compilação refaz todas as dependências.
- Outras variantes continuam disponíveis: `npm run build:portable` gera em `release/` o executável único de 32 **e** 64 bits.

## Como alterar ou adicionar uma função

O código é todo aberto: a interface (React + TypeScript) fica em `src/` e o backend (Rust) em `src-tauri/src/`. Para testar enquanto mexe, use `npm run dev:admin` (abre o app como administrador; o que você muda na interface aparece na hora).

Cada aba do menu lateral é um **módulo** isolado em `src/modules/<módulo>/`, com um `module.ts` que diz nome, ícone, tecla de atalho (A–F), cartões e telas. O app encontra os módulos sozinho (`src/core/registry/index.ts`, via `import.meta.glob`): **adicionar uma aba é criar a pasta com o `module.ts`; remover é apagar a pasta**. O contador de ferramentas do menu e a tecla de atalho saem do próprio `module.ts`.

Para **acrescentar uma função** a um módulo:

1. **Cartão:** inclua o item em `features` no `src/modules/<módulo>/module.ts` (id, código, título, ícone, impacto e status). Um cartão com `opens: "<id>"` é atalho para a ferramenta de outro módulo e só aparece quando o módulo de origem não está no menu (edições de um módulo).
2. **Tela:** crie o componente em `src/modules/<módulo>/pages/` e registre-o em `pages` no mesmo `module.ts` (id do cartão → tela).
3. **Backend, se precisar do Windows:** crie `src-tauri/src/modules/<módulo>/<nome>/mod.rs`, declare `pub mod <nome>;` em `src-tauri/src/modules/<módulo>/mod.rs`, inclua-o no `use modules::<módulo>::{…}` do `lib.rs` e registre o comando em `generate_handler!`. Regras do projeto: o comando recebe só ids ou valores simples; caminhos, endereços e comandos ficam fixos no Rust; nada é executado por shell.
4. **Ponte com a interface:** `src/modules/<módulo>/<nome>/api.ts` chama o comando (`invoke`) e valida a resposta antes de exibir.
5. **Testes:** `tests/*.test.ts` (TypeScript) e `#[cfg(test)]` no Rust. O `tests/registry.test.ts` confere que um módulo não importa outro.
6. **Conferir:** `npm run typecheck`, `npm test` e, em `src-tauri`, `cargo test --lib`.

Se algo passa a ser usado por **mais de um módulo**, ele vai para `src/core/` (interface) ou `src-tauri/src/shared/` (backend).

Modelos para copiar:

| Se a função é... | Copie de |
|---|---|
| abrir um programa de terceiros, conferindo a assinatura | `src-tauri/src/modules/uteis/appkit/` + `src/modules/uteis/pages/ProgramPage.tsx` |
| baixar um instalador oficial | `src-tauri/src/shared/installer_download.rs` |
| gerar um arquivo numa pasta escolhida | `src-tauri/src/modules/sistema/battery/` + `src/modules/sistema/pages/BateriaInfoPage.tsx` |
| uma ação com confirmação e correções em sequência | `src-tauri/src/modules/impressoras/printers/` + `src/modules/impressoras/pages/` |
| só ler dados do Windows | `src-tauri/src/modules/sistema/license/` + `src/modules/sistema/pages/LicencaWindowsPage.tsx` |

## Estrutura

```
├── build.bat                 # Gera uma nova versão em dist/ (ver "Gerar uma nova versão")
├── index.html
├── tests/                    # Testes automatizados (*.test.ts), executados por "npm test"
├── scripts/
│   ├── build-release.ps1     # Chamado pelo build.bat: versão, testes, .exe único (64 bits) e instalador
│   ├── build-portable.ps1    # Executável único (app + lançador + WebView2) em release/
│   ├── sync-version.mjs      # Copia a versão do package.json para Tauri e Cargo
│   └── run-tests.mjs         # Executor dos testes (esbuild do Vite; entende o import.meta.glob)
├── app-icon.png              # Ícone-fonte (logotipo JP, 1024x1024) (gerar com npm run tauri:icon)
├── src/                      # Interface (React + TypeScript)
│   ├── main.tsx              # Ponto de entrada React
│   ├── core/                 # Tudo o que é compartilhado entre os módulos
│   │   ├── App.tsx           # Estado global, atalhos A–F, reinício do PC e composição da tela
│   │   ├── registry/         # Registro automático dos módulos (index.ts), defineModule (module.ts),
│   │   │                     #   busca, atalhos entre módulos e etiquetas dos cartões
│   │   ├── components/       # layout/ (AppShell, Sidebar, TopBar, busca), cards/, common/, feature/
│   │   ├── views/            # SectionView (grade de cartões), FeatureView (moldura das telas)
│   │   ├── styles/           # theme.css (tokens), global.css e pages/ (estilos usados pelas telas)
│   │   ├── logging/          # Logs da interface e ponte com os eventos "toolkit:log" do Rust
│   │   ├── lib/              # runtime (Tauri x navegador), validações, formatação, estado da sessão
│   │   ├── operations/       # Operações assíncronas: estados, progresso, cancelamento, erros
│   │   ├── summary/          # Indicadores do computador, painel Computador e privilégio de administrador
│   │   ├── services/         # Leituras usadas por vários módulos: system, health, license, bitlocker,
│   │   │                     #   programs, devices, drivers (pastas de destino), apps
│   │   ├── catalog/          # Especificações das funções de Manutenção e Úteis
│   │   ├── checklist/        # Estado do checklist pré-formatação (marcado por telas de A e B)
│   │   ├── embedded/         # Programas incluídos no app (AnyDesk, 3DP Chip)
│   │   ├── launchers/        # Abertura de links externos validados por domínio
│   │   ├── power/            # Reiniciar PC (botão da barra lateral)
│   │   ├── licensing/        # Reservado para a licença por chave do app (ainda não implementada)
│   │   └── types/            # Tipos compartilhados
│   └── modules/              # Um módulo por aba do menu lateral; cada um com module.ts + pages/
│       ├── formatacao/       # A — Backup Usuário, Backup de Drivers, BitLocker, Baixar ISOs (+ atalhos);
│       │                     #   checklist/ (painel e relatório do equipamento), userbackup/, netdriver/
│       ├── sistema/          # B — B1 a B8 (diagnóstico, dispositivos, programas, licença, rede, eventos, S.M.A.R.T., bateria)
│       ├── manutencao/       # C — limpeza por script, AnyDesk, buscar drivers (+ atalhos só no Manutencao.exe)
│       ├── uteis/            # D — Pack Apps, Pendrive Bootável (Rufus), HWMonitor
│       ├── impressoras/      # E — diagnóstico, correção automática e correções avançadas
│       └── desempenho/       # F — diagnóstico, otimização, limpeza, inicialização, serviços, rede, relatório e restauração
├── src-tauri/                # Backend (Rust)
│   ├── tauri.conf.json       # Nome, versão, janela, ícone e instalador (NSIS)
│   ├── build.rs              # Manifesto requireAdministrator (versão final)
│   ├── windows/hooks.nsh     # Instalador: atalho na Área de Trabalho
│   ├── capabilities/default.json  # Permissões mínimas (core:default)
│   └── src/
│       ├── lib.rs            # Registro dos comandos (generate_handler!)
│       ├── shared/           # Usado por vários módulos: ps, logging, system, system_drive, drivers,
│       │                     #   media, devices, bitlocker, netdiag, downloads, programas incluídos, power…
│       └── modules/          # formatacao/, sistema/, manutencao/, uteis/, impressoras/, desempenho/ (espelha src/modules)
├── launcher/                 # Lançador do executável único (escolhe 32/64 bits e instala o WebView2)
├── build/web/                # Interface compilada (gerada; fora do Git)
└── dist/                     # Versões finais geradas pelo build.bat (fora do Git)
```

## Navegação

- Menu lateral **[A] Formatação**, **[B] Sistema**, **[C] Manutenção**, **[D] Úteis**, **[E] Impressoras**, **[F] Desempenho** (gerado a partir de `src/modules/*/module.ts`). As teclas `A`–`F` também trocam de módulo.
- **Visual Dark Professional** (padrão; o botão da barra superior alterna para o tema claro). Cores, fontes e medidas ficam só em `src/core/styles/theme.css`.
- **Barra superior:** logotipo, busca global (`Ctrl+K`: ferramenta, código como "A1" ou nome do módulo), tema e data/hora.
- **Barra lateral:** módulos e, embaixo, o painel **Computador** (Windows, processador, RAM, disco principal e % usado), o status de administrador e internet e o botão Reiniciar PC.
- **Formatação e Sistema** mostram no topo os indicadores do computador (Windows, CPU, RAM, disco, ativação, BitLocker). Os valores vêm das leituras reais; o que não foi lido aparece como "Indisponível".
- **Cartões** iguais em todos os módulos (3, 2 ou 1 coluna conforme a largura). Etiquetas com legenda única: verde = funciona offline, azul = usa internet, amarelo = requer admin, vermelho = altera o disco (o ícone do cartão também fica vermelho).
- O app não tem mais o console inferior de eventos; os resultados aparecem nas próprias telas. Os eventos continuam sendo registrados internamente (módulo `logging`).

## Princípios de segurança

- Funções de **somente leitura** serão implementadas primeiro.
- Toda ação que altera arquivos exige confirmação; ações **críticas** (boot, partições, serviços) exigirão confirmação explícita com resumo do que será feito.
- O backend só expõe comandos registrados explicitamente em `lib.rs`, e a janela só recebe as permissões listadas em `capabilities/`.

## Roadmap

1. ✅ Estrutura, layout e console de logs
2. ✅ Módulo A, Formatação (ISOs, pendrive, backups, S.M.A.R.T.)
3. ✅ Módulo B, Sistema (diagnóstico, dispositivos, programas, licença, rede, eventos)
4. ✅ Módulo C, Manutenção (limpeza, BitLocker, AnyDesk, ativação, drivers)
5. ✅ Módulo D, Úteis (programas de terceiros, bateria, driver de rede)
6. ✅ Instalador (NSIS) e executável que sempre abre como administrador
7. A fazer: assinatura de código (certificado), baixar a ISO direto no A1, gravar o pendrive no A2
