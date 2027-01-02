/** The counts the API gives of what belongs to one person, in the words of the app. */
const RECORDS: [key: string, one: string, many: string][] = [
  ["movements", "movimiento", "movimientos"],
  ["credit_cards", "tarjeta", "tarjetas"],
  ["debts", "deuda", "deudas"],
  ["savings_goals", "meta de ahorro", "metas de ahorro"],
  ["recurring_rules", "movimiento que se repite", "movimientos que se repiten"],
  ["budgets", "límite de gasto", "límites de gasto"],
  ["gym_routines", "rutina de Gym", "rutinas de Gym"],
  ["gym_sessions", "entrenamiento", "entrenamientos"],
  ["travel_places", "lugar en Viajes", "lugares en Viajes"],
  ["lists", "lista", "listas"],
  ["notes", "página", "páginas"],
  ["areas", "área", "áreas"],
];

export function personalRecords(counts: Record<string, number>): { key: string; text: string }[] {
  return RECORDS.filter(([key]) => counts[key] > 0).map(([key, one, many]) => ({
    key,
    text: `${counts[key]} ${counts[key] === 1 ? one : many}`,
  }));
}
