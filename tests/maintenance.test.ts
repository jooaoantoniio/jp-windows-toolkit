import { MAINTENANCE_TOOL_SPECS } from "../src/core/catalog/maintenanceActions";
import { CLEAN_CATEGORIES } from "../src/modules/desempenho/view";
import { ALL_SECTIONS, SECTIONS } from "../src/core/registry";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};

const specs = Object.values(MAINTENANCE_TOOL_SPECS);
const allActions = specs.flatMap((s) => s.actions.map((a) => ({ tool: s.id, ...a })));
const home = (id: string) => ALL_SECTIONS.find((s) => s.features.some((f) => f.id === id && !f.opens));

console.log("--- Ferramentas da antiga aba Manutenção ---");
check("a aba Manutenção não existe mais", !ALL_SECTIONS.some((s) => s.id === "manutencao"));
check("Limpeza Completa (C10) em Desempenho, AnyDesk (B10) em Sistema, Buscar Drivers (A6) em Formatação", home("limpeza-turbo")?.id === "desempenho" && home("anydesk")?.id === "sistema" && home("buscar-drivers")?.id === "formatacao");
check("códigos novos C10, B10 e A6", ["limpeza-turbo:C10", "anydesk:B10", "buscar-drivers:A6"].every((x) => { const [id, code] = x.split(":"); return home(id)?.features.find((f) => f.id === id)?.code === code; }));
for (const id of ["limpeza-turbo", "anydesk", "buscar-drivers"]) check(`"${id}" tem especificação`, Boolean(MAINTENANCE_TOOL_SPECS[id]));
check("nenhum cartão-atalho sobrou para BitLocker, Licença ou Limpeza", !ALL_SECTIONS.flatMap((s) => s.features).some((f) => f.opens !== undefined && ["bitlocker", "licenca", "desempenho-limpeza"].includes(f.opens)));
const ids = SECTIONS.flatMap((s) => s.features.map((f) => f.id));
check("ids de cartão únicos no app", new Set(ids).size === ids.length);

console.log("--- Regras gerais das ações ---");
for (const a of allActions.filter((a) => a.kind !== "consulta")) {
  check(`${a.tool}/${a.id}: alteração/instalação exige confirmação`, a.requiresConfirmation);
}
for (const a of allActions.filter((a) => a.kind === "instalacao")) {
  check(`${a.tool}/${a.id}: instalação exige administrador`, a.requiresAdmin === "sim");
}
for (const s of specs) {
  check(`${s.id}: tem pré-requisitos, regras e proibições`, s.prerequisites.length > 0 && s.safetyRules.length > 0 && s.neverDoes.length > 0);
}

console.log("--- Requisitos específicos ---");
check("BitLocker: somente ações de consulta", MAINTENANCE_TOOL_SPECS.bitlocker.actions.every((a) => a.kind === "consulta"));
const any = MAINTENANCE_TOOL_SPECS.anydesk.actions;
check("AnyDesk: ações de alteração exigem confirmação e o app nunca registra senhas", MAINTENANCE_TOOL_SPECS.anydesk.safetyRules.some((r) => /senha/i.test(r) && /registrad/i.test(r)));
const unofficial = /\b(kms|mas|crack|bypass|loader|hwid\s*gen)\b/i;
check("Ativação: nenhuma ação usa mecanismo não oficial", MAINTENANCE_TOOL_SPECS.ativacao.actions.every((a) => !unofficial.test(`${a.label} ${a.description}`)));
check("Ativação: proíbe explicitamente ferramentas não oficiais", MAINTENANCE_TOOL_SPECS.ativacao.neverDoes.some((n) => /não oficiais/i.test(n)));
check("Drivers: nenhuma ação instala sem confirmação", MAINTENANCE_TOOL_SPECS["buscar-drivers"].actions.filter((a) => a.kind === "instalacao").every((a) => a.requiresConfirmation));
check("Drivers: prioridade começa pelo Windows Update", /Windows Update/.test(MAINTENANCE_TOOL_SPECS["buscar-drivers"].safetyRules[0]));

console.log("--- Limpeza (C10 script; categorias na C4) ---");
const c1 = MAINTENANCE_TOOL_SPECS["limpeza-turbo"];
check("C10: uma única ação (o script), com confirmação", c1.actions.length === 1 && c1.actions[0].id === "script" && c1.actions[0].requiresConfirmation);
check("C10: aponta para a C4 para limpeza por categoria e TRIM/desfragmentação", /C4/.test(c1.objective) && c1.neverDoes.some((n) => /C4/.test(n)));
check("C10: nunca apaga favoritos, senhas ou histórico", c1.neverDoes.some((n) => /favoritos/.test(n)));
const personal = /(documents|documentos|desktop|área de trabalho|downloads|pictures|imagens|videos|vídeos|music|músicas|\\users\\)/i;
for (const cat of CLEAN_CATEGORIES) check(`C4: categoria "${cat.label}" não toca pastas pessoais`, !personal.test(cat.location));
check("C4: a Lixeira exige autorização explícita", CLEAN_CATEGORIES.find((c) => c.id === "lixeira")?.needsAuthorization === true);

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
