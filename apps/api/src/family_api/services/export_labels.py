"""The words of the screens, for the file with a person's data (docs/glossary.md)."""

KIND = {"income": "Ingreso", "expense": "Gasto"}
PAYMENT_METHOD = {"cash": "Efectivo", "nequi": "Nequi", "bancolombia": "Bancolombia"}
FREQUENCY = {"monthly": "Mensual", "biweekly": "Quincenal", "once": "Una vez"}
SOURCE = {
    "manual": "Registrado por ti",
    "contribution": "Aporte",
    "household_expense": "Gasto del hogar",
    "savings_withdrawal": "Retiro de ahorro",
    "loan": "Préstamo familiar",
    "loan_payment": "Pago de préstamo",
}
PLAN_KIND = {
    "income": "Plata que entra",
    "bill": "Pagos con fecha",
    "debt": "Deudas y tarjetas",
    "spend": "Gastos del día a día",
    "save": "Ahorro",
}
CARD_STATUS = {"active": "Activa", "cancelled": "Cancelada"}
CARD_ENTRY = {
    "purchase": "Compra", "advance": "Avance", "charge": "Cargo", "opening": "Deuda que ya tenía",
}
CREDITOR = {"bank": "Banco", "family": "Familia", "addi": "Addi", "other": "Otro"}
DEBT_STATUS = {"active": "Activa", "paid": "Pagada", "cancelled": "Cancelada"}
SAVINGS_ENTRY = {"deposit": "Abono", "withdrawal": "Retiro"}
SAVINGS_PRIORITY = {"alta": "Alta", "media": "Media", "baja": "Baja"}
LOAN_STATUS = {
    "pending": "Pendiente", "partially_paid": "Abonado", "paid": "Pagado",
    "cancelled": "Cancelado",
}
CHORE_STATUS = {
    "pending": "Pendiente", "done": "Hecha", "skipped": "Omitida", "reassigned": "Reasignada",
}
WEEKDAY = ("Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo")
SET_KIND = {"warmup": "Calentamiento", "working": "Efectiva", "drop": "Descendente"}
MEASURE = {"reps": "Repeticiones", "time": "Tiempo"}
MUSCLE = {
    "abdominals": "Abdomen", "abductors": "Abductores", "adductors": "Aductores",
    "biceps": "Bíceps", "calves": "Pantorrillas", "chest": "Pecho", "forearms": "Antebrazos",
    "glutes": "Glúteos", "hamstrings": "Femorales", "lats": "Dorsales",
    "lower_back": "Espalda baja", "middle_back": "Espalda media", "neck": "Cuello",
    "quadriceps": "Cuádriceps", "shoulders": "Hombros", "traps": "Trapecio", "triceps": "Tríceps",
}
EQUIPMENT = {
    "bands": "Banda", "barbell": "Barra", "body_only": "Sin equipo", "cable": "Polea",
    "dumbbell": "Mancuerna", "exercise_ball": "Balón", "ez_bar": "Barra Z",
    "foam_roll": "Rodillo de espuma", "kettlebells": "Kettlebell", "machine": "Máquina",
    "medicine_ball": "Balón medicinal", "other": "Otro",
}
PLACE_STATUS = {"visited": "Estuve", "wish": "Quiero ir", "home": "Vivo aquí"}
LIST_KIND = {"buy": "Para comprar", "watch": "Para ver, leer o jugar", "plain": "Sencilla"}
ITEM_STATUS = {
    "buy": {"todo": "Por comprar", "done": "Comprado"},
    "watch": {"todo": "Pendiente", "doing": "En curso", "done": "Terminado"},
    "plain": {"todo": "Pendiente", "done": "Hecho"},
}
ITEM_PRIORITY = {"high": "Alta", "medium": "Media", "low": "Baja"}
ROLE = {
    "admin": "Administrador", "adult": "Adulto", "teen": "Adolescente", "guest": "Invitado",
}
VISIBILITY = {"private": "Privado", "summary": "Resumen", "public": "Público"}
VISIBILITY_MODULE = {
    "income": "Ingresos", "expenses": "Gastos", "savings": "Ahorros", "debts": "Deudas",
}
