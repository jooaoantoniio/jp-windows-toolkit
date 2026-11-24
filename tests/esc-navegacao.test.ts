// Tecla Esc na navegação: volta da tela de uma função para a lista do módulo, sem atrapalhar campos nem janelas.
import { readFileSync } from "node:fs";
import { escapeAction } from "../src/core/lib/dom";

let fail = 0;
const check = (n: string, c: boolean) => {
  if (!c) fail++;
  console.log(`${c ? "PASS" : "FAIL"}  ${n}`);
};
const read = (p: string) => readFileSync(p, "utf8");

check("sem foco em campo: Esc volta", escapeAction(null) === "back" && escapeAction({ tagName: "DIV" }) === "back" && escapeAction({ tagName: "BODY" }) === "back");
check("foco em botão ou caixa de seleção: Esc volta", escapeAction({ tagName: "BUTTON" }) === "back" && escapeAction({ tagName: "INPUT", type: "checkbox" }) === "back" && escapeAction({ tagName: "INPUT", type: "radio" }) === "back");
check("alvo window/document (sem tagName): Esc volta", escapeAction({}) === "back");
check("foco em campo de texto: o primeiro Esc só tira o foco", escapeAction({ tagName: "INPUT", type: "text" }) === "blur" && escapeAction({ tagName: "INPUT" }) === "blur");
check("foco em textarea, lista ou editável: tira o foco", escapeAction({ tagName: "TEXTAREA" }) === "blur" && escapeAction({ tagName: "SELECT" }) === "blur" && escapeAction({ tagName: "DIV", isContentEditable: true }) === "blur");

const view = read("src/core/views/FeatureView.tsx");
check("a tela da função trata o Esc: tira o foco do campo ou volta", /e\.key !== "Escape"/.test(view) && view.includes("escapeAction(target)") && view.includes("target?.blur?.()") && view.includes("onBack()"));
check("a tela não sai se uma janela já tratou o Esc", view.includes("e.defaultPrevented"));
check("o botão Voltar mostra a etiqueta Esc", view.includes('className="feature-view__esc"'));

const dialog = read("src/core/components/common/ConfirmDialog.tsx");
check("a janela de confirmação fecha com Esc sem sair da tela (captura + stopPropagation)", dialog.includes("addEventListener(\"keydown\", onKey, true)") && dialog.includes("e.stopPropagation()") && dialog.includes("e.preventDefault()"));
check("a janela de confirmação remove o tratador na mesma fase", dialog.includes("removeEventListener(\"keydown\", onKey, true)"));

process.exit(fail ? 1 : 0);
