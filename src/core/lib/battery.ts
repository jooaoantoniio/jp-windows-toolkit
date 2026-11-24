/**
 * Saúde da bateria = capacidade de carga total atual / capacidade de projeto.
 * Os dois valores vêm do relatório oficial do Windows (em mWh).
 *
 * Retorna `null` quando os dados não permitem um cálculo confiável — nunca estima.
 */
export interface BatteryHealth {
  /** 0–1. Pode passar de 1 em baterias novas; o valor é limitado a 1 para exibição. */
  ratio: number;
  /** Desgaste: 1 − ratio (0–1). */
  wear: number;
}

export function batteryHealth(designMWh: number | null, fullChargeMWh: number | null): BatteryHealth | null {
  if (designMWh === null || fullChargeMWh === null) return null;
  if (!Number.isFinite(designMWh) || !Number.isFinite(fullChargeMWh)) return null;
  if (designMWh <= 0 || fullChargeMWh < 0) return null;
  const ratio = Math.min(1, fullChargeMWh / designMWh);
  return { ratio, wear: 1 - ratio };
}
