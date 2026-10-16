/**
 * Estado que sobrevive enquanto o app está aberto (não é gravado em disco).
 * Usado para preservar seleções ao sair de uma tela e voltar a ela.
 */
import { useCallback, useState } from "react";

const store = new Map<string, unknown>();

export function readSessionState<T>(key: string, initial: T): T {
  return store.has(key) ? (store.get(key) as T) : initial;
}

export function writeSessionState<T>(key: string, value: T): void {
  store.set(key, value);
}

/** Como `useState`, mas o valor é mantido na sessão sob `key`. */
export function useSessionState<T>(key: string, initial: T): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => readSessionState(key, initial));
  const set = useCallback(
    (next: T) => {
      writeSessionState(key, next);
      setValue(next);
    },
    [key],
  );
  return [value, set];
}
