def basis_points(amounts: list[int]) -> list[int]:
    """Shares of the total that always add up to 10_000, by largest remainder."""
    total = sum(amounts)
    points = [amount * 10_000 // total for amount in amounts]
    by_remainder = sorted(
        range(len(amounts)), key=lambda i: amounts[i] * 10_000 % total, reverse=True
    )
    for i in by_remainder[: 10_000 - sum(points)]:
        points[i] += 1
    return points
