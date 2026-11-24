// Executor dos testes do JP Windows Toolkit, sem dependências extras.
//
// Usa o esbuild que já acompanha o Vite para empacotar cada `tests/*.test.ts`
// e executa cada arquivo num processo Node separado, a partir da raiz do
// projeto. Cada teste imprime linhas "PASS"/"FAIL" e sai com código 0 ou 1.
//
// Uso:  npm test                 (todos)
//       npm test -- validation   (apenas arquivos cujo nome contém "validation")
//
// Observação: o esbuild só transpila; a checagem de tipos é feita por `npm run typecheck`.

import { build } from "esbuild";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// O registro de módulos usa `import.meta.glob("<pasta>/*/<arquivo>", { eager: true })` do Vite, que o esbuild não
// conhece. Este plugin troca a chamada por imports estáticos dos arquivos encontrados (mesmo resultado do Vite).
const viteGlob = {
  name: "vite-import-meta-glob",
  setup(b) {
    b.onLoad({ filter: /\.[jt]sx?$/ }, (args) => {
      if (args.path.includes("node_modules")) return undefined;
      const code = readFileSync(args.path, "utf8");
      if (!code.includes("import.meta.glob")) return undefined;
      const imports = [];
      const out = code.replace(/import\.meta\.glob(?:<[^>]*>)?\(\s*"([^"*]+)\*\/([^"*]+)"\s*,\s*\{\s*eager:\s*true\s*\}\s*\)/g, (_m, dir, file) => {
        const base = resolve(dirname(args.path), dir);
        const entries = readdirSync(base, { withFileTypes: true })
          .filter((d) => d.isDirectory() && existsSync(join(base, d.name, file)))
          .map((d) => d.name)
          .sort();
        const props = entries.map((name) => {
          const id = `__glob${imports.length}`;
          imports.push(`import * as ${id} from ${JSON.stringify(`${dir}${name}/${file}`)};`);
          return `${JSON.stringify(`${dir}${name}/${file}`)}: ${id}`;
        });
        return `{ ${props.join(", ")} }`;
      });
      return { contents: imports.join("\n") + "\n" + out, loader: args.path.endsWith("x") ? "tsx" : "ts" };
    });
  },
};

const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const testsDir = join(root, "tests");
const filter = process.argv[2] ?? "";

const files = readdirSync(testsDir)
  .filter((f) => f.endsWith(".test.ts") && f.includes(filter))
  .sort();

if (files.length === 0) {
  console.error(`Nenhum teste encontrado em tests/${filter ? ` contendo "${filter}"` : ""}.`);
  process.exit(1);
}

const outDir = mkdtempSync(join(tmpdir(), "jp-toolkit-tests-"));
let totalPass = 0;
let totalFail = 0;
const failedFiles = [];

try {
  for (const file of files) {
    const outfile = join(outDir, file.replace(/\.ts$/, ".mjs"));
    try {
      await build({
        entryPoints: [join(testsDir, file)],
        outfile,
        bundle: true,
        platform: "node",
        format: "esm",
        target: "node18",
        logLevel: "silent",
        plugins: [viteGlob],
        // Sem `external`: o arquivo roda numa pasta temporária, fora do node_modules do projeto,
        // então tudo o que o teste importa precisa ir no pacote.
      });
    } catch (err) {
      totalFail++;
      failedFiles.push(file);
      console.log(`✗ ${file}: erro ao compilar\n${err.message ?? err}`);
      continue;
    }

    const run = spawnSync(process.execPath, [outfile], { cwd: root, encoding: "utf8" });
    const output = `${run.stdout ?? ""}${run.stderr ?? ""}`;
    const pass = (output.match(/^PASS\b/gm) ?? []).length;
    const fail = (output.match(/^FAIL\b/gm) ?? []).length;
    totalPass += pass;
    totalFail += fail;

    const ok = run.status === 0 && fail === 0;
    console.log(`${ok ? "✓" : "✗"} ${file.padEnd(32)} ${String(pass).padStart(3)} PASS  ${String(fail).padStart(2)} FAIL`);
    if (!ok) {
      failedFiles.push(file);
      const failLines = output.split("\n").filter((l) => /^FAIL\b/.test(l));
      console.log(failLines.length ? failLines.map((l) => `    ${l}`).join("\n") : output.trim().replace(/^/gm, "    "));
    }
  }
} finally {
  rmSync(outDir, { recursive: true, force: true });
}

console.log(`\nTotal: ${totalPass} PASS, ${totalFail} FAIL em ${files.length} arquivo(s).`);
if (failedFiles.length) {
  console.log(`Arquivos com falha: ${failedFiles.join(", ")}`);
  process.exit(1);
}
