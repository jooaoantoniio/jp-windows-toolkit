import { useId, useMemo } from "react";
import { knownDrive, useSystemDrive } from "../../lib/systemDrive";
import { validateDestinationPath } from "../../lib/validation/destinationPath";
import { Icon } from "../common/Icon";
import { PendingAction } from "./PendingAction";
import { ValidationList } from "./ValidationList";

interface DestinationFieldProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
  /**
   * Abre o seletor de pastas do Windows. Sem esta função, o botão "Escolher pasta" aparece
   * desabilitado (telas em que o seletor ainda não foi integrado).
   */
  onPick?: () => void;
  /** O seletor está aberto (botão desabilitado). */
  picking?: boolean;
  /** Substitui a primeira frase da dica (ex.: quando o backend confere a pasta e o espaço livre). */
  hint?: string;
}

/**
 * Campo de pasta de destino com validação local (somente texto).
 * Este componente não acessa arquivos: o seletor de pastas é fornecido pela tela (`onPick`).
 */
export function DestinationField({ value, onChange, label = "Pasta de destino", onPick, picking = false, hint }: DestinationFieldProps) {
  const id = useId();
  const sys = useSystemDrive();
  const systemDrive = knownDrive(sys);
  const result = useMemo(
    () => (value.trim() ? validateDestinationPath(value, { systemDrive }) : null),
    [value, systemDrive],
  );

  return (
    <div className="field">
      <label className="field__label" htmlFor={id}>
        {label}
      </label>
      <div className="field__row">
        <input
          id={id}
          className="input"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Ex.: E:\Backup\Cliente"
          spellCheck={false}
          autoComplete="off"
        />
        {onPick ? (
          <button type="button" className="btn btn-ghost" onClick={onPick} disabled={picking}>
            <Icon name="folder" size={15} />
            {picking ? "Aguardando…" : "Escolher pasta"}
          </button>
        ) : (
          <PendingAction label="Escolher pasta" icon="folder" reason="seletor de pastas do Windows ainda não integrado." />
        )}
      </div>
      <p className="field__hint">
        {hint ?? "Validação apenas do texto digitado: a existência da pasta e o espaço livre não são verificados."}{" "}
        {sys === null
          ? "Identificando a unidade do Windows…"
          : sys.status === "known"
            ? `Windows instalado em ${sys.drive} (lido do sistema).`
            : "Unidade do Windows não identificada."}
      </p>
      {result && <ValidationList result={result} />}
    </div>
  );
}
