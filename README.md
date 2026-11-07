# JP Windows Toolkit

Aplicativo desktop para Windows voltado a técnicos de informática: preparação para formatação, diagnóstico, manutenção e backup de computadores.

> **Status:** os 24 cartões dos módulos A a D têm função real no aplicativo desktop (no navegador, só a interface). O que altera o sistema pede confirmação e, quando precisa, administrador (a versão final sempre abre como administrador). O botão "Reiniciar PC" da barra lateral agenda o reinício em 30 segundos (cancelável).

### Estado das funções

| Módulo | Funções | O que fazem |
|---|---|---|
| **A** Formatação | A1–A5 (sem A3 e A6, que passaram para C6 e B7). A aba tem o painel "Checklist pré-formatação" e o relatório do equipamento (TXT, salvo na pasta do último backup do usuário) | A1 abre as páginas oficiais da Microsoft (não baixa ISO). O Pendrive Virtual (D7, aba Úteis) identifica ISO e discos (**não grava**). C6 (Remover Boot, aba Manutenção) lê o BCD e remove UMA entrada por vez, só se passar em todas as proteções, com cópia de segurança do BCD antes (exige administrador). A4 exporta drivers (DISM) ou só o de rede para uso offline, e A5 copia as pastas do usuário: só cópia. B7 (Saúde do HD, aba Sistema) lê o S.M.A.R.T. |
| **B** Sistema | B1–B7 | Somente leitura: diagnóstico, dispositivos/drivers, programas instalados, licença, rede e eventos críticos. |
| **C** Manutenção | C1–C6 | C1 mede, limpa e otimiza (confirmação e administrador). C2 consulta o BitLocker. C3 baixa o instalador oficial do AnyDesk (assinatura conferida). C4 consulta a licença, abre Ativação, pede ativação online oficial e troca Home → Pro. C5 identifica drivers de rede/vídeo/áudio e abre páginas oficiais. |
| **D** Úteis | D1–D6 (sem D3; D8 virou modo do A4) | D1 instala 4 programas pelo winget (CCleaner também por instalador oficial). D2 Rufus, D4 CPU-Z e D5 HWMonitor: localizam, conferem a assinatura e abrem. D6 gera o relatório de bateria. |

Programas de terceiros só são abertos com assinatura digital válida do fabricante, e nenhum instalador é ignorado quando o hash ou a assinatura não conferem.

## Tecnologias

- [Tauri 2](https://tauri.app) (janela desktop + backend em Rust)
- React 18 + TypeScript
- Vite 5
- CSS puro com variáveis (tema em `src/styles/theme.css`)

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
| `npm run build` | Checa tipos e gera o frontend em `dist/` |
| `npm run preview` | Serve o conteúdo de `dist/` |
| `npm run typecheck` | Apenas checagem de tipos TypeScript |
| `npm test` | Executa os testes de `tests/` (use `npm test -- nome` para filtrar) |
| `npm run tauri:icon` | Gera os ícones em `src-tauri/icons/` |
| `npm run tauri:dev` | Abre o app desktop em modo desenvolvimento (sem administrador) |
| `npm run dev:admin` | Abre o app desktop em desenvolvimento **como administrador** (pede o UAC) |
| `npm run tauri:build` | Gera o instalador (NSIS) em `src-tauri/target/release/bundle/` |

## Gerar o .exe (versão final)

```powershell
npm install            # só na primeira vez
npm run tauri build
```

A primeira compilação leva alguns minutos. Os arquivos ficam em `src-tauri/target/release/`:

| Arquivo | O que é |
|---|---|
| `jp-windows-toolkit.exe` | O programa. Abre sempre como administrador (o Windows pede o UAC). |
| `bundle/nsis/JP Windows Toolkit_0.1.0_x64-setup.exe` | Instalador do programa. |

Uma cópia dos dois é guardada em `release/` na raiz do projeto (pasta ignorada pelo Git). Como o executável não tem certificado de código, o Windows mostra "editor desconhecido" no UAC e pode avisar no SmartScreen.

## Como alterar ou adicionar uma função

O código é todo aberto: a interface (React + TypeScript) fica em `src/` e o backend (Rust) em `src-tauri/src/`. Para testar enquanto mexe, use `npm run dev:admin` (abre o app como administrador; o que você muda na interface aparece na hora).

Para **acrescentar uma função**:

1. **Cartão:** inclua o item em `src/data/sections.ts` (id, código, título, ícone, impacto e status).
2. **Tela:** crie o componente em `src/features/<módulo>/` e registre-o em `src/features/index.ts` (id do cartão → tela).
3. **Backend, se precisar do Windows:** crie `src-tauri/src/<nome>/mod.rs`, declare `mod <nome>;` em `lib.rs` e registre o comando em `generate_handler!`. Regras do projeto: o comando recebe só ids ou valores simples; caminhos, endereços e comandos ficam fixos no Rust; nada é executado por shell.
4. **Ponte com a interface:** `src/<nome>/api.ts` chama o comando (`invoke`) e valida a resposta antes de exibir.
5. **Testes:** `tests/*.test.ts` (TypeScript) e `#[cfg(test)]` no Rust.
6. **Conferir:** `npm run typecheck`, `npm test` e, em `src-tauri`, `cargo test --lib`.

Modelos para copiar:

| Se a função é... | Copie de |
|---|---|
| abrir um programa de terceiros, conferindo a assinatura | `src-tauri/src/appkit/` + `src/features/uteis/ProgramPage.tsx` |
| baixar um instalador oficial | `src-tauri/src/installer_download.rs` |
| gerar um arquivo numa pasta escolhida | `src-tauri/src/battery/` + `src/features/uteis/BateriaInfoPage.tsx` |
| uma ação perigosa (confirmação, cópia de segurança, proteções) | `src-tauri/src/bcd/remove.rs` + `src/features/formatacao/RemoverBootPage.tsx` |
| só ler dados do Windows | `src-tauri/src/license/` + `src/features/sistema/LicencaWindowsPage.tsx` |

## Estrutura

```
├── index.html
├── tests/                    # Testes automatizados (*.test.ts), executados por "npm test"
├── scripts/run-tests.mjs     # Executor dos testes (usa o esbuild do Vite; sem dependências extras)
├── app-icon.png              # Ícone-fonte (logotipo JP, 1024x1024) (gerar com npm run tauri:icon)
├── src/
│   ├── main.tsx              # Ponto de entrada React
│   ├── App.tsx               # Estado global e composição da tela
│   ├── components/
│   │   ├── layout/           # AppShell, Sidebar, TopBar
│   │   ├── cards/            # FeatureCard, FeatureGrid
│   │   ├── console/          # LogConsole (reutilizável), LogLine
│   │   ├── common/           # Icon, Toast, ConfirmDialog (reservado p/ ações críticas)
│   │   └── feature/          # Blocos das telas: Panel, Notice, Badge, PendingAction, DestinationField...
│   ├── features/
│   │   ├── index.ts          # Registro: id do cartão -> tela
│   │   ├── formatacao/       # A1 Baixar ISOs (integrada: abre as páginas oficiais da Microsoft;
│   │   │                     #   não baixa arquivos). A2 Pendrive Virtual: fase de identificação
│   │   │                     #   (somente leitura; "Gravar" desabilitado). A3 (leitura e remoção de entradas do BCD), A4 (backup de
│   │   │                     #   drivers), A5 (backup do usuário), A6 (S.M.A.R.T.)
│   │   ├── sistema/          # B1 Diagnóstico, B2 Dispositivos e Drivers, B3 Programas Instalados, B4 Licença do Windows, B5 Rede, B6 Eventos Críticos
│   │   ├── manutencao/       # C1–C5: uma tela por função (limpeza, BitLocker, AnyDesk, ativação, drivers)
│   │   └── uteis/            # D1 Pack Apps, D2 Rufus, D4 CPU-Z, D5 HWMonitor (programas de terceiros), D6 Bateria Info
│   ├── apps/                 # Detecção de programas instalados (instalado / disponível / não verificado)
│   ├── media/                # A2: tipos, validação, chamadas e regras de revisão (sem gravação)
│   ├── launchers/            # Abertura de links externos validados por domínio
│   ├── system/               # Camada de acesso ao sistema: tipos, provedores, hook de coleta
│   ├── operations/           # Operações assíncronas: estados, progresso, cancelamento, erros
│   │                         #   e contrato previsto com o backend (backendContract.ts)
│   ├── views/                # SectionView (grade de cartões), FeatureView (moldura das telas)
│   ├── data/                 # sections.ts, windowsIsos.ts, maintenanceActions.ts, cleanupPlan.ts,
│   │                         #   appCatalog.ts (páginas oficiais), utilityTools.ts
│   ├── lib/validation/       # Validações locais: fonte oficial (URL) e pasta de destino
│   ├── logging/
│   │   ├── LogProvider.tsx   # Estado dos logs + hooks useLog() / useLogEntries()
│   │   ├── levels.ts         # Níveis, etiquetas e formatação (fonte única)
│   │   └── backendBridge.ts  # Escuta eventos "toolkit:log" vindos do Rust
│   ├── lib/runtime.ts        # Detecção Tauri x navegador e chamadas ao backend
│   ├── styles/               # theme.css (tokens) e global.css
│   └── types/                # Tipos compartilhados
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/default.json  # Permissões mínimas (core:default)
    └── src/                  # main.rs, lib.rs (comandos "ping", "get_system_drive", "get_system_snapshot",
                              #   "open_official_link"), logging.rs (contrato de logs),
                              #   media/ (A2: seleção/inspeção de ISO e identificação de discos,
                              #   somente leitura; NENHUMA operação de gravação),
                              #   official_links.rs (lista fixa de páginas oficiais da aba D; plugin opener
                              #   usado só pelo Rust, sem permissões "opener:*" para a interface),
                              #   system_drive.rs (unidade do Windows),
                              #   system/ (leitura da aba B: registro, memória, discos, unidades, rede;
                              #   somente leitura, sem administrador, sem número de série nem MAC)
```

## Navegação

- Menu lateral **[A] Formatação**, **[B] Sistema**, **[C] Manutenção**, **[D] Úteis**. As teclas `A`–`D` também trocam de módulo.
- Cartões em **ciano** são funções comuns; cartões em **roxo** são funções críticas (boot, partições, serviços). O rodapé de cada cartão indica o impacto (somente leitura, altera arquivos, crítico).
- O console inferior mostra os eventos da interface e uma barra de status (estado, painel, ambiente). Pode ser recolhido, copiado e limpo.

## Princípios de segurança

- Funções de **somente leitura** serão implementadas primeiro.
- Toda ação que altera arquivos exige confirmação; ações **críticas** (boot, partições, serviços) exigirão confirmação explícita com resumo do que será feito.
- O backend só expõe comandos registrados explicitamente em `lib.rs`, e a janela só recebe as permissões listadas em `capabilities/`.

## Roadmap

1. ✅ Estrutura, layout e console de logs
2. ✅ Módulo A, Formatação (ISOs, pendrive, BCD, backups, S.M.A.R.T.)
3. ✅ Módulo B, Sistema (diagnóstico, dispositivos, programas, licença, rede, eventos)
4. ✅ Módulo C, Manutenção (limpeza, BitLocker, AnyDesk, ativação, drivers)
5. ✅ Módulo D, Úteis (programas de terceiros, bateria, driver de rede)
6. ✅ Instalador (NSIS) e executável que sempre abre como administrador
7. A fazer: assinatura de código (certificado), baixar a ISO direto no A1, gravar o pendrive no A2
