import { useId, useMemo } from "react";
import { knownDrive, useSystemDrive } from "../../lib/systemDrive";
import { validateDestinationPath } from "../../lib/validation/destinationPath";
import { PendingAction } from "./PendingAction";
import { ValidationList } from "./ValidationList";

interface DestinationFieldProps {
  value: string;
  onChange: (value: string) => void;
  label?: string;
}

/**
 * Campo de pasta de destino com validação local (somente texto).
 * O seletor de pastas do Windows será integrado no futuro.
 */
export function DestinationField({ value, onChange, label = "Pasta de destino" }: DestinationFieldProps) {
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
        <PendingAction label="Escolher pasta" icon="folder" reason="seletor de pastas do Windows ainda não integrado." />
      </div>
      <p className="field__hint">
        Validação apenas do texto digitado: a existência da pasta e o espaço livre não são verificados.{" "}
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
