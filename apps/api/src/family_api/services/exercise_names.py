"""Other words people use for the same exercise."""

from collections.abc import Sequence

# Each one found in a name adds the name written the other way.
SYNONYMS: tuple[tuple[str, tuple[str, ...]], ...] = (
    ("pantorrillas", ("gemelos",)),
    ("pantorrilla", ("gemelos",)),
    ("flexiones", ("lagartijas",)),
    ("jalón al pecho", ("polea al pecho",)),
    ("zancada", ("desplante", "estocada")),
    ("kettlebells", ("pesas rusas",)),
    ("kettlebell", ("pesa rusa",)),
    ("en smith", ("en multipower",)),
    ("caminadora", ("trotadora",)),
    ("predicador", ("scott",)),
    ("femoral", ("isquiotibiales",)),
    ("encogimiento de hombros", ("shrug",)),
    ("al cajón", ("al banco",)),
    ("balón", ("fitball",)),
)


def with_other_words(
    name: str,
    written: Sequence[str],
    synonyms: Sequence[tuple[str, tuple[str, ...]]] = SYNONYMS,
) -> list[str]:
    lowered = name.casefold()
    swapped = [
        lowered.replace(word, other)
        for word, others in synonyms
        if word in lowered
        # The plural already covers the singular inside it.
        and f"{word}s" not in lowered
        for other in others
    ]
    return [alias for alias in dict.fromkeys([*written, *swapped]) if alias.casefold() != lowered]
