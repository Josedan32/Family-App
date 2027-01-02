import { MODULE_ABOUT } from "@/lib/moduleInfo";
import type { ModuleId } from "@/lib/modules";

export interface TourStep {
  /**
   * The `data-tour` of what it points at. A step whose anchor is not on screen
   * is skipped, so an empty account needs nothing special.
   */
  anchor: string;
  title: string;
  text: string;
}

export interface ModuleTour {
  /** What it is for, in one sentence: the same one its switch has. */
  pitch: string;
  /** Three at most. */
  steps: readonly TourStep[];
}

/**
 * What the welcome and the tour say about each module. A new module does not
 * compile without its entry here, and needs nothing else.
 */
export const TOUR: Record<ModuleId, ModuleTour> = {
  finances: {
    pitch: MODULE_ABOUT.finances,
    steps: [
      {
        anchor: "finances.left",
        title: "Te queda este mes",
        text: "Lo que entró, menos gastos, ahorro y pagos de deudas. Se calcula solo con lo que registras.",
      },
      {
        anchor: "finances.record",
        title: "Registra un movimiento",
        text: "Anota aquí un gasto o un ingreso.",
      },
      {
        anchor: "finances.upcoming",
        title: "Próximos pagos",
        text: "Cuotas, tarjetas y gastos que se repiten, con la fecha de cada uno.",
      },
    ],
  },
  savings: {
    pitch: MODULE_ABOUT.savings,
    steps: [
      {
        anchor: "savings.add",
        title: "Crea una meta",
        text: "Dale un nombre y un monto. Cada abono que hagas la acerca.",
      },
      {
        anchor: "savings.list",
        title: "Tus metas",
        text: "Aquí ves cuánto llevas. Toca una para abonar o retirar.",
      },
    ],
  },
  debts: {
    pitch: MODULE_ABOUT.debts,
    steps: [
      {
        anchor: "debts.add",
        title: "Registra una deuda",
        text: "Pon a quién le debes, cuánto y en cuántas cuotas.",
      },
      {
        anchor: "debts.list",
        title: "Tus deudas",
        text: "Aquí ves el saldo y la próxima cuota. Toca una para registrar un pago.",
      },
    ],
  },
  cards: {
    pitch: MODULE_ABOUT.cards,
    steps: [
      {
        anchor: "cards.add",
        title: "Agrega una tarjeta",
        text: "Regístrala con los datos de tu extracto. Nunca te pedimos el número completo ni la clave.",
      },
      {
        anchor: "cards.payment",
        title: "Tu próximo pago",
        text: "El monto y la fecha límite. Desde aquí registras compras y pagos.",
      },
    ],
  },
  budgets: {
    pitch: MODULE_ABOUT.budgets,
    steps: [
      {
        anchor: "budgets.plan",
        title: "Tu plan del mes",
        text: "Lo armas una vez y se repite. Cada mes ves qué pagaste, qué falta y cuánto te queda.",
      },
      {
        anchor: "budgets.categories",
        title: "A tu manera",
        text: "Cambia las secciones y divide tus categorías en subcategorías.",
      },
    ],
  },
  loans: {
    pitch: MODULE_ABOUT.loans,
    steps: [
      {
        anchor: "loans.add",
        title: "Registra un préstamo",
        text: "Elige quién presta y quién recibe. Queda anotado en las finanzas de los dos.",
      },
      {
        anchor: "loans.tabs",
        title: "De un lado y del otro",
        text: "Separa lo que prestaste de lo que te prestaron.",
      },
    ],
  },
  gym: {
    pitch: MODULE_ABOUT.gym,
    steps: [
      {
        anchor: "gym.create",
        title: "Crea tu rutina",
        text: "Escoge los ejercicios y el día. Ese día la encuentras lista para empezar.",
      },
      {
        anchor: "gym.sections",
        title: "Progreso, historial y más",
        text: "Mira tus avances, repasa sesiones, explora ejercicios o importa una rutina.",
      },
    ],
  },
  travel: {
    pitch: MODULE_ABOUT.travel,
    steps: [
      {
        anchor: "travel.add",
        title: "Agrega un lugar",
        text: "Un país o una ciudad: donde estuviste, donde vives o a donde quieres ir.",
      },
      {
        anchor: "travel.map",
        title: "Tu mapa",
        text: "Se va llenando con tus lugares. Toca un país para ver o agregar los suyos.",
      },
    ],
  },
  lists: {
    pitch: MODULE_ABOUT.lists,
    steps: [
      {
        anchor: "lists.create",
        title: "Crea una lista",
        text: "Para comprar, para ver o leer, o una sencilla para marcar lo que ya está.",
      },
      {
        anchor: "lists.add",
        title: "Agrega algo",
        text: "Escribe y presiona Enter. Si pegas varias líneas, cada una entra por separado.",
      },
    ],
  },
  notes: {
    pitch: MODULE_ABOUT.notes,
    steps: [
      {
        anchor: "notes.create",
        title: "Crea una página",
        text: "Escribe / para agregar tablas, casillas u otra página adentro. Se guarda sola.",
      },
      {
        anchor: "notes.area",
        title: "Crea un área",
        text: "Estudio, trabajo, recetas: lo que necesites para ordenar tus páginas.",
      },
    ],
  },
  home: {
    pitch: "El mes de tu hogar, de un vistazo.",
    steps: [
      {
        anchor: "home.period",
        title: "Los aportes del mes",
        text: "Cuánto se ha reunido entre todos. Tócalo para ver el detalle.",
      },
      {
        anchor: "home.members",
        title: "Tu familia",
        text: "Toca a una persona para ver lo que decidió compartir.",
      },
    ],
  },
  pot: {
    pitch: MODULE_ABOUT.pot,
    steps: [
      {
        anchor: "pot.period",
        title: "La meta del mes",
        text: "Cuánto se ha reunido y cuánto falta. Lo ven todos los del hogar.",
      },
      {
        anchor: "pot.contribute",
        title: "Registra tu aporte",
        text: "Anota aquí lo que pusiste este mes.",
      },
      {
        anchor: "pot.tabs",
        title: "Aportes y gastos",
        text: "En Gastos está lo que se pagó con el dinero de todos.",
      },
    ],
  },
  chores: {
    pitch: MODULE_ABOUT.chores,
    steps: [
      {
        anchor: "chores.cycle",
        title: "A quién le toca",
        text: "Las tareas de este ciclo. Marca las tuyas cuando las termines.",
      },
      {
        anchor: "chores.catalogue",
        title: "El catálogo",
        text: "Todas las tareas de la casa y los puntos de esfuerzo de cada una.",
      },
      {
        anchor: "chores.absence",
        title: "¿Vas a estar fuera?",
        text: "Marca tu ausencia y no se te asignan tareas esos días.",
      },
    ],
  },
  household: {
    pitch: "Quiénes son parte de tu hogar y cómo invitar a más.",
    steps: [
      {
        anchor: "household.members",
        title: "Quién está en el hogar",
        text: "Cada persona y su papel en el hogar.",
      },
      {
        anchor: "household.invites",
        title: "Invita a tu familia",
        text: "Crea un código y compártelo. Con él se unen a este hogar.",
      },
    ],
  },
};
