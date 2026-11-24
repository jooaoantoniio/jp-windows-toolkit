import { initialOperationState, operationReducer as r } from "../src/core/operations/state";
import { toOperationError, OperationCancelledError, throwIfCancelled } from "../src/core/operations/types";
import { SECTIONS } from "../src/core/registry";

let fail = 0;
function check(name: string, cond: boolean) {
  if (!cond) fail++;
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}`);
}

const idle = initialOperationState<string>();
const running = r(idle, { type: "start", at: 1000 });

console.log("--- Transições válidas ---");
check("idle -> running", running.status === "running" && running.startedAt === 1000);
check("progresso atualiza percentual e etapa", (() => {
  const s = r(running, { type: "progress", update: { percent: 40, stage: "A" } });
  return s.progress.percent === 40 && s.progress.stage === "A";
})());
check("progresso parcial preserva a etapa", (() => {
  const s1 = r(running, { type: "progress", update: { percent: 10, stage: "A" } });
  const s2 = r(s1, { type: "progress", update: { percent: 20 } });
  return s2.progress.stage === "A" && s2.progress.percent === 20;
})());
check("percentual é limitado a 0–100", (() => {
  const a = r(running, { type: "progress", update: { percent: 150 } });
  const b = r(running, { type: "progress", update: { percent: -5 } });
  const c = r(running, { type: "progress", update: { percent: NaN } });
  return a.progress.percent === 100 && b.progress.percent === 0 && c.progress.percent === null;
})());
check("running -> succeeded (100%, resultado)", (() => {
  const s = r(running, { type: "succeed", result: "ok", at: 2000 });
  return s.status === "succeeded" && s.result === "ok" && s.finishedAt === 2000 && s.progress.percent === 100;
})());
check("running -> failed (erro preservado)", (() => {
  const s = r(running, { type: "fail", error: { code: "X", message: "m", recoverable: false }, at: 2000 });
  return s.status === "failed" && s.error?.code === "X";
})());
check("running -> cancelling -> cancelled", (() => {
  const c = r(running, { type: "cancel" });
  const d = r(c, { type: "cancelled", at: 3000 });
  return c.status === "cancelling" && d.status === "cancelled";
})());
check("cancelling ainda pode concluir (cancelamento tardio)", r(r(running, { type: "cancel" }), { type: "succeed", result: "x", at: 1 }).status === "succeeded");
check("terminal -> reset -> idle", r(r(running, { type: "cancelled", at: 1 }), { type: "reset" }).status === "idle");
check("terminal -> start reinicia limpo", (() => {
  const failed = r(running, { type: "fail", error: { code: "X", message: "m", recoverable: true }, at: 5 });
  const again = r(failed, { type: "start", at: 9 });
  return again.status === "running" && again.error === null && again.startedAt === 9;
})());

console.log("--- Transições inválidas (ignoradas) ---");
check("start durante running é ignorado", r(running, { type: "start", at: 5000 }) === running);
check("cancel em idle é ignorado", r(idle, { type: "cancel" }) === idle);
check("succeed em idle é ignorado", r(idle, { type: "succeed", result: "x", at: 1 }) === idle);
check("progress em idle é ignorado", r(idle, { type: "progress", update: { percent: 50 } }) === idle);
check("reset durante running é ignorado", r(running, { type: "reset" }) === running);
check("cancel duplo não muda estado", (() => {
  const c = r(running, { type: "cancel" });
  return r(c, { type: "cancel" }) === c;
})());

console.log("--- Erros ---");
check("erro do backend {code,message} preservado", (() => {
  const e = toOperationError({ code: "ELEVATION_REQUIRED", message: "x", recoverable: true });
  return e.code === "ELEVATION_REQUIRED" && e.recoverable;
})());
check("Error comum -> UNEXPECTED", toOperationError(new Error("boom")).code === "UNEXPECTED");
check("string -> UNEXPECTED", toOperationError("falha").message === "falha");
check("throwIfCancelled lança OperationCancelledError", (() => {
  const ac = new AbortController();
  ac.abort();
  try { throwIfCancelled(ac.signal); return false; } catch (e) { return e instanceof OperationCancelledError; }
})());

const allIds = SECTIONS.flatMap((s) => s.features.map((f) => f.id));
check("ids de cartão são únicos", new Set(allIds).size === allIds.length);

console.log(fail === 0 ? "\nTODOS OS TESTES PASSARAM" : `\n${fail} FALHA(S)`);
process.exit(fail ? 1 : 0);
