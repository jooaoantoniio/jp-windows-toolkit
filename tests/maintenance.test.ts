import { MAINTENANCE_TOOL_SPECS } from "../src/data/maintenanceActions";
import { CLEANUP_CATEGORIES, PROTECTED_LOCATIONS, planOptimization } from "../src/data/cleanupPlan";
import { SECTIONS } from "../src/data/sections";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};

const c = SECTIONS.find((s) => s.id === "manutencao")!;
const specs = Object.values(MAINTENANCE_TOOL_SPECS);
const allActions = specs.flatMap((s) => s.actions.map((a) => ({ tool: s.id, ...a })));

console.log("--- Cartões da aba C ---");
check(`5 cartões (tem ${c.features.length})`, c.features.length === 5);
const expected = ["Limpeza Turbo", "BitLocker Check", "Config. AnyDesk", "Ativar Windows", "Buscar Drivers"];
check("títulos e ordem conforme o pedido", JSON.stringify(c.features.map((f) => f.title)) === JSON.stringify(expected));
for (const f of c.features) {
  check(`${f.code} "${f.id}" tem especificação`, Boolean(MAINTENANCE_TOOL_SPECS[f.id]));
  check(`${f.code} tem cor de destaque válida (${f.accent})`, ["cyan", "purple", "yellow", "green"].includes(f.accent ?? ""));
}
check("usa ciano, roxo, amarelo e verde", ["cyan", "purple", "yellow", "green"].every((a) => c.features.some((f) => f.accent === a)));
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
check("AnyDesk: acesso não assistido exige autorização explícita", any.find((a) => a.id === "unattended")?.requiresExplicitAuthorization === true);
check("AnyDesk: definir senha exige autorização explícita", any.find((a) => a.id === "senha")?.requiresExplicitAuthorization === true);
check("AnyDesk: regra de não registrar senha/credenciais", MAINTENANCE_TOOL_SPECS.anydesk.safetyRules.some((r) => /senha/i.test(r) && /registrad/i.test(r)));
const unofficial = /\b(kms|mas|crack|bypass|loader|hwid\s*gen)\b/i;
check("Ativação: nenhuma ação usa mecanismo não oficial", MAINTENANCE_TOOL_SPECS.ativacao.actions.every((a) => !unofficial.test(`${a.label} ${a.description}`)));
check("Ativação: proíbe explicitamente ferramentas não oficiais", MAINTENANCE_TOOL_SPECS.ativacao.neverDoes.some((n) => /não oficiais/i.test(n)));
check("Drivers: nenhuma ação instala sem confirmação", MAINTENANCE_TOOL_SPECS["buscar-drivers"].actions.filter((a) => a.kind === "instalacao").every((a) => a.requiresConfirmation));
check("Drivers: prioridade começa pelo Windows Update", /Windows Update/.test(MAINTENANCE_TOOL_SPECS["buscar-drivers"].safetyRules[0]));

console.log("--- Limpeza Turbo ---");
check("SSD -> TRIM", planOptimization("SSD").kind === "trim");
check("HDD -> desfragmentação", planOptimization("HDD").kind === "defrag");
check("tipo desconhecido -> nenhuma otimização", planOptimization("Desconhecido").kind === "none");
const personal = /(documents|documentos|desktop|área de trabalho|downloads|pictures|imagens|videos|vídeos|music|músicas|recycle|lixeira|\\users\\)/i;
for (const cat of CLEANUP_CATEGORIES) check(`categoria "${cat.label}" não toca pastas pessoais`, !personal.test(cat.location));
for (const p of ["Documentos", "Área de Trabalho", "Downloads", "Imagens", "Vídeos", "Lixeira"]) {
  check(`"${p}" está na lista de protegidos`, PROTECTED_LOCATIONS.includes(p));
}

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
