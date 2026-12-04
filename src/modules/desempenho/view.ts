/**
 * F — textos, catálogos e o relatório do módulo Desempenho (funções puras, testadas sem o Windows).
 * Os catálogos espelham o backend (`src-tauri/src/modules/desempenho`); o teste confere que continuam iguais.
 */
import type { BadgeKind } from "../../core/components/feature/Badge";
import { formatBytes } from "../../core/lib/format";
import type { Change, Diagnosis, Impact, OptimizeResult, QualityReport, Rating, ServiceCategory, StartType, StartupEntry, StepStatus, Verdict } from "./api";

/* ---------- Passos da otimização ---------- */

export interface StepDef {
  id: string;
  label: string;
  admin: boolean;
  group: "seguranca" | "limpeza" | "analise" | "energia" | "armazenamento" | "rede";
  hint: string;
}

/** Mesma lista e ordem de `optimize::STEPS`. */
export const STEPS: readonly StepDef[] = [
  { id: "ponto-restauracao", label: "Criar ponto de restauração", admin: true, group: "seguranca", hint: "Antes de qualquer alteração. Se a Restauração do Sistema estiver desligada, o app avisa e segue." },
  { id: "limpar-temp-usuario", label: "Limpar temporários do usuário", admin: false, group: "limpeza", hint: "%TEMP% do usuário. Arquivos em uso são pulados." },
  { id: "limpar-temp-sistema", label: "Limpar temporários do Windows", admin: true, group: "limpeza", hint: "%SystemRoot%\\Temp." },
  { id: "limpar-miniaturas", label: "Limpar cache de miniaturas", admin: false, group: "limpeza", hint: "O Explorer recria as miniaturas quando abrir as pastas." },
  { id: "limpar-shaders", label: "Limpar cache de shaders (DirectX)", admin: false, group: "limpeza", hint: "%LOCALAPPDATA%\\D3DSCache. Jogos recriam o cache na primeira abertura." },
  { id: "limpar-relatorios-erro", label: "Limpar relatórios de erro", admin: true, group: "limpeza", hint: "Relatórios do Windows (WER) já enviados ou antigos." },
  { id: "limpar-logs-antigos", label: "Limpar logs com mais de 30 dias", admin: true, group: "limpeza", hint: "Só arquivos de %SystemRoot%\\Logs com mais de 30 dias; as pastas ficam." },
  { id: "esvaziar-lixeira", label: "Esvaziar a Lixeira", admin: false, group: "limpeza", hint: "Só com a sua autorização explícita: os arquivos da Lixeira não voltam." },
  { id: "revisar-inicializacao", label: "Revisar programas de inicialização", admin: false, group: "analise", hint: "Somente lista e recomenda; desligar é na tela de Inicialização (F5)." },
  { id: "revisar-segundo-plano", label: "Revisar aplicativos em segundo plano", admin: false, group: "analise", hint: "Somente lista os processos sem janela que mais consomem." },
  { id: "verificar-espaco", label: "Verificar espaço em disco", admin: false, group: "analise", hint: "Avisa as unidades com pouco espaço livre." },
  { id: "processos-pesados", label: "Identificar processos pesados", admin: false, group: "analise", hint: "Somente lista; nenhum processo é encerrado." },
  { id: "energia-equilibrado", label: "Plano de energia Equilibrado", admin: false, group: "energia", hint: "O plano recomendado pela Microsoft. Reversível pelo histórico (F9)." },
  { id: "energia-alto-desempenho", label: "Plano de energia Alto Desempenho (só sem bateria)", admin: false, group: "energia", hint: "Em notebook (ou sem o plano no Windows) fica no Equilibrado. Reversível pelo histórico (F9)." },
  { id: "trim-ssd", label: "Otimizar SSD (TRIM)", admin: true, group: "armazenamento", hint: "Só em unidades SSD/NVMe. SSD nunca é desfragmentado." },
  { id: "desfragmentar-hd", label: "Desfragmentar HD mecânico (pode levar horas)", admin: true, group: "armazenamento", hint: "Só em HD mecânico. Unidade de tipo desconhecido é pulada." },
  { id: "limpar-cache-dns", label: "Limpar o cache DNS", admin: false, group: "rede", hint: "ipconfig /flushdns. Não altera DNS, IP, gateway nem proxy." },
];

export const STEP_GROUPS: { id: StepDef["group"]; title: string }[] = [
  { id: "seguranca", title: "Segurança" },
  { id: "limpeza", title: "Limpeza" },
  { id: "analise", title: "Análise (somente leitura)" },
  { id: "energia", title: "Energia" },
  { id: "armazenamento", title: "Armazenamento" },
  { id: "rede", title: "Rede" },
];

/** Mesmos passos de `optimize::profile_steps`. */
export const PROFILE_STEPS: Record<"equilibrado" | "alto-desempenho", readonly string[]> = {
  equilibrado: ["ponto-restauracao", "limpar-temp-usuario", "limpar-temp-sistema", "limpar-miniaturas", "revisar-inicializacao", "verificar-espaco", "processos-pesados", "energia-equilibrado"],
  "alto-desempenho": [
    "ponto-restauracao", "limpar-temp-usuario", "limpar-temp-sistema", "limpar-miniaturas", "limpar-shaders", "limpar-relatorios-erro", "limpar-logs-antigos",
    "revisar-inicializacao", "revisar-segundo-plano", "verificar-espaco", "processos-pesados", "energia-alto-desempenho", "trim-ssd",
  ],
};

export const stepLabel = (id: string) => STEPS.find((s) => s.id === id)?.label ?? id;

/** Conferência local antes de enviar (o backend confere de novo). */
export function checkCustomSteps(ids: readonly string[]): string | null {
  if (ids.length === 0) return "Escolha pelo menos um passo.";
  if (ids.includes("energia-equilibrado") && ids.includes("energia-alto-desempenho")) return "Escolha só um plano de energia.";
  if (ids.some((id) => !STEPS.some((s) => s.id === id))) return "Passo desconhecido.";
  return null;
}

export const STEP_STATUS: Record<StepStatus, { label: string; kind: BadgeKind }> = {
  ok: { label: "OK", kind: "ok" },
  aviso: { label: "Aviso", kind: "warn" },
  ignorado: { label: "Ignorado", kind: "neutral" },
  erro: { label: "Erro", kind: "error" },
  cancelado: { label: "Cancelado", kind: "neutral" },
};

/* ---------- Limpeza ---------- */

export interface CleanCategoryDef {
  id: string;
  label: string;
  location: string;
  admin: boolean;
  /** Fica desmarcada e exige autorização própria. */
  needsAuthorization?: boolean;
  note?: string;
}

/** Mesma lista e ordem de `cleanup::ALL_IDS`. */
export const CLEAN_CATEGORIES: readonly CleanCategoryDef[] = [
  { id: "temp-usuario", label: "Temporários do usuário", location: "%TEMP%", admin: false },
  { id: "temp-sistema", label: "Temporários do Windows", location: "%SystemRoot%\\Temp", admin: true },
  { id: "wu-cache", label: "Cache do Windows Update", location: "%SystemRoot%\\SoftwareDistribution\\Download", admin: true, note: "O serviço do Windows Update é parado durante a limpeza e volta em seguida." },
  { id: "miniaturas", label: "Cache de miniaturas", location: "%LOCALAPPDATA%\\Microsoft\\Windows\\Explorer", admin: false },
  { id: "relatorios-erro", label: "Relatórios de erro", location: "%ProgramData%\\Microsoft\\Windows\\WER", admin: true },
  { id: "cache-shaders", label: "Cache de shaders (DirectX)", location: "%LOCALAPPDATA%\\D3DSCache", admin: false },
  { id: "logs-antigos", label: "Logs antigos (mais de 30 dias)", location: "%SystemRoot%\\Logs", admin: true },
  { id: "lixeira", label: "Lixeira", location: "Lixeira de todas as unidades", admin: false, needsAuthorization: true, note: "Os arquivos da Lixeira não podem ser recuperados depois." },
];

export const CLEAN_IDS: readonly string[] = CLEAN_CATEGORIES.map((c) => c.id);

/* ---------- Classificação e rótulos ---------- */

export const RATING_BADGE: Record<Rating, BadgeKind> = { excelente: "ok", bom: "ok", atencao: "warn", critico: "error" };
export const LEVEL_BADGE = { ok: "ok", atencao: "warn", critico: "error" } as const satisfies Record<string, BadgeKind>;
export const LEVEL_LABEL = { ok: "OK", atencao: "Atenção", critico: "Crítico" } as const;

export const IMPACT: Record<Impact, { label: string; kind: BadgeKind }> = {
  alto: { label: "Alto", kind: "error" },
  medio: { label: "Médio", kind: "warn" },
  baixo: { label: "Baixo", kind: "ok" },
  nenhum: { label: "Nenhum", kind: "neutral" },
};

export const CATEGORY_LABEL: Record<ServiceCategory, string> = {
  essenciais: "Essenciais",
  seguranca: "Segurança",
  rede: "Rede",
  corporativos: "Corporativos / terceiros",
  opcionais: "Opcionais",
  outros: "Outros do Windows",
};

export const CATEGORY_HINT: Record<ServiceCategory, string> = {
  essenciais: "Necessários para o Windows funcionar. Nunca são alterados pelo app.",
  seguranca: "Defender, Firewall, atualizações e criptografia. Nunca são alterados pelo app.",
  rede: "Conexão, DNS, DHCP, compartilhamento e impressão. Nunca são alterados pelo app.",
  corporativos: "Serviços de outros fabricantes (antivírus, VPN, gerenciamento, drivers). Nunca são alterados pelo app.",
  opcionais: "Recursos que podem não ser usados neste PC. Podem ser alterados, com confirmação e restauração pelo histórico.",
  outros: "Serviços do Windows sem classificação específica. Somente consulta.",
};

export const START_LABEL: Record<StartType, string> = {
  auto: "Automático",
  "delayed-auto": "Automático (atraso)",
  demand: "Manual",
  disabled: "Desativado",
  unknown: "Desconhecido",
};

export const STATE_LABEL: Record<string, string> = { Running: "Em execução", Stopped: "Parado", Paused: "Pausado", StartPending: "Iniciando", StopPending: "Parando" };

export const VERDICT: Record<Verdict, { label: string; kind: BadgeKind }> = {
  boa: { label: "Boa", kind: "ok" },
  regular: { label: "Regular", kind: "warn" },
  ruim: { label: "Ruim", kind: "error" },
  "sem-resposta": { label: "Sem resposta", kind: "error" },
};

export const KIND_LABEL: Record<string, string> = {
  inicializacao: "Inicialização",
  servico: "Serviço",
  energia: "Energia",
  limpeza: "Limpeza",
  "ponto-restauracao": "Ponto de restauração",
  otimizacao: "Otimização",
};

/* ---------- Formatação ---------- */

export function formatUptime(seconds: number | null): string {
  if (seconds === null) return "—";
  const d = Math.floor(seconds / 86400);
  const h = Math.floor((seconds % 86400) / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return d > 0 ? `${d} d ${h} h` : h > 0 ? `${h} h ${m} min` : `${m} min`;
}

export const pctText = (v: number | null, digits = 0) => (v === null ? "—" : `${v.toFixed(digits)}%`);
export const bytesText = (v: number | null) => (v === null ? "—" : formatBytes(v));

/** Faixa de uso: abaixo de 75% normal, até 90% atenção, acima crítico. */
export function usageTone(v: number | null): "ok" | "warn" | "error" {
  if (v === null || v < 75) return "ok";
  return v < 90 ? "warn" : "error";
}

/** Recomendações automáticas da inicialização, na ordem do que mais pesa. */
export function startupSummary(list: readonly StartupEntry[]) {
  const enabled = list.filter((e) => e.enabled);
  return {
    total: list.length,
    enabled: enabled.length,
    heavy: enabled.filter((e) => e.impact === "alto" && !e.protected).length,
    missing: list.filter((e) => !e.exists).length,
    protectedCount: list.filter((e) => e.protected).length,
  };
}

/* ---------- Relatório ---------- */

export interface ReportInput {
  diagnosis: Diagnosis;
  startup: StartupEntry[] | null;
  history: Change[] | null;
  optimization: OptimizeResult | null;
  network: QualityReport | null;
  generatedAt: Date;
}

const two = (n: number) => String(n).padStart(2, "0");
export const dateText = (d: Date) => `${two(d.getDate())}/${two(d.getMonth() + 1)}/${d.getFullYear()} ${two(d.getHours())}:${two(d.getMinutes())}`;

interface Section {
  title: string;
  rows?: [string, string][];
  lines?: string[];
  table?: { head: string[]; rows: string[][] };
}

function sections(r: ReportInput): Section[] {
  const d = r.diagnosis;
  const a = d.assessment;
  const ramUsed = d.ramTotalBytes !== null && d.ramFreeBytes !== null ? d.ramTotalBytes - d.ramFreeBytes : null;
  const out: Section[] = [
    {
      title: "Resumo",
      rows: [
        ["Classificação", `${a.label} (${a.score}/100)`],
        ["Computador", d.computer],
        ["Modelo", d.model ?? "—"],
        ["Domínio / grupo", d.domain ?? "—"],
        ["Sistema", `${d.os}${d.osBuild ? ` (build ${d.osBuild})` : ""}${d.architecture ? ` ${d.architecture}` : ""}`],
        ["Ligado há", formatUptime(d.uptimeSeconds)],
        ["Executado como administrador", d.elevated ? "Sim" : "Não (algumas leituras ficam incompletas)"],
      ],
    },
    {
      title: "Problemas e recomendações",
      table: { head: ["Nível", "Área", "Problema", "Recomendação"], rows: a.findings.map((f) => [LEVEL_LABEL[f.level], f.area, f.message, f.recommendation ?? "—"]) },
    },
    {
      title: "Hardware",
      rows: [
        ["Processador", `${d.cpuName ?? "—"}${d.cpuCores !== null ? ` — ${d.cpuCores} núcleos / ${d.cpuThreads ?? "?"} threads` : ""}`],
        ["Memória", d.ramTotalBytes !== null ? `${formatBytes(d.ramTotalBytes)} (em uso: ${ramUsed !== null ? formatBytes(ramUsed) : "—"})` : "—"],
        ["Disco do sistema", d.systemDiskKind ?? "—"],
        ["Plano de energia", d.powerPlan ?? "—"],
        ["Bateria", d.hasBattery ? "Sim (notebook)" : "Não"],
      ],
    },
    { title: "Discos", table: { head: ["Modelo", "Tipo", "Tamanho", "Saúde"], rows: d.disks.map((x) => [x.model, x.kind, bytesText(x.sizeBytes), x.health ?? "—"]) } },
    {
      title: "Unidades",
      table: { head: ["Unidade", "Rótulo", "Sistema de arquivos", "Tamanho", "Livre"], rows: d.volumes.map((v) => [`${v.letter}:${v.system ? " (Windows)" : ""}`, v.label ?? "—", v.fileSystem ?? "—", formatBytes(v.sizeBytes), `${formatBytes(v.freeBytes)} (${v.sizeBytes ? Math.round((v.freeBytes / v.sizeBytes) * 100) : 0}%)`]) },
    },
    {
      title: "Segurança",
      rows: [
        ["Defender (tempo real)", d.security.defenderRealtime === null ? "Não lido" : d.security.defenderRealtime ? "Ligado" : "Desligado"],
        ["Definições do Defender", d.security.defenderSignatureAgeDays === null ? "—" : `${d.security.defenderSignatureAgeDays} dia(s)`],
        ["Antivírus registrados", d.security.antivirus.map(([n, on]) => `${n} (${on ? "ativo" : "inativo"})`).join(", ") || "—"],
        ["Firewall", d.security.firewall.map(([n, on]) => `${n}: ${on ? "ligado" : "DESLIGADO"}`).join(", ") || "—"],
        ["Integridade da imagem (DISM)", d.imageHealth ?? "Não verificada (exige administrador)"],
        ["Reinicialização pendente", d.rebootPending.join(", ") || "Não"],
      ],
    },
    {
      title: "Processos que mais usam CPU",
      table: { head: ["Processo", "PID", "CPU", "Memória"], rows: d.topCpu.map((p) => [p.name, p.pid === null ? "—" : String(p.pid), pctText(p.cpuPercent, 1), bytesText(p.memoryBytes)]) },
    },
    {
      title: "Processos que mais usam memória",
      table: { head: ["Processo", "PID", "Memória"], rows: d.topMemory.map((p) => [p.name, p.pid === null ? "—" : String(p.pid), bytesText(p.memoryBytes)]) },
    },
    {
      title: "Serviços",
      rows: [
        ["Em execução", d.servicesRunning !== null ? `${d.servicesRunning} de ${d.servicesTotal ?? "?"}` : "—"],
        ["Automáticos parados", d.autoServicesStopped.join(", ") || "Nenhum"],
      ],
    },
  ];
  if (r.startup) {
    out.push({
      title: "Programas de inicialização",
      table: { head: ["Programa", "Origem", "Estado", "Impacto", "Fabricante"], rows: r.startup.map((e) => [e.name, e.sourceLabel, e.enabled ? "Ativado" : "Desativado", IMPACT[e.impact].label, e.company ?? "—"]) },
    });
  }
  if (r.optimization) {
    const o = r.optimization;
    out.push({
      title: `Última otimização (${o.profile}${o.cancelled ? ", cancelada" : ""}) — ${formatBytes(o.freedBytes)} liberados`,
      table: { head: ["Passo", "Resultado", "Detalhe"], rows: o.steps.map((s) => [s.label, STEP_STATUS[s.status].label, s.message]) },
    });
  }
  if (r.network) {
    out.push({
      title: "Qualidade da conexão",
      table: {
        head: ["Alvo", "Perda", "Média", "Variação", "Avaliação"],
        rows: r.network.results.map((q) => [`${q.label} (${q.target})`, `${q.lossPercent.toFixed(0)}%`, q.avgMs === null ? "—" : `${q.avgMs} ms`, q.jitterMs === null ? "—" : `${q.jitterMs} ms`, VERDICT[q.verdict].label]),
      },
    });
  }
  if (r.history && r.history.length > 0) {
    out.push({
      title: "Histórico de alterações feitas pelo app",
      table: { head: ["Data", "Tipo", "Alteração", "Situação"], rows: r.history.map((c) => [c.atText, KIND_LABEL[c.kind] ?? c.kind, c.label, c.reverted ? "Restaurada" : c.revertable ? "Pode ser restaurada" : "Registro"]) },
    });
  }
  return out;
}

export function buildTextReport(r: ReportInput): string {
  const lines = ["RELATÓRIO DE DESEMPENHO — Toolkit Técnico", `Gerado em ${dateText(r.generatedAt)}`, ""];
  for (const s of sections(r)) {
    lines.push(s.title.toUpperCase(), "-".repeat(Math.min(70, s.title.length)));
    for (const [k, v] of s.rows ?? []) lines.push(`${k}: ${v}`);
    for (const l of s.lines ?? []) lines.push(l);
    if (s.table) {
      if (s.table.rows.length === 0) lines.push("(nada)");
      for (const row of s.table.rows) lines.push(`- ${row.map((c, i) => (i === 0 ? c : `${s.table!.head[i]}: ${c}`)).join(" | ")}`);
    }
    lines.push("");
  }
  return lines.join("\r\n");
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export function buildHtmlReport(r: ReportInput): string {
  const a = r.diagnosis.assessment;
  const color = { excelente: "#107c10", bom: "#2b7a0b", atencao: "#9d5d00", critico: "#c42b1c" }[a.rating];
  const body = sections(r)
    .map((s) => {
      let h = `<h2>${esc(s.title)}</h2>`;
      if (s.rows) h += `<table class="kv">${s.rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${esc(v)}</td></tr>`).join("")}</table>`;
      if (s.lines) h += s.lines.map((l) => `<p>${esc(l)}</p>`).join("");
      if (s.table)
        h += s.table.rows.length
          ? `<table><thead><tr>${s.table.head.map((x) => `<th>${esc(x)}</th>`).join("")}</tr></thead><tbody>${s.table.rows.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join("")}</tr>`).join("")}</tbody></table>`
          : "<p class=\"dim\">(nada)</p>";
      return h;
    })
    .join("\n");
  return `<!DOCTYPE html>
<html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de Desempenho — ${esc(r.diagnosis.computer)}</title>
<style>
body{font-family:"Segoe UI",Arial,sans-serif;margin:32px auto;max-width:980px;color:#1b1b1b;padding:0 16px}
h1{font-size:22px;margin:0 0 4px}h2{font-size:16px;margin:28px 0 8px;border-bottom:1px solid #ddd;padding-bottom:4px}
.score{display:inline-block;margin:12px 0;padding:8px 16px;border-radius:6px;color:#fff;background:${color};font-size:18px;font-weight:600}
table{border-collapse:collapse;width:100%;font-size:13px}th,td{text-align:left;padding:5px 8px;border-bottom:1px solid #eee;vertical-align:top}
thead th{background:#f3f3f3}.kv th{width:240px;color:#555;font-weight:500}.dim{color:#777}
@media print{body{margin:0}}
</style></head><body>
<h1>Relatório de Desempenho</h1>
<div class="dim">${esc(r.diagnosis.computer)} — gerado em ${esc(dateText(r.generatedAt))} pelo Toolkit Técnico</div>
<div class="score">${esc(a.label)} — ${a.score}/100</div>
${body}
</body></html>`;
}
