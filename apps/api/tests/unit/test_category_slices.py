from family_api.ids import new_id
from family_api.services.personal_finance import slices


def _rows(*amounts: int) -> list:
    return [(new_id(), f"C{i}", amount) for i, amount in enumerate(amounts)]


def test_slices_group_the_tail() -> None:
    result = slices(_rows(80, 70, 60, 50, 40, 30, 20, 10))

    assert len(result) == 7
    assert (result[-1].category_id, result[-1].name) == (None, "Otras")
    assert result[-1].amount_minor == 30


def test_a_single_leftover_category_keeps_its_name() -> None:
    result = slices(_rows(70, 60, 50, 40, 30, 20, 10))

    assert [s.name for s in result] == [f"C{i}" for i in range(7)]


def test_slices_go_from_largest_to_smallest() -> None:
    assert [s.amount_minor for s in slices(_rows(10, 30, 20))] == [30, 20, 10]


def test_shares_always_add_up() -> None:
    result = slices(_rows(100, 100, 100))

    assert sorted(s.share_bp for s in result) == [3_333, 3_333, 3_334]


def test_leftover_points_go_to_the_largest_remainders() -> None:
    # 1/6 = 1666.67 and 5/6 = 8333.33: the missing point belongs to the first.
    assert [(s.amount_minor, s.share_bp) for s in slices(_rows(5, 1))] == [(5, 8_333), (1, 1_667)]


def test_no_expenses_gives_no_slices() -> None:
    assert slices([]) == []
