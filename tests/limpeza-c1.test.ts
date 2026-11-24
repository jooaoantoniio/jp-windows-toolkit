// C1 — Limpeza / Otimização (fase de análise): validação da resposta do backend e garantias de somente leitura.
import { readFileSync } from "node:fs";
import { parseCleanupAnalysis } from "../src/modules/manutencao/cleanup/api";
import { CLEANUP_CATEGORIES } from "../src/modules/manutencao/data/cleanupPlan";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};

const ids = CLEANUP_CATEGORIES.map((c) => c.id);
const cat = (id: string, over: object = {}) => ({ id, status: "ok", bytes: 10, files: 2, unreadable: 0, ...over });
const good = { readAtMs: 1, categories: ids.map((id) => cat(id)) };

check("resposta válida é aceita", parseCleanupAnalysis(good, ids)?.categories.length === ids.length);
check("categoria desconhecida descarta a leitura", parseCleanupAnalysis({ ...good, categories: [cat("documentos")] }, ids) === null);
check("categoria repetida descarta a leitura", parseCleanupAnalysis({ ...good, categories: [cat(ids[0]), cat(ids[0])] }, ids) === null);
check("status inválido descarta a leitura", parseCleanupAnalysis({ ...good, categories: [cat(ids[0], { status: "x" })] }, ids) === null);
check("bytes negativo descarta a leitura", parseCleanupAnalysis({ ...good, categories: [cat(ids[0], { bytes: -1 })] }, ids) === null);
check("campo extra não chega à interface", !("path" in (parseCleanupAnalysis({ ...good, categories: [cat(ids[0], { path: "C:\\x" })] }, ids)?.categories[0] ?? {})));
check("não-objeto é descartado", parseCleanupAnalysis(null, ids) === null && parseCleanupAnalysis("x", ids) === null);

// O backend lista exatamente as mesmas categorias da interface e nunca altera arquivos.
const rust = readFileSync("src-tauri/src/modules/manutencao/cleanup/mod.rs", "utf8");
const code = rust.split("#[cfg(test)]")[0];
check("backend e interface têm as mesmas categorias", ids.every((id) => code.includes(`"${id}"`)));
check("backend não apaga nem altera arquivos", !/remove_file|remove_dir|fs::write|fs::rename|File::create|set_permissions|Command::new/.test(code));
check("backend não segue links nem junções", code.includes("symlink_metadata") && code.includes("0x400"));
check("pastas pessoais nunca aparecem na lista", !/Documents|Desktop|Downloads|Pictures|Videos|Music/i.test(code));


// Remoção: só a lista fixa, só o conteúdo, sem seguir links; interface envia apenas ids.
const clean = readFileSync("src-tauri/src/modules/manutencao/cleanup/clean.rs", "utf8").split("#[cfg(test)]")[0];
check("remoção valida ids contra a lista fixa", clean.includes("normalize_ids") && clean.includes("CATEGORY_IDS"));
check("remoção não segue links nem junções", clean.includes("is_reparse_point") && clean.includes("symlink_metadata"));
check("remoção não usa remove_dir_all nem comandos externos além do sc.exe", !clean.includes("remove_dir_all") && (clean.match(/Command::new/g) ?? []).length === 1 && clean.includes("sc.exe"));
check("cache do Windows Update exige administrador", clean.includes("admin-required") && clean.includes("is_elevated"));
check("a pasta da categoria é mantida (só o conteúdo é removido)", !clean.includes("remove_dir(root") && !clean.includes("remove_dir(&root"));

// Otimização: letras validadas, TRIM só em SSD, defrag só em HD.
const opt = readFileSync("src-tauri/src/modules/manutencao/cleanup/optimize.rs", "utf8").split("#[cfg(test)]")[0];
check("otimização valida letras de unidade", opt.includes("normalize_letters") && opt.includes("is_ascii_uppercase"));
check("otimização exige administrador", opt.includes("ELEVATION_REQUIRED") && opt.includes("is_elevated"));
check("só duas chamadas ao Optimize-Volume (TRIM e defrag)", (opt.match(/Optimize-Volume -DriveLetter/g) ?? []).length === 2);

import { parseOptimization, parseCleanupResult } from "../src/modules/manutencao/cleanup/api";
const drive = (over: object = {}) => ({ drive: "C:", media: "ssd", fileSystem: "NTFS", action: "trim", done: null, error: null, ...over });
check("otimização válida é aceita", parseOptimization([drive(), drive({ drive: "D:", media: "hdd", action: "defrag" })])?.length === 2);
check("defrag em SSD é recusado", parseOptimization([drive({ action: "defrag" })]) === null);
check("TRIM em tipo desconhecido é recusado", parseOptimization([drive({ media: "unknown" })]) === null);
check("unidade inválida é recusada", parseOptimization([drive({ drive: "C:\\" })]) === null && parseOptimization([drive({ drive: "c:" })]) === null);
check("unidade repetida é recusada", parseOptimization([drive(), drive()]) === null);
check("lista vazia de unidades é aceita", parseOptimization([])?.length === 0);
const res = (over: object = {}) => ({ finishedAtMs: 1, cancelled: false, categories: [{ id: ids[0], status: "ok", freedBytes: 1, removedFiles: 1, failedFiles: 0, failedSamples: [] }], ...over });
check("resultado de limpeza válido é aceito", parseCleanupResult(res(), ids)?.categories.length === 1);
check("resultado com categoria desconhecida é recusado", parseCleanupResult(res({ categories: [{ id: "documentos", status: "ok", freedBytes: 0, removedFiles: 0, failedFiles: 0, failedSamples: [] }] }), ids) === null);
check("resultado com status inválido é recusado", parseCleanupResult(res({ categories: [{ id: ids[0], status: "x", freedBytes: 0, removedFiles: 0, failedFiles: 0, failedSamples: [] }] }), ids) === null);

const withFail = (failedFiles: number, failedSamples: unknown) => res({ categories: [{ id: ids[0], status: "ok", freedBytes: 0, removedFiles: 0, failedFiles, failedSamples }] });
check("arquivos não removidos com motivo são aceitos", parseCleanupResult(withFail(2, [{ path: "a/x.tmp", reason: "in-use" }]), ids)?.categories[0].failedSamples[0].reason === "in-use");
check("motivo inválido é recusado", parseCleanupResult(withFail(1, [{ path: "x", reason: "?" }]), ids) === null);
check("mais detalhes do que falhas é recusado", parseCleanupResult(withFail(0, [{ path: "x", reason: "other" }]), ids) === null);
check("resposta sem a lista de detalhes é recusada", parseCleanupResult(withFail(0, undefined), ids) === null);

const limpezaPage = readFileSync("src/modules/manutencao/pages/LimpezaTurboPage.tsx", "utf8");
check("Pré-requisitos e Nunca incluídos recolhíveis (começam recolhidos)", /<Panel title="Pré-requisitos" icon="checkCircle" collapsible>/.test(limpezaPage) && /<Panel title="Nunca incluídos" icon="lock" collapsible>/.test(limpezaPage));

process.exit(fail ? 1 : 0);
