"""Python 3，无第三方依赖。两个头从四道题里能学到什么？"""

from itertools import product
from math import exp


# 参数按 d1, d2, W11, W12, W21, W22 的顺序排列。
# W 的行是两个输出，列是两个头。每个头都有机会影响两个输出。
def initial(mode):
    if mode == "equal":
        return [0.0, 0.0, 0.2, 0.2, 0.2, 0.2]
    p = [0.1, -0.1, 0.3, 0.1, 0.1, 0.3]
    if mode == "swap":
        return [p[i] for i in (1, 0, 3, 2, 5, 4)]
    return p


def evaluate(p, mode):
    a = [1 / (1 + exp(-d)) for d in p[:2]]
    grad = [0.0] * 6
    loss = 0.0
    for x1, x2 in product((-1, 1), repeat=2):
        z = [v * x1 + (1 - v) * x2 for v in a]
        y = [x1, x1 if mode == "same" else x2]
        for r in range(2):
            pred = sum(p[2 + 2 * r + h] * z[h] for h in range(2))
            error = pred - y[r]
            loss += 0.5 * error**2 / 4
            for h in range(2):
                j = 2 + 2 * r + h
                grad[j] += error * z[h] / 4
                grad[h] += error * p[j] * (x1 - x2) * a[h] * (1 - a[h]) / 4
    return loss, a, grad


def check(p, mode):
    """逐项对照手算梯度与两边各试一次得到的斜率。"""
    g = evaluate(p, mode)[2]
    eps = 1e-5
    for j in range(6):
        left, right = p.copy(), p.copy()
        left[j] -= eps
        right[j] += eps
        approx = (evaluate(right, mode)[0] - evaluate(left, mode)[0]) / (2 * eps)
        assert abs(approx - g[j]) < 1e-7, (mode, j, approx, g[j])


if __name__ == "__main__":
    for mode in ("split", "swap", "equal", "same"):
        p = initial(mode)
        print(mode, "step loss a1 a2 | d1 d2 W11 W12 W21 W22")
        for step in range(201):
            loss, a, g = evaluate(p, mode)
            if step in (0, 1, 10, 30, 60, 100, 200):
                check(p, mode)
                print(step, *(f"{n:.7f}" for n in [loss, *a, *p]))
            p = [w - 0.2 * dw for w, dw in zip(p, g)]
