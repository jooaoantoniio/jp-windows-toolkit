// Regressão das correções P1–P7 do relatório de testes manuais.
import { installStateLabel } from "../src/apps/labels";
import { isTextEntry } from "../src/lib/dom";
import { APP_CATALOG, validateAppLink } from "../src/data/appCatalog";
import { readFileSync, existsSync } from "node:fs";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const root = ".";
const src = (p: string) => readFileSync(`${root}/${p}`, "utf8");

console.log("--- P1: demonstração nunca aparece como verificada ---");
const di = installStateLabel("instalado", "demo");
check(`demo instalado -> "${di.label}" (${di.kind})`, di.label === "Instalado (exemplo)" && di.kind === "example");
const dn = installStateLabel("nao-instalado", "demo");
check(`demo não instalado -> "${dn.label}" (${dn.kind})`, /exemplo/.test(dn.label) && dn.kind === "example");
check("demo: nenhum rótulo contém 'verificado' (exceto 'Não verificado')", (["instalado", "nao-instalado"] as const).every((s) => !/\bverificado\b/.test(installStateLabel(s, "demo").label)));
check("demo: nunca usa o selo de dado real", (["instalado", "nao-instalado", "nao-verificado"] as const).every((s) => installStateLabel(s, "demo").kind !== "real"));
check("real instalado -> 'Instalado (verificado)' com selo real", installStateLabel("instalado", "real").label === "Instalado (verificado)" && installStateLabel("instalado", "real").kind === "real");
check("fonte 'none' com estado instalado -> não afirma nada", installStateLabel("instalado", "none").label === "Não verificado");
check("AppList usa a origem real dos dados, não a caixa de demonstração", /source=\{result\?\.source/.test(src("src/features/uteis/AppList.tsx")));

console.log("--- P2: Esc/atalhos só ignorados em campos de digitação ---");
check("checkbox NÃO é campo de digitação", !isTextEntry({ tagName: "INPUT", type: "checkbox" }));
check("radio NÃO é campo de digitação", !isTextEntry({ tagName: "INPUT", type: "radio" }));
check("button NÃO é campo de digitação", !isTextEntry({ tagName: "BUTTON" }));
check("input texto é campo de digitação", isTextEntry({ tagName: "INPUT", type: "text" }));
check("input sem type é campo de digitação", isTextEntry({ tagName: "INPUT", type: "" }));
check("textarea é campo de digitação", isTextEntry({ tagName: "TEXTAREA" }));
check("contenteditable é campo de digitação", isTextEntry({ tagName: "DIV", isContentEditable: true }));
check("null -> false", !isTextEntry(null));

console.log("--- isTextEntry: alvos sem tagName (window, document) não podem lançar erro ---");
/** Executa sem deixar a exceção derrubar o teste; devolve "erro: ..." se lançar. */
const safe = (v: unknown) => {
  try {
    return isTextEntry(v as Parameters<typeof isTextEntry>[0]);
  } catch (e) {
    return `erro: ${(e as Error).message}`;
  }
};
check("objeto tipo window (sem tagName) -> false, sem erro", safe({}) === false);
check("objeto tipo document (nodeName, sem tagName) -> false, sem erro", safe({ nodeName: "#document" }) === false);
check("tagName não textual -> false, sem erro", safe({ tagName: 123 }) === false);
check("undefined -> false", safe(undefined) === false);
check("document em modo de edição (isContentEditable) continua editável", safe({ isContentEditable: true }) === true);
console.log("--- isTextEntry: comportamento preservado ---");
for (const t of ["text", "search", "url", "email", "password", "tel", "number", "date", "datetime-local", "month", "time", "week"]) {
  check(`input type=${t} é campo de digitação`, safe({ tagName: "INPUT", type: t }) === true);
}
check("input com tagName minúsculo (ex.: XHTML) é campo de digitação", safe({ tagName: "input", type: "TEXT" }) === true);
check("select é campo de digitação", safe({ tagName: "SELECT" }) === true);
for (const t of ["checkbox", "radio", "button", "submit", "reset", "file", "range", "color", "image", "hidden"]) {
  check(`input type=${t} NÃO é campo de digitação`, safe({ tagName: "INPUT", type: t }) === false);
}
for (const tag of ["DIV", "SPAN", "A", "BODY", "SECTION", "LABEL"]) {
  check(`${tag} comum NÃO é campo de digitação`, safe({ tagName: tag }) === false);
}
check("SPAN editável (contenteditable) é campo de digitação", safe({ tagName: "SPAN", isContentEditable: true }) === true);
check("FeatureView usa isTextEntry", /isTextEntry\(/.test(src("src/views/FeatureView.tsx")) && !/closest\("input/.test(src("src/views/FeatureView.tsx")));
check("App usa isTextEntry", /isTextEntry\(/.test(src("src/App.tsx")) && !/closest\("input/.test(src("src/App.tsx")));

console.log("--- P3: abertura de cartão sem etiqueta DEMONSTRAÇÃO ---");
const app = src("src/App.tsx");
const openBlock = app.slice(app.indexOf("if (FEATURE_PAGES[feature.id])"), app.indexOf("setOpenFeatureId(feature.id)"));
check("bloco de abertura não usa tag", !/tag:/.test(openBlock));

console.log("--- P4: mensagem coerente com o botão ---");
check('useOperation não menciona "Iniciar"', !/"Iniciar"/.test(src("src/operations/useOperation.ts")));

console.log("--- P5: Firefox ---");
const ff = APP_CATALOG.firefox;
check(`Firefox aponta para firefox.com (${ff.officialUrl})`, new URL(ff.officialUrl).hostname === "www.firefox.com");
check("link do Firefox válido", validateAppLink(ff, ff.officialUrl).valid);
check("domínio antigo (mozilla.org) continua aceito", validateAppLink(ff, "https://www.mozilla.org/pt-BR/firefox/new/").valid);
check("firefox.com.exemplo.net recusado", !validateAppLink(ff, "https://www.firefox.com.exemplo.net/").valid);

console.log("--- P6: favicon ---");
check("index.html referencia /favicon.svg", /rel="icon"[^>]*href="\/favicon\.svg"/.test(src("index.html")));
check("public/favicon.svg existe", existsSync(`${root}/public/favicon.svg`));

console.log("--- P7: mensagem por tela ---");
check("D8 usa 'Leitura dos adaptadores de rede'", /useSnapshotPage\("Leitura dos adaptadores de rede"\)/.test(src("src/features/uteis/UtilityPreviews.tsx")));
check("C1 usa 'Identificação das unidades'", /useSnapshotPage\("Identificação das unidades"\)/.test(src("src/features/manutencao/ToolPreviews.tsx")));
const snap = src("src/system/useSystemSnapshot.ts");
check("mensagem genérica usa o assunto", /\$\{subject\} indisponível:/.test(snap));
check("mensagens sem flexão de gênero (sem 'realizado'/'concluído')", !/realizad[oa]|concluíd[oa]/.test(snap));

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
