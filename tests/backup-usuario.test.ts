// A5 — Backup Usuário: validação das respostas, regras de início, operação com cópia simulada,
// tela no navegador e conferências do código (os originais nunca são alterados).
import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server.browser";
import { FeatureContext } from "../src/core/components/feature/FeatureContext";
import { SECTIONS } from "../src/core/registry";
import { BackupUsuarioPage } from "../src/modules/formatacao/pages/BackupUsuarioPage";
import { LogProvider } from "../src/core/logging/LogProvider";
import { toOperationError, type OperationContext, type OperationProgress } from "../src/core/operations/types";
import { cancelUserBackup, checkUserBackup, exportUserBackup, openUserBackupFolder, scanBrowserBookmarks, scanUserFolders } from "../src/modules/formatacao/userbackup/api";
import { browserTotals, requiredBytes, selectedBrowsers, selectedTotals, startBlockReason, userBackupOperation } from "../src/modules/formatacao/userbackup/backup";
import type { BackupResult, BrowserId, BrowserScan, FolderScan, UserBackupCheck, UserFolderId } from "../src/modules/formatacao/userbackup/types";
import { parseBackupResult, parseBrowserScans, parseFolderScans, parseUserBackupCheck } from "../src/modules/formatacao/userbackup/validate";

let fail = 0;
const check = (n: string, c: boolean, detail = "") => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}${!c && detail ? "  — " + detail : ""}`);
};
const read = (p: string) => readFileSync(p, "utf8");

const scan = (id: string, extra: Record<string, unknown> = {}) => ({
  id, label: id, path: `C:\\Users\\Teste\\${id}`, exists: true, files: 10, bytes: 1_000_000, links: 0, unreadable: 0, ...extra,
});
const rawScans = () => ["desktop", "documents", "downloads", "pictures", "videos"].map((id) => scan(id));
const dest = (extra: Record<string, unknown> = {}) => ({ status: "ok", detail: null, freeBytes: 50_000_000_000, totalBytes: 64_000_000_000, onSystemDrive: false, ...extra });
const rawCheck = (extra: Record<string, unknown> = {}) => ({ destination: dest(), running: false, ...extra });
const result = (extra: Record<string, unknown> = {}) => ({
  folder: "E:\\Backup\\Usuario_PC_2026-10-22_0930",
  folders: [
    { id: "documents", label: "Documentos", files: 85, bytes: 10_000_000 },
    { id: "desktop", label: "Área de Trabalho", files: 15, bytes: 5_000_000 },
  ],
  browsers: [],
  files: 100, bytes: 15_000_000, failed: 0, failures: [], skippedLinks: 3, missing: [], durationMs: 12_000, ...extra,
});
const profile = (dir: string, files = 2, bytes = 1000, name = dir) => ({ dir, name, files, bytes });
const bscan = (id: string, extra: Record<string, unknown> = {}) => ({
  id, label: id, status: "found", installed: true, path: `C:\\Users\\T\\AppData\\${id}`, profiles: [profile("Default", 2, 1000, "Pessoa 1")], emptyProfiles: 0, files: 2, bytes: 1000, ...extra,
});
const bnone = (id: string, status = "not-installed") => bscan(id, { status, installed: status !== "not-installed", path: null, profiles: [], files: 0, bytes: 0 });
const bres = (id: string, extra: Record<string, unknown> = {}) => ({ id, label: id, status: "copied", profiles: [profile("Default")], files: 2, bytes: 1000, detail: null, ...extra });

console.log("--- Validação: leitura das pastas ---");
check("cinco pastas aceitas", parseFolderScans(rawScans())?.length === 5);
check("pasta inexistente (zerada) aceita", parseFolderScans([scan("videos", { exists: false, path: null, files: 0, bytes: 0 })])?.[0].exists === false);
check("campo extra não é repassado", !JSON.stringify(parseFolderScans([scan("desktop", { secret: "XYZ" })])).includes("XYZ"));
for (const [name, v] of [
  ["não é lista", {}],
  ["id desconhecido", [scan("system32")]],
  ["id repetido", [scan("desktop"), scan("desktop")]],
  ["inexistente com arquivos", [scan("videos", { exists: false })]],
  ["bytes negativos", [scan("desktop", { bytes: -1 })]],
  ["sem rótulo", [scan("desktop", { label: "" })]],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseFolderScans(v) === null);
}

console.log("--- Validação: verificação do destino ---");
check("resposta completa aceita", parseUserBackupCheck(rawCheck())?.destination?.status === "ok");
check("sem destino (null) aceito", parseUserBackupCheck(rawCheck({ destination: null }))?.destination === null);
check("destino recusado com motivo aceito", parseUserBackupCheck(rawCheck({ destination: dest({ status: "invalid", detail: "A pasta não existe." }) }))?.destination?.status === "invalid");
for (const [name, v] of [
  ["nula", null],
  ["sem 'running'", { destination: null }],
  ["destino recusado sem motivo", rawCheck({ destination: dest({ status: "invalid", detail: null }) })],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseUserBackupCheck(v) === null);
}

console.log("--- Validação: resultado ---");
check("resultado coerente aceito", parseBackupResult(result())?.files === 100);
check("com falhas listadas aceito", parseBackupResult(result({ failed: 5, failures: ["C:\\a.txt: acesso negado ou arquivo em uso"] }))?.failed === 5);
for (const [name, v] of [
  ["nulo", null],
  ["sem pasta", result({ folder: "" })],
  ["total diferente da soma das pastas", result({ files: 99 })],
  ["bytes diferentes da soma", result({ bytes: 1 })],
  ["nada copiado", result({ folders: [{ id: "documents", label: "Documentos", files: 0, bytes: 0 }], files: 0, bytes: 0 })],
  ["mais falhas listadas do que contadas", result({ failed: 0, failures: ["x"] })],
  ["sem pastas", result({ folders: [], files: 0, bytes: 0 })],
  ["duração inválida", result({ durationMs: -5 })],
] as [string, unknown][]) {
  check(`recusado: ${name}`, parseBackupResult(v) === null);
}

console.log("--- Validação: favoritos dos navegadores ---");
check("leitura dos navegadores aceita (encontrado, sem favoritos e não instalado)", parseBrowserScans([bscan("chrome"), bnone("edge", "no-bookmarks"), bnone("firefox")])?.length === 3);
check("nome do perfil preservado com a pasta original", parseBrowserScans([bscan("chrome")])?.[0].profiles[0].dir === "Default");
for (const [name, v] of [
  ["navegador desconhecido", [bscan("iexplore")]],
  ["navegador repetido", [bscan("chrome"), bscan("chrome")]],
  ["pasta de perfil com caminho", [bscan("chrome", { profiles: [profile("..\\..\\Windows")] })]],
  ["pasta de perfil '..'", [bscan("chrome", { profiles: [profile("..")] })]],
  ["total diferente da soma dos perfis", [bscan("chrome", { files: 3 })]],
  ["'found' sem perfis", [bscan("chrome", { profiles: [], files: 0, bytes: 0 })]],
  ["perfis com status 'not-installed'", [bscan("chrome", { status: "not-installed" })]],
] as [string, unknown][]) {
  check(`recusada: ${name}`, parseBrowserScans(v) === null);
}
check("resultado com favoritos (pastas + navegadores) aceito", parseBackupResult(result({ browsers: [bres("chrome"), bres("edge", { status: "not-installed", profiles: [], files: 0, bytes: 0, detail: "Não está instalado." })], files: 102, bytes: 15_001_000 }))?.browsers.length === 2);
check("backup só de favoritos (sem pastas) aceito", parseBackupResult(result({ folders: [], browsers: [bres("firefox")], files: 2, bytes: 1000 }))?.files === 2);
for (const [name, v] of [
  ["total sem somar os favoritos", result({ browsers: [bres("chrome")] })],
  ["'copiado' sem arquivos", result({ browsers: [bres("chrome", { profiles: [], files: 0, bytes: 0 })] })],
  ["'não instalado' com arquivos", result({ browsers: [bres("chrome", { status: "not-installed" })], files: 102, bytes: 15_001_000 })],
  ["sem a lista de navegadores", { ...result(), browsers: undefined }],
] as [string, unknown][]) {
  check(`recusado: ${name}`, parseBackupResult(v) === null);
}

console.log("--- Regras para iniciar ---");
const scans = parseFolderScans(rawScans()) as FolderScan[];
const all = new Set<UserFolderId>(["desktop", "documents", "downloads", "pictures", "videos"]);
const chk = (extra: Record<string, unknown> = {}) => parseUserBackupCheck(rawCheck(extra)) as UserBackupCheck;
check("tudo certo: pode iniciar", startBlockReason(scans, all, chk(), "E:\\Backup", true) === null);
check("sem leitura das pastas: bloqueado", startBlockReason(null, all, chk(), "E:\\Backup", true) !== null);
check("nenhuma pasta nem navegador marcados: bloqueado", startBlockReason(scans, new Set(), chk(), "E:\\Backup", true) === "Selecione ao menos uma pasta ou navegador.");
const bscans = parseBrowserScans([bscan("chrome", { files: 2, bytes: 1000 }), bnone("edge", "no-bookmarks"), bnone("firefox")]) as BrowserScan[];
const bsel = (ids: string[]) => ({ scans: bscans, selected: new Set(ids as BrowserId[]) });
check("só favoritos (nenhuma pasta): pode iniciar", startBlockReason(scans, new Set(), chk(), "E:\\Backup", true, bsel(["chrome"])) === null);
check("só navegadores sem favoritos: bloqueado com aviso", startBlockReason(scans, new Set(), chk(), "E:\\Backup", true, bsel(["edge", "firefox"])) === "Os navegadores selecionados não têm favoritos.");
check("navegadores ainda não lidos: aguarda", startBlockReason(scans, new Set(), chk(), "E:\\Backup", true, { scans: null, selected: new Set<BrowserId>(["chrome"]) }) === "Aguardando a leitura dos navegadores.");
check("só entram os navegadores marcados COM favoritos", selectedBrowsers(bscans, new Set<BrowserId>(["chrome", "edge", "firefox"])).map((b) => b.id).join() === "chrome");
check("favoritos entram no espaço necessário", browserTotals(bscans, new Set<BrowserId>(["chrome"])).bytes === 1000 && /Espaço insuficiente/.test(startBlockReason(scans, new Set(), chk({ destination: dest({ freeBytes: 64 * 1024 * 1024 }) }), "E:\\B", true, bsel(["chrome"])) ?? ""));
check("pastas selecionadas inexistentes: bloqueado", startBlockReason([scan("videos", { exists: false, files: 0, bytes: 0, path: null }) as unknown as FolderScan], new Set<UserFolderId>(["videos"]), chk(), "E:\\B", true)?.includes("não existem") === true);
check("pastas vazias: bloqueado", startBlockReason(scans.map((s) => ({ ...s, files: 0, bytes: 0 })), all, chk(), "E:\\B", true)?.includes("vazias") === true);
check("sem destino: bloqueado", startBlockReason(scans, all, chk(), "  ", true) === "Escolha a pasta de destino.");
check("texto inválido: bloqueado", startBlockReason(scans, all, chk(), "Backup", false) === "Corrija a pasta de destino.");
check("sem verificação: bloqueado", startBlockReason(scans, all, null, "E:\\Backup", true) !== null);
check("em andamento: bloqueado", startBlockReason(scans, all, chk({ running: true }), "E:\\Backup", true)?.includes("andamento") === true);
check("destino recusado: mostra o motivo do backend", startBlockReason(scans, all, chk({ destination: dest({ status: "invalid", detail: "O destino está dentro de uma pasta que será copiada." }) }), "E:\\X", true)?.includes("dentro de uma pasta") === true);
check("espaço insuficiente: bloqueado com valores", /Espaço insuficiente: .* livres, cerca de .* necessários/.test(startBlockReason(scans, all, chk({ destination: dest({ freeBytes: 1_000_000 }) }), "E:\\Backup", true) ?? ""));
check("espaço não informado: não bloqueia", startBlockReason(scans, all, chk({ destination: dest({ freeBytes: null }) }), "E:\\Backup", true) === null);
check("só a seleção entra no espaço necessário", startBlockReason(scans, new Set<UserFolderId>(["videos"]), chk({ destination: dest({ freeBytes: 70 * 1024 * 1024 }) }), "E:\\B", true) === null);
check("totais: soma só as selecionadas e existentes", JSON.stringify(selectedTotals(scans, new Set<UserFolderId>(["desktop", "videos"]))) === JSON.stringify({ files: 20, bytes: 2_000_000, folders: 2 }));
check("espaço necessário: total + 5% + 64 MiB", requiredBytes(0) === 64 * 1024 * 1024 && requiredBytes(1000) === 1000 + 50 + 64 * 1024 * 1024);

console.log("--- Operação (cópia simulada) ---");
const ctx = (signal = new AbortController().signal) => {
  const progress: Partial<OperationProgress>[] = [];
  const ctx: OperationContext = { signal, progress: (p) => progress.push(p), log: () => {} };
  return { ctx, progress };
};
{
  const saved: BackupResult[] = [];
  const op = userBackupOperation("  E:\\Backup  ", ["documents", "desktop"], ["chrome", "firefox"], async (d, folders, browsers, onProgress) => {
    check("destino enviado sem espaços nas pontas", d === "E:\\Backup");
    check("pastas enviadas como ids", folders.join(",") === "documents,desktop");
    check("navegadores enviados como ids", browsers.join(",") === "chrome,firefox");
    onProgress({ percent: 40, stage: "Copiando Documentos…" });
    return parseBackupResult(result())!;
  }, () => {}, (r) => saved.push(r));
  check("definição: A1, sem administrador, cancelável entre etapas", op.code === "A1" && op.requiresAdmin === "nao" && op.cancelPolicy === "between-steps" && typeof op.run === "function");
  const { ctx: cx, progress } = ctx();
  const r = await op.run!(cx);
  check("sucesso: resultado devolvido e guardado", r.files === 100 && saved.length === 1 && saved[0].folder === r.folder);
  check("progresso repassado", progress.length === 1 && progress[0].percent === 40);
}
{
  const saved: BackupResult[] = [];
  const op = userBackupOperation("E:\\Backup", ["documents"], [], async () => {
    throw { code: "INSUFFICIENT_SPACE", message: "Espaço insuficiente no destino.", recoverable: true };
  }, () => {}, (r) => saved.push(r));
  let err: unknown = null;
  try {
    await op.run!(ctx().ctx);
  } catch (e) {
    err = e;
  }
  const oe = toOperationError(err);
  check("erro do backend: operação falha (não conta como concluída)", oe.code === "INSUFFICIENT_SPACE" && oe.recoverable);
  check("erro do backend: nada é guardado como último backup", saved.length === 0);
}
{
  let cancels = 0;
  const ac = new AbortController();
  const op = userBackupOperation("E:\\Backup", ["documents"], [], async () => {
    ac.abort();
    return parseBackupResult(result())!;
  }, () => void cancels++, () => {});
  await op.run!(ctx(ac.signal).ctx);
  check("cancelamento do técnico é repassado ao backend", cancels === 1);
}

console.log("--- Navegador: nada é executado ---");
check("leitura das pastas indisponível", (await scanUserFolders()).status === "unavailable");
check("verificação indisponível", (await checkUserBackup("E:\\Backup", ["documents"])).status === "unavailable");
check("leitura dos navegadores indisponível", (await scanBrowserBookmarks()).status === "unavailable");
check("abrir pasta indisponível", (await openUserBackupFolder()).ok === false);
await cancelUserBackup();
let browserErr: unknown = null;
try {
  await exportUserBackup("E:\\Backup", ["documents"], ["chrome"], () => {});
} catch (e) {
  browserErr = e;
}
check("cópia recusada com código UNAVAILABLE", toOperationError(browserErr).code === "UNAVAILABLE");

console.log("--- Tela ---");
const feature = SECTIONS.find((s) => s.id === "formatacao")!.features.find((f) => f.id === "backup-usuario")!;
check("cartão: 'Backup Usuário', disponível", feature.title === "Backup Usuário" && feature.status === "disponivel");
const html = renderToStaticMarkup(
  createElement(LogProvider, null, createElement(FeatureContext.Provider, { value: { feature, runtime: "browser" } }, createElement(BackupUsuarioPage))),
);
const plain = html.replace(/<[^>]+>/g, " ");
check("cinco pastas listadas", ["Área de Trabalho", "Documentos", "Downloads", "Imagens", "Vídeos"].every((n) => plain.includes(n)));
check("botão 'Iniciar backup' desabilitado no navegador", /<button[^>]*disabled=""[^>]*title="disponível apenas no aplicativo desktop."[^>]*>.*?Iniciar backup/.test(html));
check("sem backup anterior: painel de resultado oculto", !plain.includes("Último backup"));
check("painel 'Favoritos dos navegadores' presente", plain.includes("Favoritos dos navegadores") && plain.includes("Favoritos_Navegadores"));

console.log("--- Código: segurança ---");
const rustFiles = ["mod", "parse", "win", "browsers"].map((f) => read(`src-tauri/src/modules/formatacao/userbackup/${f}.rs`).replace(/\r\n/g, "\n"));
const rust = rustFiles.join("\n");
// Código de produção de cada arquivo (sem os módulos de teste, que criam e apagam pastas temporárias).
const rustCode = rustFiles.map((s) => s.split("#[cfg(test)]\nmod tests")[0]).join("\n");
check("conferência cobre os quatro arquivos", rustFiles.every((s) => s.length > 300) && rustCode.includes("SHGetKnownFolderPath") && rustCode.includes("fn run_backup"));
for (const bad of ["remove_dir", "rename(", "fs::write", "ShellExecute", "runas", "Command::new", "Wow64", "set_permissions"]) {
  check(`não usa ${bad}`, !rustCode.includes(bad));
}
check("única exclusão: cópia parcial criada pelo próprio app (remove_file só em `dst`)", (rustCode.match(/remove_file\(/g) ?? []).length === 2 && !/remove_file\((src|&path|path)\b/.test(rustCode));
check("sem modo mover", !/bmoverb|bmove_file|fs::rename/i.test(rustCode.replace(/\/\/.*$/gm, "")));
check("caminhos de origem vêm do Windows (pastas conhecidas), não da interface", /fn export_user_backup\(\s*app: AppHandle,\s*destination: String,\s*folders: Vec<String>,\s*browsers: Option<Vec<String>>,/.test(rust) && !rust.includes("source: String"));
check("favoritos: AppData pelas pastas conhecidas do Windows (sem caminho fixo de usuário)", rustCode.includes("FOLDERID_LocalAppData") && rustCode.includes("FOLDERID_RoamingAppData") && !/C:\\\\Users/i.test(rustCode));
check("favoritos: ids de navegador validados (INVALID_BROWSERS)", rust.includes("normalize_browser_ids") && rust.includes("INVALID_BROWSERS"));
check("favoritos: nomes de perfil lidos de arquivos passam por safe_component", (rustCode.match(/safe_component\(/g) ?? []).length >= 5);
check("favoritos: só arquivos de favoritos (sem cookies, senhas, histórico do Chromium ou caches)", !/"(Cookies|Login Data|History|Web Data|cookies\.sqlite|logins\.json|key4\.db|cache2)"/.test(rustCode));
check("favoritos: navegador com falha não interrompe (copy_browser devolve o status)", rustCode.includes("fn copy_browser") && rustCode.includes('"partial"'));
check("ids desconhecidos recusados antes de copiar", rust.includes("normalize_ids(&folders)") && rust.includes("INVALID_FOLDERS"));
check("links e junções ignorados", rustCode.includes("is_symlink()") && rustCode.includes("links += 1"));
check("destino dentro da origem recusado", rustCode.includes("is_inside(p, s)"));
check("pasta de backup sempre nova (create_dir, nunca create_dir_all na raiz)", /std::fs::create_dir\(&dir\)/.test(rustCode));
check("conferência de arquivos e bytes (INCOMPLETE)", rustCode.includes('"INCOMPLETE"') && rustCode.includes("dest_stats(&dst)"));
check("falhas listadas, nunca omitidas", rustCode.includes("fn fail(") && rustCode.includes("failures"));
check("execução em thread de bloqueio (interface não trava)", /export_user_backup[\s\S]{0,500}spawn_blocking/.test(rust));
check("uma cópia por vez (BUSY)", rust.includes('"BUSY"'));
check("'Abrir pasta' só abre o último backup (sem caminho vindo da interface)", /fn open_user_backup_folder\(app: AppHandle, state: [^)]*\)/.test(rust));
const lib = read("src-tauri/src/lib.rs");
check("comandos da A1 registrados", ["scan_user_folders", "scan_browser_bookmarks", "check_user_backup", "export_user_backup", "cancel_user_backup", "open_user_backup_folder"].every((n) => lib.includes(`userbackup::${n}`)));
check("permissões inalteradas (core:default)", JSON.stringify(JSON.parse(read("src-tauri/capabilities/default.json")).permissions) === '["core:default"]');

process.exit(fail ? 1 : 0);
