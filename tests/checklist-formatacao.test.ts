// Aba Formatação: cartões em três grupos, atalho, checklist da formatação (um item por ferramenta) e relatório do equipamento.
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { buildEquipmentReport, equipmentFileName } from "../src/modules/formatacao/checklist/report";
import { CHECKLIST_ITEMS, computeItems, markChecklistDone, progress, resetChecklist, toggleChecklist, useChecklistState } from "../src/core/checklist/store";
import { ALL_MODULES, ALL_SECTIONS, MODULES, SECTIONS, hideRedundantShortcuts, selectModules } from "../src/core/registry";
import { findFeature, resolveFeature } from "../src/core/registry/shortcuts";
import { FEATURE_PAGES } from "../src/core/registry";
import { buildChips } from "../src/core/summary/chips";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");
const state = () => {
  let s: any;
  const Probe = () => {
    s = useChecklistState();
    return null;
  };
  renderToStaticMarkup(createElement(Probe));
  return s;
};

console.log("--- Cartões da aba Formatação ---");
// Definição completa (com o atalho de Programas, que só aparece no Formatacao.exe) e o que o app completo mostra.
const a = ALL_SECTIONS.find((s) => s.id === "formatacao")!;
const ids = a.features.map((f) => f.id);
const OWN = ["backup-usuario", "backup-drivers", "bitlocker", "baixar-isos", "pendrive-bootavel", "buscar-drivers", "pack-apps"];
check("8 cartões definidos (7 próprios + atalho de Programas), na ordem do trabalho", JSON.stringify(ids) === JSON.stringify(["backup-usuario", "backup-drivers", "programas-atalho", "bitlocker", "baixar-isos", "pendrive-bootavel", "buscar-drivers", "pack-apps"]));
check("app completo: os 7 cartões próprios, A1 a A7", JSON.stringify(SECTIONS.find((s) => s.id === "formatacao")!.features.map((f) => f.id)) === JSON.stringify(OWN) && SECTIONS.find((s) => s.id === "formatacao")!.features.map((f) => f.code).join() === "A1,A2,A3,A4,A5,A6,A7");
check("Formatacao.exe: os 8 cartões, atalho incluído", hideRedundantShortcuts(selectModules(ALL_MODULES, "formatacao"), ALL_MODULES)[0].features.length === 8);
check("três grupos: antes de formatar, mídia de instalação, depois de formatar", a.groups?.map((g) => g.id).join() === "antes,midia,depois" && a.features.every((f) => a.groups!.some((g) => g.id === f.group)));
check("grupos na ordem dos códigos", ["antes:A1,A2,A3", "midia:A4,A5", "depois:A6,A7"].every((x) => { const [g, codes] = x.split(":"); return a.features.filter((f) => f.group === g && !f.opens).map((f) => f.code).join() === codes; }));
check("Saúde do HD em Sistema e Remover Boot removido do app", SECTIONS.find((x) => x.id === "sistema")!.features.some((f) => f.id === "saude-hd") && !SECTIONS.some((s) => s.features.some((f) => f.id === "remover-boot")));
const get = (id: string) => a.features.find((f) => f.id === id)!;
check(
  "tags pedidas",
  JSON.stringify(get("backup-usuario").tags) === '["offline"]' &&
    JSON.stringify(get("backup-drivers").tags) === '["admin","offline"]' &&
    JSON.stringify(get("baixar-isos").tags) === '["internet"]' &&
    JSON.stringify(get("pendrive-bootavel").tags) === '["admin","disco"]',
);
check("Pendrive Bootável tem ícone vermelho (tag disco)", get("pendrive-bootavel").tags.includes("disco"));
check(
  "descrições pedidas",
  get("backup-drivers").description === "Todos os de terceiros (DISM) ou só o de rede." &&
    get("programas-atalho").description === "Lista para reinstalar depois." &&
    get("baixar-isos").description === "Imagens oficiais do Windows." &&
    get("pendrive-bootavel").description === "Escolher a ISO e o pendrive e gravar pelo Rufus.",
);
check("descrição do Backup Usuário bate com o que é copiado (pastas e favoritos dos navegadores)", /favoritos dos navegadores/i.test(get("backup-usuario").description) && /Imagens/.test(get("backup-usuario").description));
check("o card do BitLocker não promete salvar a chave", !/salvar a chave/i.test(get("bitlocker").description));

console.log("--- Atalhos ---");
check("Programas Instalados abre a MESMA ferramenta de Sistema (sem cópia)", resolveFeature(ALL_SECTIONS, get("programas-atalho")).id === "programas" && findFeature(SECTIONS, "programas")!.section.id === "sistema");
check("atalho não tem tela própria (não há cópia)", !FEATURE_PAGES["programas-atalho"]);
check("todo atalho aponta para uma tela registrada", ALL_SECTIONS.flatMap((s) => s.features).filter((f) => f.opens).every((f) => Boolean(FEATURE_PAGES[f.opens!])));
check("BitLocker, Pendrive e Buscar Drivers aparecem uma vez só no app completo", ["bitlocker", "pendrive-bootavel", "buscar-drivers"].every((id) => SECTIONS.flatMap((s) => s.features).filter((f) => f.id === id || f.opens === id).length === 1));

console.log("--- Checklist ---");
check("um item por ferramenta da aba (os 7 cartões próprios, na mesma ordem)", JSON.stringify(CHECKLIST_ITEMS.map((i) => i.card)) === JSON.stringify(OWN));
check("cada item abre um cartão da própria aba Formatação (nada de Sistema)", CHECKLIST_ITEMS.every((i) => findFeature(SECTIONS, i.card)?.section.id === "formatacao" && !findFeature(SECTIONS, i.card)!.feature.opens));
check("itens nos mesmos grupos dos cartões", CHECKLIST_ITEMS.every((i) => get(i.card).group === i.group));
check(
  "os 7 itens, na ordem",
  CHECKLIST_ITEMS.map((i) => i.label).join("|") === "Backup dos arquivos do usuário|Exportar drivers|Salvar chave do BitLocker|Baixar a ISO do Windows|Gravar o pendrive|Instalar drivers|Instalar programas",
);
resetChecklist();
check("começa com 0 de 7", progress(computeItems(state(), false)).done === 0 && progress(computeItems(state(), false)).total === 7);
markChecklistDone("backup-usuario");
let it = computeItems(state(), false);
check("ferramenta concluída → item 'Concluído' (automático)", it[0].status === "done" && it[0].by === "auto" && progress(it).done === 1);
toggleChecklist("backup-usuario", true);
it = computeItems(state(), false);
check("técnico desmarca manualmente um item automático", it[0].status === "pending");
markChecklistDone("backup-usuario");
check("nova conclusão da ferramenta volta a marcar", computeItems(state(), false)[0].status === "done");
toggleChecklist("pendrive", false);
it = computeItems(state(), false);
check("técnico marca manualmente (item manual)", it[4].status === "done" && it[4].by === "manual" && progress(it).done === 2);
check("BitLocker pendente quando está ligado", it[2].status === "pending");
it = computeItems(state(), true);
check("BitLocker desligado → 'Não se aplica' e conta como concluído", it[2].status === "na" && progress(it).done === 3);
check("itens que o app não comprova são manuais", CHECKLIST_ITEMS.filter((i) => !i.auto).map((i) => i.id).join() === "bitlocker,iso,pendrive,instalar-drivers");
resetChecklist();

console.log("--- Ligação com as ferramentas ---");
const has = (f: string, re: RegExp) => re.test(read(f));
check("Backup Usuário conclui só sem falhas", has("src/modules/formatacao/pages/BackupUsuarioPage.tsx", /if \(r\.failed === 0\) markChecklistDone\("backup-usuario"\)/));
check("Backup de Drivers (DISM) e driver de rede concluem 'Exportar drivers'", has("src/modules/formatacao/pages/BackupDriversPage.tsx", /markChecklistDone\("drivers"\)/) && has("src/modules/formatacao/pages/DriverRedeOffPanel.tsx", /markChecklistDone\("drivers"\)/));
check("Pack Apps conclui 'Instalar programas' só quando TODOS os escolhidos foram instalados", has("src/modules/formatacao/pages/PackAppsPage.tsx", /if \(!r\.result\.cancelled && r\.result\.apps\.length > 0 && ok === r\.result\.apps\.length\) markChecklistDone\("instalar-programas"\)/));
check("Programas Instalados e Licença (aba Sistema) não mexem mais no checklist", !has("src/modules/sistema/pages/ProgramasInstaladosPage.tsx", /markChecklistDone/) && !has("src/modules/sistema/pages/LicencaWindowsPage.tsx", /markChecklistDone/));
const panel = read("src/modules/formatacao/checklist/ChecklistPanel.tsx");
check("painel mostra 'X de 7', barra de progresso acessível e os grupos", /\{done\} de \{total\}/.test(panel) && /role="progressbar"/.test(panel) && /CHECKLIST_GROUPS\[group\]/.test(panel) && /Checklist da formatação/.test(panel));
check(
  "checklist só na aba Formatação (Desempenho tem o painel em tempo real)",
  MODULES.filter((m) => m.aside).map((m) => m.id).join() === "formatacao,desempenho" &&
    /aside: ChecklistPanel/.test(read("src/modules/formatacao/module.ts")) &&
    /aside=\{Aside \? <Aside onOpenTool=\{openToolById\} \/> : undefined\}/.test(read("src/core/App.tsx")),
);

console.log("--- Relatório do equipamento ---");
const none = { snapshot: { status: "loading" }, health: { status: "loading" }, license: { status: "unavailable", reason: "x" }, bitlocker: { status: "loading" } } as any;
const prog = (name: string, category: string, version: string | null = null) => ({ name, version, publisher: null, installDate: null, sizeBytes: null, category, scope: "machine", bits: null }) as any;
const text = buildEquipmentReport({
  chips: buildChips(none),
  items: computeItems(state(), true),
  programs: [prog("Zeta App", "app", "1.0"), prog("Alfa App", "update"), prog("Beta App", "app")],
  computer: "PC-TESTE",
  generatedAt: new Date(2026, 10, 7, 10, 30),
});
check("traz resumo, checklist e programas", /RESUMO DA MÁQUINA/.test(text) && /CHECKLIST DA FORMATAÇÃO \(1 de 7\)/.test(text) && /PROGRAMAS INSTALADOS/.test(text));
check("lista só programas (sem atualizações), em ordem alfabética", /2 programa\(s\)/.test(text) && text.indexOf("Beta App") < text.indexOf("Zeta App") && !/Alfa App/.test(text));
check("status do checklist: BitLocker 'Não se aplica'", /\[x\] Salvar chave do BitLocker — Não se aplica/.test(text) && /\[ \] Exportar drivers — Pendente/.test(text));
check("chips não lidos aparecem como carregando/indisponível, sem inventar valor", /- Windows: ainda carregando/.test(text) && /- Ativação: indisponível/.test(text));
check(
  "sem programas lidos, explica o motivo",
  /não pôde ser lida: sem permissão/.test(buildEquipmentReport({ chips: [], items: [], programs: null, programsNote: "A lista de programas não pôde ser lida: sem permissão", computer: null, generatedAt: new Date() })),
);
check(
  "sem chave de produto nem chave de recuperação (texto e código)",
  !/\b\d{6}-\d{6}-\d{6}\b/.test(text) &&
    !/[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}-[A-Z0-9]{5}/.test(text) &&
    /não contém chave de produto, chave de recuperação/.test(text) &&
    !/productKey|recoveryKey|RecoveryPassword/i.test(read("src/modules/formatacao/checklist/report.ts").replace(/\/\*[\s\S]*?\*\//g, "")),
);
check("nome do arquivo seguro", equipmentFileName("PC/../x", new Date(2026, 0, 5)) === "Equipamento_PCx_2026-01-05.txt");

console.log("--- Backend do relatório ---");
const rust = read("src-tauri/src/modules/formatacao/userbackup/mod.rs");
const cmd = rust.slice(rust.indexOf("pub fn save_equipment_report"));
check("grava na pasta do último backup (a interface não envia caminho)", /save_equipment_report\(state: tauri::State<'_, UserBackupState>, content: String, suggested_name: String\)/.test(rust) && /\.last_backup/.test(cmd));
check("nunca substitui arquivo (create_new) e limita o tamanho", /create_new\(true\)/.test(rust) && /MAX_EQUIPMENT_REPORT_BYTES/.test(rust));
check("comando registrado", /userbackup::save_equipment_report/.test(read("src-tauri/src/lib.rs")));
check("sem backup nesta sessão, o painel oferece 'Salvar como'", /saveReport\(text, name\)/.test(panel));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
